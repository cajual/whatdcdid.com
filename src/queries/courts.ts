import { and, asc, desc, eq, gte, lte, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  courtArguments,
  courtOpinionRevisions,
  courtOpinions,
  ingestRuns,
} from "../db/schema";
import { latestFinish } from "../ingest/freshness";
import { knownCount } from "../lib/courts";
import { shareDocket } from "../supreme-court/dockets";
import {
  type CourtList,
  missingLists,
  type TermCounts,
  termCounts,
} from "../supreme-court/summary";
import { inSnapshot } from "./snapshot";

// The rules are in docs/wiki/courts-page.md.

export interface OpinionRow {
  rNumber: number;
  decidedOn: string;
  docketNumber: string;
  caseName: string;
  authorCode: string;
  courtSummary: string | null;
  pdfUrl: string;
  /** Oldest first. */
  revisedOn: string[];
  /** Those stored under one of its docket numbers from before it, oldest first. */
  arguments: { arguedOn: string; transcriptUrl: string }[];
}

export interface ArgumentRow {
  docketNumber: string;
  arguedOn: string;
  caseName: string;
  transcriptUrl: string;
  /** Those under one of its docket numbers in its term or a later one, and not from before it, oldest first. */
  opinions: { term: number; rNumber: number; decidedOn: string }[];
}

export interface CourtsPage {
  /** The newest first. */
  opinions: OpinionRow[];
  /** The newest first, and those of one day by docket number. */
  arguments: ArgumentRow[];
  /** What the last run that stored the lists says about the term, or null if it did not read it. */
  counts: TermCounts | null;
  /** How many opinions of this term and the next that run could not read. */
  unreadOpinions: number;
  /** The lists of the term that the Court did not have yet when that run asked for them. */
  missing: CourtList[];
  /** When that run finished. It can be later than `updated`, because it may have failed. */
  readAt: Date | null;
  /** When a run last succeeded. */
  updated: Date | null;
}

/**
 * The runs that stored what the Court's lists gave. A run that read the lists and then failed on
 * the pages of single cases is one of them: it is recorded as failed, and its summary says what
 * it stored. Any other failed run stored nothing.
 */
const storedLists = and(
  eq(ingestRuns.source, "supreme-court"),
  or(
    eq(ingestRuns.status, "succeeded"),
    and(
      eq(ingestRuns.status, "failed"),
      sql`jsonb_exists(${ingestRuns.summary}, 'opinionsStored')`,
    ),
  ),
);

/** The summary of the last run that stored the lists. */
function listsSummary(db: Db) {
  const latest = db
    .select({ summary: ingestRuns.summary })
    .from(ingestRuns)
    .where(storedLists)
    .orderBy(desc(ingestRuns.finishedAt))
    .limit(1);
  return sql<Record<string, unknown> | null>`${latest}`.mapWith(
    ingestRuns.summary,
  );
}

/** What the home page shows of a term. */
export interface CourtsSummary {
  term: number;
  /** Null if the site has none and the Court's list is not known to have none. */
  opinions: number | null;
  arguments: number | null;
  /** The newest three opinions. */
  newest: Pick<OpinionRow, "rNumber" | "decidedOn" | "caseName">[];
  counts: TermCounts | null;
  missing: CourtList[];
  updated: Date | null;
}

/** One query, because the home page makes many. */
export async function courtsSummary(
  db: Db,
  term: number,
): Promise<CourtsSummary> {
  const [row] = await db
    .select({
      opinions: sql<number>`(select count(*)::int from ${courtOpinions} where ${courtOpinions.term} = ${term})`,
      arguments: sql<number>`(select count(*)::int from ${courtArguments} where ${courtArguments.term} = ${term})`,
      newest: sql<CourtsSummary["newest"]>`(
        select coalesce(json_agg(n order by n."decidedOn" desc, n."rNumber" desc), '[]')
        from (
          select ${courtOpinions.rNumber} as "rNumber", ${courtOpinions.decidedOn} as "decidedOn", ${courtOpinions.caseName} as "caseName"
          from ${courtOpinions}
          where ${courtOpinions.term} = ${term}
          order by ${courtOpinions.decidedOn} desc, ${courtOpinions.rNumber} desc
          limit 3
        ) n
      )`,
      summary: listsSummary(db),
      updated: latestFinish(db, "supreme-court"),
    })
    .from(sql`(select 1) as one`);
  if (!row) throw new Error("a query without a condition gave no row");
  const counts = termCounts(row.summary, term);
  return {
    term,
    opinions: knownCount(row.opinions, counts?.opinionsListed),
    arguments: knownCount(row.arguments, counts?.argumentsListed),
    newest: row.newest,
    counts,
    missing: missingLists(row.summary, term),
    updated: row.updated,
  };
}

const byNumber = new Intl.Collator("en-US", { numeric: true });

/** What the page on the Supreme Court shows for a term, in one snapshot. */
export function courtsPage(db: Db, term: number): Promise<CourtsPage> {
  return inSnapshot(db, async (snapshot) => {
    const [run] = await snapshot
      .select({
        finishedAt: ingestRuns.finishedAt,
        summary: ingestRuns.summary,
        updated: latestFinish(snapshot, "supreme-court"),
      })
      .from(ingestRuns)
      .where(storedLists)
      .orderBy(desc(ingestRuns.finishedAt))
      .limit(1);
    const opinions = await snapshot
      .select({
        rNumber: courtOpinions.rNumber,
        decidedOn: courtOpinions.decidedOn,
        docketNumber: courtOpinions.docketNumber,
        caseName: courtOpinions.caseName,
        authorCode: courtOpinions.authorCode,
        courtSummary: courtOpinions.courtSummary,
        pdfUrl: courtOpinions.pdfUrl,
      })
      .from(courtOpinions)
      .where(eq(courtOpinions.term, term))
      .orderBy(desc(courtOpinions.decidedOn), desc(courtOpinions.rNumber));
    const revisions = await snapshot
      .select({
        rNumber: courtOpinionRevisions.rNumber,
        revisedOn: courtOpinionRevisions.revisedOn,
      })
      .from(courtOpinionRevisions)
      .where(eq(courtOpinionRevisions.term, term))
      .orderBy(asc(courtOpinionRevisions.revisedOn));
    const argued = await snapshot
      .select({
        docketNumber: courtArguments.docketNumber,
        arguedOn: courtArguments.arguedOn,
        caseName: courtArguments.caseName,
        transcriptUrl: courtArguments.transcriptUrl,
      })
      .from(courtArguments)
      .where(eq(courtArguments.term, term));
    // All of them, because a docket number as printed can name several cases. A term has under 100.
    const ofArguments = await snapshot
      .select({
        docketNumber: courtOpinions.docketNumber,
        term: courtOpinions.term,
        rNumber: courtOpinions.rNumber,
        decidedOn: courtOpinions.decidedOn,
      })
      .from(courtOpinions)
      .where(gte(courtOpinions.term, term))
      .orderBy(asc(courtOpinions.term), asc(courtOpinions.rNumber));

    const ofOpinions = await snapshot
      .select({
        docketNumber: courtArguments.docketNumber,
        arguedOn: courtArguments.arguedOn,
        transcriptUrl: courtArguments.transcriptUrl,
      })
      .from(courtArguments)
      .where(lte(courtArguments.term, term))
      .orderBy(asc(courtArguments.arguedOn));

    const counts = termCounts(run?.summary ?? null, term);
    const next = termCounts(run?.summary ?? null, term + 1);
    return {
      opinions: opinions.map((opinion) => ({
        ...opinion,
        revisedOn: revisions
          .filter(({ rNumber }) => rNumber === opinion.rNumber)
          .map(({ revisedOn }) => revisedOn),
        arguments: ofOpinions
          .filter(
            ({ docketNumber, arguedOn }) =>
              shareDocket(docketNumber, opinion.docketNumber) &&
              arguedOn <= opinion.decidedOn,
          )
          .map(({ docketNumber: _, ...argument }) => argument),
      })),
      arguments: argued
        .toSorted(
          (a, b) =>
            b.arguedOn.localeCompare(a.arguedOn) ||
            byNumber.compare(a.docketNumber, b.docketNumber),
        )
        .map((argument) => ({
          ...argument,
          opinions: ofArguments
            .filter(
              ({ docketNumber, decidedOn }) =>
                shareDocket(docketNumber, argument.docketNumber) &&
                decidedOn >= argument.arguedOn,
            )
            .map(({ docketNumber: _, ...opinion }) => opinion),
        })),
      counts,
      unreadOpinions:
        (counts?.opinionsRejected ?? 0) + (next?.opinionsRejected ?? 0),
      missing: missingLists(run?.summary ?? null, term),
      readAt: run?.finishedAt ?? null,
      updated: run?.updated ?? null,
    };
  });
}
