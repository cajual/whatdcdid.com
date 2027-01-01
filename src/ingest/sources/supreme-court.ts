import { and, eq, getTableColumns, inArray, type SQL, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import type { Db } from "../../db/client";
import {
  courtArguments,
  courtOpinionRevisions,
  courtOpinions,
} from "../../db/schema";
import {
  createSupremeCourtClient,
  type SupremeCourtClient,
  SupremeCourtError,
} from "../../supreme-court/client";
import { docketsOf } from "../../supreme-court/dockets";
import {
  type Argument,
  argumentsUrl,
  missingOpinionsUrl,
  type Opinion,
  type OpinionItem,
  opinionsUrl,
  readArguments,
  readOpinions,
} from "../../supreme-court/pages";
import {
  type CourtList,
  nameList,
  summarizeTerm,
} from "../../supreme-court/summary";
import { currentTerm, dayInWashington } from "../../supreme-court/terms";
import { IncompleteRun, type Source, type Tx } from "../types";
import {
  fetchEntries,
  type JudgedOpinion,
  readStoredAgain,
  storeJudgments,
} from "./supreme-court-judgments";

interface TermLists {
  term: number;
  opinions: ReturnType<typeof readOpinions>;
  arguments: NonNullable<ReturnType<typeof readArguments>>;
}

/** Names the list in the error of a page that cannot be used. */
function read<T>(what: CourtList, term: number, parse: () => T): T {
  try {
    return parse();
  } catch (cause) {
    const problem = cause instanceof Error ? cause.message : String(cause);
    throw new Error(
      `supreme-court: the list of ${what} of ${term} cannot be used: ${problem}`,
    );
  }
}

/** The term's list of opinions, or null if the Court's site has none for it. */
async function fetchOpinions(
  client: SupremeCourtClient,
  term: number,
  today: string,
) {
  let page: string;
  try {
    page = await client.get(opinionsUrl(term));
  } catch (error) {
    if (
      error instanceof SupremeCourtError &&
      error.redirectedTo === missingOpinionsUrl
    ) {
      return null;
    }
    throw error;
  }
  const opinions = read("opinions", term, () =>
    readOpinions(page, term, today),
  );
  // A list of one cannot show that the page has changed, and early in a term it can be that one.
  if (
    opinions.items.length > 1 &&
    opinions.items.every(({ opinion }) => !opinion)
  ) {
    throw new Error(
      `supreme-court: none of the ${opinions.items.length} opinions of ${term} could be read`,
    );
  }
  return opinions;
}

/** The term's list of arguments, or null if the Court's site has none for it. */
async function fetchArguments(
  client: SupremeCourtClient,
  term: number,
  today: string,
) {
  const page = await client.get(argumentsUrl(term));
  const argued = read("arguments", term, () =>
    readArguments(page, term, today),
  );
  // As for opinions, a list of one cannot show that the page has changed.
  if (argued?.items.length === 0 && argued.rejected.length > 1) {
    throw new Error(
      `supreme-court: none of the ${argued.rejected.length} arguments of ${term} could be read`,
    );
  }
  return argued;
}

/**
 * Both lists of each term. One that is not complete and readable fails the run. Only those of the
 * current term can be missing: then the term is left out, and `missing` names them.
 */
async function fetchTerms(client: SupremeCourtClient, now: Date) {
  const current = currentTerm(now);
  const today = dayInWashington(now);
  const terms: TermLists[] = [];
  const missing: CourtList[] = [];
  for (const term of [current - 1, current]) {
    const opinions = await fetchOpinions(client, term, today);
    const argued = await fetchArguments(client, term, today);
    if (opinions && argued) {
      terms.push({ term, opinions, arguments: argued });
    } else {
      if (!opinions) missing.push("opinions");
      if (!argued) missing.push("arguments");
    }
    if (term === current) continue;
    if (missing.length > 0) {
      throw new Error(
        `supreme-court: the list of ${missing.join(" and ")} of ${term} is not there`,
      );
    }
    // Only a term in progress can be without an opinion.
    if (opinions?.items.length === 0) {
      throw new Error(
        `supreme-court: the list of opinions of ${term} is empty`,
      );
    }
  }
  return { terms, missing };
}

type StoredOpinion = typeof courtOpinions.$inferSelect;
type StoredRevision = Pick<
  typeof courtOpinionRevisions.$inferSelect,
  "term" | "rNumber" | "revisedOn" | "diffUrl"
>;
type ArgumentKey = Pick<
  typeof courtArguments.$inferSelect,
  "docketNumber" | "arguedOn"
>;
type StoredArgument = ArgumentKey & Pick<Argument, "transcriptUrl">;

/**
 * Fails the run if the Court's numbers no longer mean what they did when they were stored: the
 * number of an opinion is half of its key, and the numbers only ever go up. Another docket number
 * is a correction if the name and the day of the decision are still the same.
 */
function checkNumbers(
  term: number,
  items: OpinionItem[],
  stored: StoredOpinion[],
) {
  const listed = new Map(items.map((item) => [item.rNumber, item]));
  for (const { rNumber, docketNumber, caseName, decidedOn } of stored) {
    const item = listed.get(rNumber);
    if (!item) {
      throw new Error(
        `supreme-court: the list of opinions of ${term} goes up to R-${listed.size}, but R-${rNumber} is stored`,
      );
    }
    const isSameOpinion =
      item.opinion?.caseName === caseName &&
      item.opinion.decidedOn === decidedOn;
    if (
      item.docketNumber !== null &&
      item.docketNumber !== docketNumber &&
      !isSameOpinion
    ) {
      throw new Error(
        `supreme-court: R-${rNumber} of ${term} was ${docketNumber} and is now ${item.docketNumber}`,
      );
    }
  }
}

/**
 * The stored revisions that the list now gives another day, known by their link. One that is no
 * longer listed is as expected: the Court removes the links in time, and not always all at once.
 * Fails the run if two of them would become one.
 */
function findMovedRevisions(
  term: number,
  items: OpinionItem[],
  stored: StoredRevision[],
): { rNumber: number; from: string; to: string }[] {
  return items.flatMap(({ rNumber, opinion }) => {
    const revisions = opinion?.revisions ?? [];
    const before = stored.filter((revision) => revision.rNumber === rNumber);
    const has = (list: { revisedOn: string }[], day: string) =>
      list.some(({ revisedOn }) => revisedOn === day);
    // By the new day, the stored day that moves there.
    const moves = new Map<string, string>();
    return before
      .filter(({ revisedOn }) => !has(revisions, revisedOn))
      .flatMap(({ revisedOn, diffUrl }) => {
        const moved = revisions.find(
          (revision) =>
            revision.diffUrl === diffUrl && !has(before, revision.revisedOn),
        );
        if (!moved) return [];
        const other = moves.get(moved.revisedOn);
        if (other) {
          throw new Error(
            `supreme-court: the revisions of R-${rNumber} of ${term} on ${other} and ${revisedOn} are stored, but the list has their link only on ${moved.revisedOn}`,
          );
        }
        moves.set(moved.revisedOn, revisedOn);
        return { rNumber, from: revisedOn, to: moved.revisedOn };
      });
  });
}

/** Whether two arguments can be one of which the Court corrected the day or the docket number. */
function isCorrection(a: ArgumentKey, b: ArgumentKey): boolean {
  if (a.docketNumber === b.docketNumber) return true;
  const [one, other] = [docketsOf(a.docketNumber), docketsOf(b.docketNumber)];
  return (
    a.arguedOn === b.arguedOn &&
    one[0] === other[0] &&
    (one.every((docket) => other.includes(docket)) ||
      other.every((docket) => one.includes(docket)))
  );
}

/**
 * What the list means for the stored arguments: `moved` are those it now has with another day or
 * docket number. `held` are new entries that can be a stored argument, while an entry of the same
 * case could not be read: that one can be the stored argument too, so they wait for a run that can
 * tell. Fails the run if the list no longer has a stored argument, or if it is not certain which
 * one that is now.
 */
function compareArguments(
  term: number,
  { items, rejected }: TermLists["arguments"],
  stored: StoredArgument[],
): { moved: { from: StoredArgument; to: Argument }[]; held: Argument[] } {
  const keyOf = (key: ArgumentKey) => `${key.docketNumber} ${key.arguedOn}`;
  const listed = new Set(items.map(keyOf));
  const known = new Set(stored.map(keyOf));
  const unread = new Set(rejected.map((docket) => docketsOf(docket)[0]));
  const isUnread = ({ docketNumber }: ArgumentKey) =>
    unread.has(docketsOf(docketNumber)[0]);
  const added = items.filter((item) => !known.has(keyOf(item)));
  const notListed = stored.filter((argument) => !listed.has(keyOf(argument)));
  const gone = notListed.filter((argument) => !isUnread(argument));

  const taken = new Set<Argument>();
  const moved = gone.map((from) => {
    const possible = added.filter((item) => isCorrection(item, from));
    const [to, ...more] = possible.filter(
      ({ transcriptUrl }) => transcriptUrl === from.transcriptUrl,
    );
    // The transcript tells which one it is, if only one has it.
    if (to && more.length === 0 && !taken.has(to)) {
      taken.add(to);
      return { from, to };
    }
    const [only] = possible;
    if (
      !only ||
      possible.length > 1 ||
      gone.filter((other) => isCorrection(only, other)).length > 1
    ) {
      throw new Error(
        `supreme-court: the argument of ${from.docketNumber} on ${from.arguedOn} is stored, but the list of arguments of ${term} no longer has it`,
      );
    }
    return { from, to: only };
  });
  const held = added.filter((item) =>
    notListed.some(
      (argument) => isUnread(argument) && isCorrection(item, argument),
    ),
  );
  return { moved, held };
}

/** The opinion, with each value that could not be read this time replaced by the one stored. */
function keepStoredValues(
  opinion: Opinion,
  stored: StoredOpinion | undefined,
): Opinion {
  if (!stored) return opinion;
  return {
    ...opinion,
    ...Object.fromEntries(
      opinion.malformedColumns.map((column) => [column, stored[column]]),
    ),
  };
}

/**
 * The opinions of a term as they will stand once `listed` is written: those, and the stored ones
 * that could not be read this time.
 */
function opinionsAfter(
  term: number,
  listed: Opinion[],
  stored: Map<number, StoredOpinion>,
): JudgedOpinion[] {
  const numbers = new Set(listed.map(({ rNumber }) => rNumber));
  return [
    ...listed.map((opinion) => {
      const before = stored.get(opinion.rNumber);
      const isSame =
        before &&
        before.decidedOn === opinion.decidedOn &&
        before.docketNumber === opinion.docketNumber &&
        before.caseName === opinion.caseName &&
        before.authorCode === opinion.authorCode &&
        before.citation === opinion.citation &&
        before.courtSummary === opinion.courtSummary &&
        before.pdfUrl === opinion.pdfUrl;
      return {
        ...opinion,
        term,
        isChanged: !isSame,
        updatedAt: before?.updatedAt ?? null,
      };
    }),
    ...[...stored.values()]
      .filter(({ rNumber }) => !numbers.has(rNumber))
      .map((opinion) => ({ ...opinion, isChanged: false })),
  ];
}

/** What an upsert sets, and that it does so only if one of `compared` differs. */
function replacing(
  columns: Record<string, PgColumn>,
  compared: PgColumn[],
): { set: Record<string, SQL>; setWhere: SQL } {
  const excluded = ({ name }: PgColumn) =>
    sql`excluded.${sql.identifier(name)}`;
  return {
    set: Object.fromEntries(
      Object.entries(columns).map(([key, column]) => [key, excluded(column)]),
    ),
    setWhere: sql`(${sql.join(compared, sql`, `)}) is distinct from (${sql.join(compared.map(excluded), sql`, `)})`,
  };
}

/** Writes the opinions of a term that are new or have changed, and returns how many those were. */
export async function storeOpinions(
  tx: Tx | Db,
  term: number,
  opinions: Opinion[],
  now: Date,
): Promise<{ opinions: number; revisions: number }> {
  // Drizzle rejects an insert of no rows.
  if (opinions.length === 0) return { opinions: 0, revisions: 0 };
  const {
    firstSeenAt: _,
    updatedAt,
    ...content
  } = getTableColumns(courtOpinions);
  const written = await tx
    .insert(courtOpinions)
    .values(
      opinions.map(
        ({
          revisions: _revisions,
          malformedColumns: _malformedColumns,
          malformedRevisions: _malformedRevisions,
          ...opinion
        }) => ({ ...opinion, term, firstSeenAt: now, updatedAt: now }),
      ),
    )
    .onConflictDoUpdate({
      target: [courtOpinions.term, courtOpinions.rNumber],
      ...replacing({ ...content, updatedAt }, Object.values(content)),
    })
    .returning({ rNumber: courtOpinions.rNumber });

  const revisions = opinions.flatMap(({ rNumber, revisions }) =>
    revisions.map((revision) => ({
      ...revision,
      term,
      rNumber,
      firstSeenAt: now,
    })),
  );
  if (revisions.length === 0) {
    return { opinions: written.length, revisions: 0 };
  }
  const { diffUrl } = courtOpinionRevisions;
  const writtenRevisions = await tx
    .insert(courtOpinionRevisions)
    .values(revisions)
    .onConflictDoUpdate({
      target: [
        courtOpinionRevisions.term,
        courtOpinionRevisions.rNumber,
        courtOpinionRevisions.revisedOn,
      ],
      ...replacing({ diffUrl }, [diffUrl]),
    })
    .returning({ rNumber: courtOpinionRevisions.rNumber });
  return { opinions: written.length, revisions: writtenRevisions.length };
}

/** Writes the arguments of a term that are new or have changed, and returns how many those were. */
export async function storeArguments(
  tx: Tx | Db,
  term: number,
  argued: Argument[],
  now: Date,
): Promise<number> {
  // Drizzle rejects an insert of no rows.
  if (argued.length === 0) return 0;
  const { caseName, transcriptUrl, updatedAt } = courtArguments;
  const written = await tx
    .insert(courtArguments)
    .values(
      argued.map((argument) => ({
        ...argument,
        term,
        firstSeenAt: now,
        updatedAt: now,
      })),
    )
    .onConflictDoUpdate({
      target: [
        courtArguments.term,
        courtArguments.docketNumber,
        courtArguments.arguedOn,
      ],
      ...replacing({ caseName, transcriptUrl, updatedAt }, [
        caseName,
        transcriptUrl,
      ]),
    })
    .returning({ docketNumber: courtArguments.docketNumber });
  return written.length;
}

/**
 * The opinions and the argued cases of the current October Term and the one before, from the
 * Supreme Court's own lists, and the entry on each decision from the docket of its case. A
 * revision stays once the Court has removed the links.
 */
export const supremeCourt: Source = {
  id: "supreme-court",
  async run(ctx) {
    // It makes no request, so it is not held to the deadline.
    const readAgainFirst = await readStoredAgain(ctx.db);
    // A run that read nothing must not succeed, because pages show when one last did. The four
    // requests are few enough to finish once they have begun.
    if (ctx.clock() >= ctx.deadline) {
      throw new Error(
        "supreme-court: the deadline had passed before the first request",
      );
    }
    // Fetch everything before the first use of `tx`, so no table is locked while a request
    // is in flight.
    const current = currentTerm(ctx.now);
    const client = createSupremeCourtClient(ctx);
    const { terms, missing } = await fetchTerms(client, ctx.now);

    const numbers = [current - 1, current];
    const storedOpinions = await ctx.db
      .select()
      .from(courtOpinions)
      .where(inArray(courtOpinions.term, numbers))
      .orderBy(
        sql`${courtOpinions.term} desc`,
        sql`${courtOpinions.rNumber} desc`,
      );
    const storedRevisions = await ctx.db
      .select({
        term: courtOpinionRevisions.term,
        rNumber: courtOpinionRevisions.rNumber,
        revisedOn: courtOpinionRevisions.revisedOn,
        diffUrl: courtOpinionRevisions.diffUrl,
      })
      .from(courtOpinionRevisions)
      .where(inArray(courtOpinionRevisions.term, numbers))
      .orderBy(courtOpinionRevisions.rNumber, courtOpinionRevisions.revisedOn);
    const storedArguments = await ctx.db
      .select({
        term: courtArguments.term,
        docketNumber: courtArguments.docketNumber,
        arguedOn: courtArguments.arguedOn,
        transcriptUrl: courtArguments.transcriptUrl,
      })
      .from(courtArguments)
      .where(inArray(courtArguments.term, numbers))
      .orderBy(courtArguments.arguedOn, courtArguments.docketNumber);
    const ofTerm = <T extends { term: number }>(rows: T[], term: number) =>
      rows.filter((row) => row.term === term);
    if (
      missing.length > 0 &&
      [...storedOpinions, ...storedArguments].some(
        ({ term }) => term === current,
      )
    ) {
      throw new Error(
        `supreme-court: the list of ${missing.join(" and ")} of ${current} is not there, but records of that term are stored`,
      );
    }
    const checked = terms.map((lists) => {
      const { term, opinions } = lists;
      checkNumbers(term, opinions.items, ofTerm(storedOpinions, term));
      const before = new Map(
        ofTerm(storedOpinions, term).map((opinion) => [
          opinion.rNumber,
          opinion,
        ]),
      );
      const readable = opinions.items.flatMap(({ opinion }) => opinion ?? []);
      const kept = readable.map((opinion) =>
        keepStoredValues(opinion, before.get(opinion.rNumber)),
      );
      return {
        ...lists,
        readable,
        kept,
        judged: opinionsAfter(term, kept, before),
        movedRevisions: findMovedRevisions(
          term,
          opinions.items,
          ofTerm(storedRevisions, term),
        ),
        compared: compareArguments(
          term,
          lists.arguments,
          ofTerm(storedArguments, term),
        ),
      };
    });

    const judged = checked.flatMap((lists) => lists.judged);
    const dockets = await fetchEntries(ctx, client, judged);

    const stored = { opinions: 0, revisions: 0, arguments: 0 };
    let summary = {};
    for (const {
      term,
      opinions,
      arguments: argued,
      readable,
      kept,
      movedRevisions,
      compared,
    } of checked) {
      for (const { rNumber, from, to } of movedRevisions) {
        await ctx.tx
          .update(courtOpinionRevisions)
          .set({ revisedOn: to })
          .where(
            and(
              eq(courtOpinionRevisions.term, term),
              eq(courtOpinionRevisions.rNumber, rNumber),
              eq(courtOpinionRevisions.revisedOn, from),
            ),
          );
      }
      for (const { from, to } of compared.moved) {
        await ctx.tx
          .update(courtArguments)
          .set({ ...to, updatedAt: ctx.now })
          .where(
            and(
              eq(courtArguments.term, term),
              eq(courtArguments.docketNumber, from.docketNumber),
              eq(courtArguments.arguedOn, from.arguedOn),
            ),
          );
      }
      stored.revisions += movedRevisions.length;
      stored.arguments += compared.moved.length;

      const written = await storeOpinions(ctx.tx, term, kept, ctx.now);
      stored.opinions += written.opinions;
      stored.revisions += written.revisions;
      stored.arguments += await storeArguments(
        ctx.tx,
        term,
        argued.items.filter((item) => !compared.held.includes(item)),
        ctx.now,
      );

      const malformed = (column: Opinion["malformedColumns"][number]) =>
        readable.filter((opinion) => opinion.malformedColumns.includes(column))
          .length;
      summary = {
        ...summary,
        ...summarizeTerm(term, {
          opinionsListed: opinions.items.length,
          opinionsRejected: opinions.items.length - readable.length,
          decrees: opinions.decrees,
          summariesMalformed: malformed("courtSummary"),
          citationsMalformed: malformed("citation"),
          revisionsMalformed: readable.reduce(
            (sum, opinion) => sum + opinion.malformedRevisions,
            0,
          ),
          argumentsListed: argued.items.length + argued.rejected.length,
          argumentsRejected: argued.rejected.length + compared.held.length,
        }),
      };
    }
    const judgments = await storeJudgments(
      ctx.tx,
      terms.map(({ term }) => term),
      judged,
      dockets.entries,
      ctx.now,
      readAgainFirst,
    );
    const result = {
      opinionsStored: stored.opinions,
      revisionsStored: stored.revisions,
      argumentsStored: stored.arguments,
      requests: client.requests,
      listsMissing: missing.map((what) => nameList(what, current)),
      ...summary,
      ...dockets.summary,
      ...judgments,
    };
    // What the lists gave is kept. Pages show when a run last succeeded, so they say that the
    // data is getting old.
    return dockets.error ? new IncompleteRun(dockets.error, result) : result;
  },
};
