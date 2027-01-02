import { and, asc, desc, eq, gte, lte, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  courtArguments,
  courtJudgments,
  courtJusticePositions,
  courtOpinionRevisions,
  courtOpinions,
  ingestRuns,
} from "../db/schema";
import { latestFinish } from "../ingest/freshness";
import { knownCount, type Position } from "../lib/courts";
import { shareDocket } from "../supreme-court/dockets";
import type { Result, Side } from "../supreme-court/judgment";
import { JUDGMENT_RULES_VERSION } from "../supreme-court/judgment";
import {
  type CourtList,
  missingLists,
  type TermCounts,
  termCounts,
} from "../supreme-court/summary";
import { type Explainer, opinionExplainers } from "./explainers";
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
  /** What the site reads in the docket's entry, or null if it has no entry. */
  judgment: {
    result: Result | null;
    isRemanded: boolean | null;
    prevailingParty: Side | null;
    majorityCount: number | null;
    dissentCount: number | null;
    entryText: string;
    docketUrl: string;
  } | null;
  /** Of every justice on the Court that day, or none. */
  positions: { justiceCode: string; position: Position }[];
  /** What a model wrote about it as it is now, or null. */
  explainer: Explainer | null;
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

/** A column of the last run that stored the lists. */
function ofListsRun(
  db: Db,
  column: typeof ingestRuns.summary | typeof ingestRuns.finishedAt,
) {
  return db
    .select({ value: column })
    .from(ingestRuns)
    .where(storedLists)
    .orderBy(desc(ingestRuns.finishedAt))
    .limit(1);
}

/** An opinion as far as the home page counts it. */
export interface JudgedOpinion {
  decidedOn: string;
  docketNumber: string;
  judgment: Pick<
    NonNullable<OpinionRow["judgment"]>,
    "result" | "isRemanded" | "majorityCount" | "dissentCount"
  > | null;
}

/** What the home page shows of the Court: the term in progress, and the one before it. */
export interface CourtsSummary {
  term: number;
  /** Null if the site has none and the Court's list is not known to have none. */
  opinions: number | null;
  counts: TermCounts | null;
  missing: CourtList[];
  /** The last complete term, with every opinion of it that the site has. `hasWholeTerm` says if that is all. */
  last: { term: number; opinions: JudgedOpinion[]; counts: TermCounts | null };
  /** When the last run that stored the lists finished. It can be later than `updated`. */
  readAt: Date | null;
  updated: Date | null;
}

const ofOpinion = (
  table: typeof courtJudgments | typeof courtJusticePositions,
) =>
  and(
    eq(table.term, courtOpinions.term),
    eq(table.rNumber, courtOpinions.rNumber),
  );

/**
 * The entry of an opinion, if the rules of this release have read it. After a change of the
 * rules a page shows no result until a run has read the entries again, because what the old
 * rules read can be what the change corrects.
 */
const readJudgment = and(
  ofOpinion(courtJudgments),
  eq(courtJudgments.rulesVersion, JUDGMENT_RULES_VERSION),
);

/** One query, because the home page makes many. `term` is the one in progress. */
export async function courtsSummary(
  db: Db,
  term: number,
): Promise<CourtsSummary> {
  const judged = db
    .select({
      decidedOn: sql`${courtOpinions.decidedOn}`.as("decidedOn"),
      docketNumber: sql`${courtOpinions.docketNumber}`.as("docketNumber"),
      judgment:
        sql`case when ${courtJudgments.term} is not null then json_build_object(
          'result', ${courtJudgments.result}, 'isRemanded', ${courtJudgments.isRemanded},
          'majorityCount', ${courtJudgments.majorityCount}, 'dissentCount', ${courtJudgments.dissentCount}
        ) end`.as("judgment"),
    })
    .from(courtOpinions)
    .leftJoin(courtJudgments, readJudgment)
    .where(eq(courtOpinions.term, term - 1))
    .orderBy(asc(courtOpinions.decidedOn), asc(courtOpinions.rNumber))
    .as("j");
  const [row] = await db
    .select({
      opinions: sql<number>`(select count(*)::int from ${courtOpinions} where ${courtOpinions.term} = ${term})`,
      last: sql<
        JudgedOpinion[]
      >`(select coalesce(json_agg(j), '[]') from ${judged})`,
      summary: sql<Record<
        string,
        unknown
      > | null>`${ofListsRun(db, ingestRuns.summary)}`.mapWith(
        ingestRuns.summary,
      ),
      readAt:
        sql<Date | null>`${ofListsRun(db, ingestRuns.finishedAt)}`.mapWith(
          ingestRuns.finishedAt,
        ),
      updated: latestFinish(db, "supreme-court"),
    })
    .from(sql`(select 1) as one`);
  if (!row) throw new Error("a query without a condition gave no row");
  const counts = termCounts(row.summary, term);
  return {
    term,
    opinions: knownCount(row.opinions, counts?.opinionsListed),
    counts,
    missing: missingLists(row.summary, term),
    last: {
      term: term - 1,
      opinions: row.last,
      counts: termCounts(row.summary, term - 1),
    },
    readAt: row.readAt,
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
        // Drizzle takes the whole object for null if its first column is, so that one is never null.
        judgment: {
          entryText: courtJudgments.entryText,
          result: courtJudgments.result,
          isRemanded: courtJudgments.isRemanded,
          prevailingParty: courtJudgments.prevailingParty,
          majorityCount: courtJudgments.majorityCount,
          dissentCount: courtJudgments.dissentCount,
          docketUrl: courtJudgments.docketUrl,
        },
        positions: sql<OpinionRow["positions"]>`(
          select coalesce(json_agg(json_build_object('justiceCode', ${courtJusticePositions.justiceCode}, 'position', ${courtJusticePositions.position})), '[]')
          from ${courtJusticePositions}
          where ${ofOpinion(courtJusticePositions)} and ${courtJudgments.term} is not null
        )`,
      })
      .from(courtOpinions)
      .leftJoin(courtJudgments, readJudgment)
      .where(eq(courtOpinions.term, term))
      .orderBy(desc(courtOpinions.decidedOn), desc(courtOpinions.rNumber));
    // What belongs to a list is read only if the list has a record.
    const hasOpinions = opinions.length > 0;
    const revisions = hasOpinions
      ? await snapshot
          .select({
            rNumber: courtOpinionRevisions.rNumber,
            revisedOn: courtOpinionRevisions.revisedOn,
          })
          .from(courtOpinionRevisions)
          .where(eq(courtOpinionRevisions.term, term))
          .orderBy(asc(courtOpinionRevisions.revisedOn))
      : [];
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
    const ofArguments =
      argued.length > 0
        ? await snapshot
            .select({
              docketNumber: courtOpinions.docketNumber,
              term: courtOpinions.term,
              rNumber: courtOpinions.rNumber,
              decidedOn: courtOpinions.decidedOn,
            })
            .from(courtOpinions)
            .where(gte(courtOpinions.term, term))
            .orderBy(asc(courtOpinions.term), asc(courtOpinions.rNumber))
        : [];

    const ofOpinions = hasOpinions
      ? await snapshot
          .select({
            docketNumber: courtArguments.docketNumber,
            arguedOn: courtArguments.arguedOn,
            transcriptUrl: courtArguments.transcriptUrl,
          })
          .from(courtArguments)
          .where(lte(courtArguments.term, term))
          .orderBy(asc(courtArguments.arguedOn))
      : [];

    const explained = hasOpinions
      ? await opinionExplainers(snapshot, term)
      : new Map<number, Explainer>();

    const counts = termCounts(run?.summary ?? null, term);
    const next = termCounts(run?.summary ?? null, term + 1);
    return {
      opinions: opinions.map((opinion) => ({
        ...opinion,
        // The ingest writes only these values.
        judgment: opinion.judgment as OpinionRow["judgment"],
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
        explainer: explained.get(opinion.rNumber) ?? null,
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
