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
  ROSTER_NOT_CHECKED,
  readJudgment,
} from "../../supreme-court/judgment";
import { PER_CURIAM } from "../../supreme-court/justices";
import { type DetailRecord, type Failure, fetchRecords } from "../details";
import type { RunSummary, SourceContext, Tx } from "../types";

// The part of `supreme-court` that reads the Court's docket pages. It never fails a run because
// of a page: what it could not read is counted and named in the summary.

/** The most docket pages one run asks for. */
const docketBudget = 20;
/** The summary's field with the opinions to try last in the next run. */
const unresolvedKey = "judgmentsUnresolved";
/** How many refused opinions the summary names, and how much of each reason. */
const maxRefusals = 20;
const maxReasonLength = 160;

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

/** What the last run that kept such a list left unresolved, as "2026-3: no entry". */
async function findUnresolved(db: SourceContext["db"]): Promise<string[]> {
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
  return Array.isArray(lines) ? lines.map(String) : [];
}

/**
 * The opinions whose docket page has to be read: those without an entry, and those that changed
 * after theirs was read. Newest first, and then those that failed before, in the order the last
 * run left them.
 */
async function findTargets(
  db: SourceContext["db"],
  opinions: JudgedOpinion[],
  unresolved: string[],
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
    unresolved.map((line, place) => [line.split(":")[0] ?? "", place]),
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
    .sort(
      (a, b) =>
        placeOf(a) - placeOf(b) ||
        b.decidedOn.localeCompare(a.decidedOn) ||
        b.term - a.term ||
        b.rNumber - a.rNumber,
    );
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

/** Reads the docket pages that are due, and counts every one that gave no entry. */
export async function fetchEntries(
  { db, clock, deadline }: SourceContext,
  client: SupremeCourtClient,
  opinions: JudgedOpinion[],
): Promise<{ entries: Entry[]; summary: RunSummary }> {
  const unresolved = await findUnresolved(db);
  const targets = await findTargets(db, opinions, unresolved);
  const addresses = new Map(
    targets.flatMap((target) => {
      const url = docketUrl(target.docketNumber);
      return url ? [[target.label, url] as const] : [];
    }),
  );
  const asked = targets.filter(({ label }) => addresses.has(label));
  const before = client.requests;
  const { fetched, failures, stoppedBy } = await fetchRecords<Target, Read>(
    {
      budget: {
        get remaining() {
          return docketBudget - (client.requests - before);
        },
      },
      clock,
      deadline,
      // The Court asks for a second between requests.
      detailConcurrency: 1,
    },
    asked,
    1,
    async (target) =>
      readPage(await client.get(addresses.get(target.label) ?? ""), target),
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
  const waiting = new Set(
    targets.map(({ label }) => label).filter((label) => !tried.has(label)),
  );
  return {
    entries,
    summary: {
      docketRequests: client.requests - before,
      judgmentsMissing: missing,
      judgmentsSeveralEntries: several,
      judgmentsNotFound: notFound,
      judgmentsFailed: failed.length - missing - several - notFound,
      judgmentsPending: waiting.size,
      judgmentsStoppedBy: stoppedBy,
      [unresolvedKey]: [
        ...unresolved.filter((line) => waiting.has(line.split(":")[0] ?? "")),
        ...failed.map(({ record, reason }) => `${record.label}: ${reason}`),
      ],
    },
  };
}

/** Writes the site's reading of an entry, in place of an earlier one. */
async function storeReading(
  tx: Tx,
  { term, rNumber }: Pick<JudgedOpinion, "term" | "rNumber">,
  { positions, refusal: _refusal, ...reading }: Judgment,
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
      reason:
        readJudgment(reading.entryText, { ...reading, filer: null }).refusal ??
        "not placed",
    }));
  const placed = readings.filter(({ isPlaced }) => isPlaced).length;
  const isOnApplication = (reading: { docketNumber: string }) =>
    isApplication(reading.docketNumber);
  return {
    judgmentsListed: opinions.length,
    judgmentsStored: entries.length,
    judgmentsReadAgain: unread.length - entries.length,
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
      ({ reason }) => reason === ROSTER_NOT_CHECKED,
    ).length,
    signedRefused: refused.length,
    signedRefusals: refused
      .slice(0, maxRefusals)
      .map(({ label, reason }) =>
        `${label}: ${reason}`.slice(0, maxReasonLength),
      ),
  };
}
