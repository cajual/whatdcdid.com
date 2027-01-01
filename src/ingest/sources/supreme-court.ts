import { getTableColumns, inArray, type SQL, sql } from "drizzle-orm";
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
import { summarizeTerm } from "../../supreme-court/summary";
import { currentTerm } from "../../supreme-court/terms";
import type { Source, Tx } from "../types";

type List = "opinions" | "arguments";

interface TermLists {
  term: number;
  opinions: ReturnType<typeof readOpinions>;
  arguments: NonNullable<ReturnType<typeof readArguments>>;
}

/** Names the list in the error of a page that cannot be used. */
function read<T>(what: List, term: number, parse: () => T): T {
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
async function fetchOpinions(client: SupremeCourtClient, term: number) {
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
  const opinions = read("opinions", term, () => readOpinions(page, term));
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
async function fetchArguments(client: SupremeCourtClient, term: number) {
  const page = await client.get(argumentsUrl(term));
  const argued = read("arguments", term, () => readArguments(page, term));
  if (argued?.items.length === 0) {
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
async function fetchTerms(client: SupremeCourtClient, current: number) {
  const terms: TermLists[] = [];
  const missing: List[] = [];
  for (const term of [current - 1, current]) {
    const opinions = await fetchOpinions(client, term);
    const argued = await fetchArguments(client, term);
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

type StoredOpinion = Pick<
  typeof courtOpinions.$inferSelect,
  "term" | "rNumber" | "docketNumber" | "citation" | "courtSummary"
>;

/**
 * Fails the run if the Court's numbers no longer mean what they did when they were stored: the
 * number of an opinion is half of its key, and the numbers only ever go up.
 */
function checkNumbers(
  term: number,
  items: OpinionItem[],
  stored: StoredOpinion[],
) {
  const listed = new Map(items.map((item) => [item.rNumber, item]));
  for (const { rNumber, docketNumber } of stored) {
    const item = listed.get(rNumber);
    if (!item) {
      throw new Error(
        `supreme-court: the list of opinions of ${term} goes up to R-${listed.size}, but R-${rNumber} is stored`,
      );
    }
    if (item.docketNumber !== null && item.docketNumber !== docketNumber) {
      throw new Error(
        `supreme-court: R-${rNumber} of ${term} was ${docketNumber} and is now ${item.docketNumber}`,
      );
    }
  }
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
 * Supreme Court's own lists. What the Court no longer lists stays.
 */
export const supremeCourt: Source = {
  id: "supreme-court",
  async run(ctx) {
    // This source runs last, so the others can have used all the time. Its four requests are
    // few enough to finish once they have begun.
    if (ctx.clock() >= ctx.deadline) {
      return {
        opinionsStored: 0,
        revisionsStored: 0,
        argumentsStored: 0,
        requests: 0,
        stoppedBy: "deadline",
      };
    }
    // Fetch everything before the first use of `tx`, so no table is locked while a request
    // is in flight.
    const current = currentTerm(ctx.now);
    const client = createSupremeCourtClient(ctx);
    const { terms, missing } = await fetchTerms(client, current);

    const numbers = [current - 1, current];
    const storedOpinions = await ctx.db
      .select({
        term: courtOpinions.term,
        rNumber: courtOpinions.rNumber,
        docketNumber: courtOpinions.docketNumber,
        citation: courtOpinions.citation,
        courtSummary: courtOpinions.courtSummary,
      })
      .from(courtOpinions)
      .where(inArray(courtOpinions.term, numbers))
      .orderBy(
        sql`${courtOpinions.term} desc`,
        sql`${courtOpinions.rNumber} desc`,
      );
    const storedArguments = await ctx.db
      .select({
        term: courtArguments.term,
        docketNumber: courtArguments.docketNumber,
        arguedOn: courtArguments.arguedOn,
      })
      .from(courtArguments)
      .where(inArray(courtArguments.term, numbers));
    const storedOf = (term: number) =>
      storedOpinions.filter((opinion) => opinion.term === term);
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
    for (const { term, opinions } of terms) {
      checkNumbers(term, opinions.items, storedOf(term));
    }

    const stored = { opinions: 0, revisions: 0, arguments: 0 };
    let summary = {};
    for (const { term, opinions, arguments: argued } of terms) {
      const before = new Map(
        storedOf(term).map((opinion) => [opinion.rNumber, opinion]),
      );
      const readable = opinions.items.flatMap(({ opinion }) => opinion ?? []);
      const written = await storeOpinions(
        ctx.tx,
        term,
        readable.map((opinion) =>
          keepStoredValues(opinion, before.get(opinion.rNumber)),
        ),
        ctx.now,
      );
      stored.opinions += written.opinions;
      stored.revisions += written.revisions;
      stored.arguments += await storeArguments(
        ctx.tx,
        term,
        argued.items,
        ctx.now,
      );

      const listed = new Set(
        argued.items.map((item) => `${item.docketNumber} ${item.arguedOn}`),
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
          argumentsRejected: argued.rejected.length,
          argumentsUnlisted: storedArguments.filter(
            (argument) =>
              argument.term === term &&
              !listed.has(`${argument.docketNumber} ${argument.arguedOn}`) &&
              // One that could not be read is still listed.
              !argued.rejected.includes(argument.docketNumber),
          ).length,
        }),
      };
    }
    return {
      opinionsStored: stored.opinions,
      revisionsStored: stored.revisions,
      argumentsStored: stored.arguments,
      requests: client.requests,
      stoppedBy: null,
      listsMissing: missing.map((what) => `${what} of ${current}`),
      ...summary,
    };
  },
};
