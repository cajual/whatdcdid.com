import { and, desc, eq, inArray, ne, or, sql } from "drizzle-orm";
import {
  courtJudgments,
  courtJusticePositions,
  courtOpinions,
  ingestRuns,
} from "../../db/schema";
import type { SupremeCourtClient } from "../../supreme-court/client";
import {
  docketUrl,
  type Filer,
  isApplication,
  readDocket,
} from "../../supreme-court/docket";
import {
  JUDGMENT_RULES_VERSION,
  type JudgedCase,
  type Judgment,
  readJudgment,
} from "../../supreme-court/judgment";
import { PER_CURIAM } from "../../supreme-court/justices";
import {
  type DetailRecord,
  type Failure,
  failureReason,
  fetchRecords,
} from "../details";
import { RequestError } from "../fetch";
import type { RunSummary, SourceContext, Tx } from "../types";
import {
  afterFailure,
  day,
  type Failed,
  formatFailed,
  keepFailed,
  parseFailed,
} from "./supreme-court-waits";

// The part of `supreme-court` that reads the Court's docket pages. One page never fails a run:
// what could not be read is counted and named in the summary. A run fails, with its writes kept,
// only once no page could be read in several runs, nor one that could be read before.

/** The most docket pages one run asks for. */
const docketBudget = 20;
/** The answers that say that the site does not want our requests. */
const refusalStatuses = new Set([401, 403, 429]);
/** This many of them in a row end the requests of the run. */
const maxRefusedRequests = 3;
/** This many runs in a row without a docket page that could be read fail the run. */
const maxFailedRuns = 3;
/** The summary's field with the opinions that failed, for the next run. */
const unresolvedKey = "judgmentsUnresolved";
/** The summary's field with the number of those runs so far. */
const failedRunsKey = "docketFailedRuns";
/** How many refused opinions the summary names. */
const maxRefusals = 20;

/** An opinion as it will stand after the run. */
export interface JudgedOpinion {
  term: number;
  rNumber: number;
  docketNumber: string;
  decidedOn: string;
  /** Whether this run writes it, because it is new or has changed. */
  isChanged: boolean;
  /** When an earlier run last wrote it. */
  updatedAt: Date | null;
}

type Target = JudgedOpinion & DetailRecord;

/** What became of a docket page that arrived. */
type Read =
  | { kind: "entry"; text: string; filer: Filer | null }
  | {
      kind: "none";
      reason: "no entry" | "several entries" | "unreadable page";
    };

interface Entry {
  opinion: JudgedOpinion;
  docketUrl: string;
  text: string;
  filer: Filer | null;
}

const labelOf = ({ term, rNumber }: { term: number; rNumber: number }) =>
  `${term}-${rNumber}`;

const newestFirst = (a: JudgedOpinion, b: JudgedOpinion) =>
  b.decidedOn.localeCompare(a.decidedOn) ||
  b.term - a.term ||
  b.rNumber - a.rNumber;

/** What the last run that kept such a list left for this one. */
async function findEarlier(
  db: SourceContext["db"],
): Promise<{ failed: Failed[]; failedRuns: number }> {
  const [run] = await db
    .select({ summary: ingestRuns.summary })
    .from(ingestRuns)
    .where(
      and(
        eq(ingestRuns.source, "supreme-court"),
        sql`${ingestRuns.summary} -> ${unresolvedKey}::text is not null`,
      ),
    )
    .orderBy(desc(ingestRuns.startedAt), desc(ingestRuns.id))
    .limit(1);
  const lines = run?.summary[unresolvedKey];
  return {
    failed: Array.isArray(lines)
      ? lines.flatMap((line) => parseFailed(String(line)) ?? [])
      : [],
    failedRuns: Number(run?.summary[failedRunsKey] ?? 0),
  };
}

/**
 * The opinions whose docket page has to be read: those without an entry, and those that changed
 * after theirs was read. Newest first, and then those that failed before, in the order the last
 * run left them.
 */
async function findTargets(
  db: SourceContext["db"],
  opinions: JudgedOpinion[],
  earlier: Map<string, Failed>,
): Promise<Target[]> {
  const stored = await db
    .select({
      term: courtJudgments.term,
      rNumber: courtJudgments.rNumber,
      entryOn: courtJudgments.entryOn,
      docketUrl: courtJudgments.docketUrl,
      fetchedAt: courtJudgments.fetchedAt,
    })
    .from(courtJudgments);
  const judgments = new Map(stored.map((row) => [labelOf(row), row]));
  const places = new Map(
    [...earlier.keys()].map((label, place) => [label, place]),
  );
  const placeOf = ({ label }: Target) => places.get(label) ?? -1;
  return opinions
    .filter((opinion) => {
      const judgment = judgments.get(labelOf(opinion));
      return (
        !judgment ||
        opinion.isChanged ||
        // A change that an earlier run stored but had no time to read again.
        (opinion.updatedAt !== null &&
          opinion.updatedAt > judgment.fetchedAt) ||
        judgment.entryOn !== opinion.decidedOn ||
        judgment.docketUrl !== docketUrl(opinion.docketNumber)
      );
    })
    .map((opinion) => ({ ...opinion, label: labelOf(opinion), failedAt: null }))
    .sort((a, b) => placeOf(a) - placeOf(b) || newestFirst(a, b));
}

function readPage(page: string, opinion: JudgedOpinion): Read {
  try {
    const entry = readDocket(page, opinion.docketNumber, opinion.decidedOn);
    return typeof entry === "string"
      ? { kind: "none", reason: entry }
      : { kind: "entry", ...entry };
  } catch {
    // The reader throws only on a page that it does not know.
    return { kind: "none", reason: "unreadable page" };
  }
}

/** Whether the page is one that we know as the docket page of the case, with an entry or not. */
const isDocketPage = (read: Read) =>
  read.kind === "entry" || read.reason !== "unreadable page";

/**
 * Reads the docket pages that are due, and counts every one that gave no entry. `error` is set if
 * no docket page could be read for so long that the run has to fail.
 */
export async function fetchEntries(
  { db, clock, deadline, now }: SourceContext,
  client: SupremeCourtClient,
  opinions: JudgedOpinion[],
): Promise<{ entries: Entry[]; summary: RunSummary; error: string | null }> {
  const { failed: listed, failedRuns } = await findEarlier(db);
  // What failed before the Court corrected the opinion says nothing about it now.
  const changed = new Set(
    opinions.filter(({ isChanged }) => isChanged).map(labelOf),
  );
  const earlier = new Map(
    listed
      .filter(({ label }) => !changed.has(label))
      .map((failed) => [failed.label, failed]),
  );
  const unstored = await findTargets(db, opinions, earlier);
  const targets = unstored.filter(({ label }) => {
    const failed = earlier.get(label);
    return !failed || failed.notBefore <= now;
  });
  const addresses = new Map(
    targets.flatMap((target) => {
      const url = docketUrl(target.docketNumber);
      return url ? [[target.label, url] as const] : [];
    }),
  );
  const asked = targets.filter(({ label }) => addresses.has(label));
  const before = client.requests;
  let refusedInARow = 0;
  const isRefusing = () => refusedInARow >= maxRefusedRequests;
  // Failures that are not the page's own fault, or may not be.
  const refused = new Set<string>();
  const temporary = new Set<string>();
  // Whether any page was one that we know as the docket page of its case, with an entry or not.
  let siteWorks = false;
  // If none is, one that could be read before shows whether the site or the pages are at fault.
  const due = new Set(unstored.map(({ label }) => label));
  const [known] = opinions
    .filter((opinion) => !due.has(labelOf(opinion)))
    .sort(newestFirst);

  async function readTarget(target: Target): Promise<Read> {
    try {
      const page = await client.get(addresses.get(target.label) ?? "");
      refusedInARow = 0;
      const read = readPage(page, target);
      if (isDocketPage(read)) siteWorks = true;
      return read;
    } catch (error) {
      if (error instanceof RequestError) {
        const isRefusal = refusalStatuses.has(error.status ?? 0);
        refusedInARow = isRefusal ? refusedInARow + 1 : 0;
        if (isRefusal) refused.add(target.label);
        else if (error.isTransient) temporary.add(target.label);
      }
      throw error;
    }
  }

  const { fetched, failures, stoppedBy } = await fetchRecords<Target, Read>(
    {
      budget: {
        get remaining() {
          const reserved = known && !siteWorks ? 1 : 0;
          return isRefusing()
            ? 0
            : docketBudget - reserved - (client.requests - before);
        },
      },
      clock,
      deadline,
      // The Court asks for a second between requests.
      detailConcurrency: 1,
    },
    asked,
    1,
    readTarget,
  );

  const entries = fetched.flatMap(({ record, detail }) =>
    detail.kind === "entry"
      ? {
          opinion: record,
          docketUrl: addresses.get(record.label) ?? "",
          text: detail.text,
          filer: detail.filer,
        }
      : [],
  );
  const failed: Failure<Target>[] = [
    ...targets
      .filter(({ label }) => !addresses.has(label))
      .map((record) => ({ record, reason: "no docket number we know" })),
    ...fetched.flatMap(({ record, detail }) =>
      detail.kind === "none" ? { record, reason: detail.reason } : [],
    ),
    ...failures,
  ];
  const withReason = (reason: string) =>
    failed.filter((failure) => failure.reason === reason).length;
  const missing = withReason("no entry");
  const several = withReason("several entries");
  const notFound = withReason("404");
  const tried = new Set(
    [...fetched, ...failed].map(({ record }) => record.label),
  );
  const untried = unstored.filter(({ label }) => !tried.has(label));

  /** Asks for the page of the newest stored entry. Nothing of it is stored. */
  async function readKnownPage(): Promise<string> {
    if (!known) return "none stored";
    if (clock() >= deadline) return "deadline";
    try {
      const read = readPage(
        await client.get(docketUrl(known.docketNumber) ?? ""),
        known,
      );
      return isDocketPage(read) ? "read" : "unreadable page";
    } catch (error) {
      if (error instanceof RequestError) return failureReason(error);
      throw error;
    }
  }
  const knownPage =
    client.requests > before && !siteWorks ? await readKnownPage() : null;
  if (knownPage === "read") siteWorks = true;
  // A run that did not ask for any page, or had none to compare with, leaves the count as it is.
  const isJudged =
    knownPage !== null &&
    knownPage !== "none stored" &&
    knownPage !== "deadline";
  // If no opinion is without its entry, nothing is missing, and no request could end the count.
  const failedRunsNow =
    siteWorks || unstored.length === 0 ? 0 : failedRuns + (isJudged ? 1 : 0);
  const isFailing = failedRunsNow >= maxFailedRuns;
  const inADay = new Date(now.getTime() + day);
  const unresolved = [
    ...untried.flatMap(({ label }) => earlier.get(label) ?? []),
    ...failed.map(({ record: { label }, reason }) => {
      const last = earlier.get(label);
      // A refusal is about us and not about the opinion.
      return refused.has(label)
        ? { label, reason, count: last?.count ?? 0, notBefore: now }
        : afterFailure(label, reason, last, now, {
            isTemporary: temporary.has(label),
          });
    }),
  ].map((waiting) => ({
    ...waiting,
    // Only a page that can be read ends the failing of runs, so ask for one within a day.
    notBefore:
      isFailing && waiting.notBefore > inADay ? inADay : waiting.notBefore,
  }));
  const kept = keepFailed(unresolved);
  return {
    entries,
    error: isFailing
      ? `supreme-court: no docket page could be read in ${failedRunsNow} runs, nor one that could be read before`
      : null,
    summary: {
      docketRequests: client.requests - before,
      docketKnownPage: knownPage,
      [failedRunsKey]: failedRunsNow,
      judgmentsMissing: missing,
      judgmentsSeveralEntries: several,
      judgmentsNotFound: notFound,
      judgmentsFailed: failed.length - missing - several - notFound,
      judgmentsPending: targets.length - tried.size,
      judgmentsWaiting: unstored.length - targets.length,
      judgmentsStoppedBy: isRefusing() ? "refusals" : stoppedBy,
      [unresolvedKey]: kept.map(formatFailed),
      judgmentsUnresolvedDropped: unresolved.length - kept.length,
    },
  };
}

/** Writes the site's reading of an entry, in place of an earlier one. */
async function storeReading(
  tx: Tx,
  { term, rNumber }: Pick<JudgedOpinion, "term" | "rNumber">,
  { positions, refusal: _refusal, refusalCode: _code, ...reading }: Judgment,
) {
  const isOpinion = and(
    eq(courtJudgments.term, term),
    eq(courtJudgments.rNumber, rNumber),
  );
  await tx
    .update(courtJudgments)
    .set({ ...reading, rulesVersion: JUDGMENT_RULES_VERSION })
    .where(isOpinion);
  await tx
    .delete(courtJusticePositions)
    .where(
      and(
        eq(courtJusticePositions.term, term),
        eq(courtJusticePositions.rNumber, rNumber),
      ),
    );
  if (positions) {
    await tx
      .insert(courtJusticePositions)
      .values(positions.map((position) => ({ term, rNumber, ...position })));
  }
}

/** Who brought the case, from the party that an earlier reading stored. */
function filerOf(prevailingParty: string | null): Filer | null {
  if (prevailingParty === "petitioner" || prevailingParty === "respondent") {
    return "petitioner";
  }
  return prevailingParty === null ? null : "appellant";
}

const judged = {
  term: courtOpinions.term,
  rNumber: courtOpinions.rNumber,
  docketNumber: courtOpinions.docketNumber,
  decidedOn: courtOpinions.decidedOn,
  authorCode: courtOpinions.authorCode,
};
const isOfOpinion = and(
  eq(courtOpinions.term, courtJudgments.term),
  eq(courtOpinions.rNumber, courtJudgments.rNumber),
);

/**
 * Reads again the stored entries that other rules read, and says how many there were. It needs
 * no request, so a run does it before it asks the Court for anything, and in a transaction of its
 * own: the pages show only what the current rules read, and a run that fails on the Court's lists
 * must not leave them without a result.
 */
export function readStoredAgain(db: SourceContext["db"]): Promise<number> {
  return db.transaction(async (tx) => {
    const stale = await tx
      .select({
        ...judged,
        entryText: courtJudgments.entryText,
        prevailingParty: courtJudgments.prevailingParty,
      })
      .from(courtJudgments)
      .innerJoin(courtOpinions, isOfOpinion)
      // Also newer rules, after a release was taken back.
      .where(ne(courtJudgments.rulesVersion, JUDGMENT_RULES_VERSION));
    for (const { entryText, prevailingParty, ...opinion } of stale) {
      // The entry does not say who brought the case, so the older reading has to.
      const filer = filerOf(prevailingParty);
      await storeReading(
        tx,
        opinion,
        readJudgment(entryText, { ...opinion, filer }),
      );
    }
    return stale.length;
  });
}

/**
 * Writes the entries and what the rules read from them. Reads the stored entries again that other
 * rules read, and those of every opinion that this run changed, because a reading depends on the
 * opinion's author and number and its page may not have arrived. The opinions have to be written first. The counts of readings are of every
 * opinion of `terms`, whether or not this run wrote it.
 */
export async function storeJudgments(
  tx: Tx,
  terms: number[],
  opinions: JudgedOpinion[],
  entries: Entry[],
  now: Date,
  /** How many entries `readStoredAgain` read before this run asked for anything. */
  readBefore: number,
): Promise<RunSummary> {
  // An entry of another day or case than the opinion now has is not the opinion's entry.
  let removed = 0;
  const stored = await tx
    .select({
      term: courtJudgments.term,
      rNumber: courtJudgments.rNumber,
      entryOn: courtJudgments.entryOn,
      docketUrl: courtJudgments.docketUrl,
    })
    .from(courtJudgments)
    .where(inArray(courtJudgments.term, terms));
  const current = new Map(
    opinions.map((opinion) => [labelOf(opinion), opinion]),
  );
  for (const judgment of stored) {
    const opinion = current.get(labelOf(judgment));
    if (
      !opinion ||
      (judgment.entryOn === opinion.decidedOn &&
        judgment.docketUrl === docketUrl(opinion.docketNumber))
    ) {
      continue;
    }
    removed += 1;
    await tx
      .delete(courtJudgments)
      .where(
        and(
          eq(courtJudgments.term, judgment.term),
          eq(courtJudgments.rNumber, judgment.rNumber),
        ),
      );
  }

  const filers = new Map<string, Filer | null>();
  for (const { opinion, docketUrl, text, filer } of entries) {
    const { term, rNumber, decidedOn } = opinion;
    filers.set(labelOf(opinion), filer);
    // Version 0 marks it for the reading below.
    const row = {
      entryOn: decidedOn,
      entryText: text,
      docketUrl,
      rulesVersion: 0,
      fetchedAt: now,
    };
    await tx
      .insert(courtJudgments)
      .values({ term, rNumber, ...row })
      .onConflictDoUpdate({
        target: [courtJudgments.term, courtJudgments.rNumber],
        set: row,
      });
  }
  const unread = await tx
    .select({
      ...judged,
      entryText: courtJudgments.entryText,
      prevailingParty: courtJudgments.prevailingParty,
    })
    .from(courtJudgments)
    .innerJoin(courtOpinions, isOfOpinion)
    .where(
      or(
        // Also newer rules, after a release was taken back.
        ne(courtJudgments.rulesVersion, JUDGMENT_RULES_VERSION),
        ...opinions
          .filter(({ isChanged }) => isChanged)
          .map(({ term, rNumber }) =>
            and(
              eq(courtJudgments.term, term),
              eq(courtJudgments.rNumber, rNumber),
            ),
          ),
      ),
    );
  for (const { entryText, prevailingParty, ...opinion } of unread) {
    const label = labelOf(opinion);
    const judgedCase: JudgedCase = {
      ...opinion,
      // The entry does not say who brought the case, so an older reading has to.
      filer: filers.has(label)
        ? (filers.get(label) ?? null)
        : filerOf(prevailingParty),
    };
    await storeReading(tx, opinion, readJudgment(entryText, judgedCase));
  }

  const readings = await tx
    .select({
      ...judged,
      entryText: courtJudgments.entryText,
      result: courtJudgments.result,
      prevailingParty: courtJudgments.prevailingParty,
      isPlaced: sql<boolean>`exists (select from ${courtJusticePositions} where ${courtJusticePositions.term} = ${courtJudgments.term} and ${courtJusticePositions.rNumber} = ${courtJudgments.rNumber})`,
    })
    .from(courtJudgments)
    .innerJoin(courtOpinions, isOfOpinion)
    .where(inArray(courtJudgments.term, terms))
    .orderBy(desc(courtJudgments.term), desc(courtJudgments.rNumber));
  // An unsigned opinion is refused as a matter of course. Any other refusal can be new wording.
  const refused = readings
    .filter(
      ({ isPlaced, authorCode }) => !isPlaced && authorCode !== PER_CURIAM,
    )
    .map((reading) => ({
      label: labelOf(reading),
      reason: readJudgment(reading.entryText, { ...reading, filer: null })
        .refusalCode,
    }));
  const placed = readings.filter(({ isPlaced }) => isPlaced).length;
  const isOnApplication = (reading: { docketNumber: string }) =>
    isApplication(reading.docketNumber);
  return {
    judgmentsListed: opinions.length,
    judgmentsStored: entries.length,
    judgmentsReadAgain: unread.length - entries.length + readBefore,
    judgmentsRemoved: removed,
    positionsPlaced: placed,
    positionsRefused: readings.length - placed,
    judgmentsOnApplications: readings.filter(isOnApplication).length,
    resultUnread: readings.filter(
      (reading) => reading.result === null && !isOnApplication(reading),
    ).length,
    partyUnread: readings.filter(
      ({ result, prevailingParty }) =>
        prevailingParty === null &&
        (result === "affirmed" || result === "reversed"),
    ).length,
    rosterNotChecked: refused.filter(
      ({ reason }) => reason === "roster-not-checked",
    ).length,
    signedRefused: refused.length,
    signedRefusals: refused
      .slice(0, maxRefusals)
      .map(({ label, reason }) => `${label}: ${reason}`),
  };
}
