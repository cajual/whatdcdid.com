import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { courtOpinionRevisions, courtOpinions, explainers } from "../db/schema";
import {
  EXPLAINER_PROMPT_VERSION,
  type ExplainerKind,
} from "../lib/explainers";
import type { OpinionFacts } from "./prompt";

// Whether a stored explanation is of the opinion as the database has it now. The loader asks it
// to find what to write, and the page to find what it may show, so both have one answer.

const kind: ExplainerKind = "court-opinion";

/** What the database has on an opinion that an explanation depends on. */
export const recordColumns = {
  term: courtOpinions.term,
  rNumber: courtOpinions.rNumber,
  pdfUrl: courtOpinions.pdfUrl,
  caseName: courtOpinions.caseName,
  docketNumber: courtOpinions.docketNumber,
  decidedOn: courtOpinions.decidedOn,
  courtSummary: courtOpinions.courtSummary,
  // The Court can revise a file without giving it another address. Two revisions on one day
  // are one row with the newer link, so the day alone would miss the second.
  // In a query without a join, Drizzle drops the table's name from the columns that stand directly
  // in this text, and the opinion's would then mean the revision's own. Inside another `sql` they
  // keep it.
  revisions: sql<[day: string, link: string][] | null>`(
    select json_agg(
      json_build_array(${courtOpinionRevisions.revisedOn}, ${courtOpinionRevisions.diffUrl})
      order by ${courtOpinionRevisions.revisedOn}
    )
    from ${courtOpinionRevisions}
    where ${courtOpinionRevisions.term} = ${sql`${courtOpinions.term}`}
      and ${courtOpinionRevisions.rNumber} = ${sql`${courtOpinions.rNumber}`}
  )`,
};

/** Joins the explanation stored under an opinion's number, whatever it was written from. */
export const underItsNumber = and(
  eq(explainers.subjectKind, kind),
  eq(
    explainers.subjectKey,
    sql`${courtOpinions.term} || '-' || ${courtOpinions.rNumber}`,
  ),
);

export function sha256(...parts: (string | Buffer)[]): string {
  const hash = createHash("sha256");
  for (const part of parts) hash.update(part);
  return hash.digest("hex");
}

/** The facts that the model is given, and the hash of everything in `recordColumns`. */
export function readRecord(
  row: OpinionFacts & {
    pdfUrl: string;
    revisions: [day: string, link: string][] | null;
  },
): { facts: OpinionFacts; recordHash: string } {
  const facts: OpinionFacts = {
    caseName: row.caseName,
    docketNumber: row.docketNumber,
    decidedOn: row.decidedOn,
    courtSummary: row.courtSummary,
  };
  return {
    facts,
    recordHash: sha256(JSON.stringify([facts, row.pdfUrl, row.revisions])),
  };
}

/** Whether it was written under these instructions and from the record with this hash. */
export const isCurrent = (
  stored: { promptVersion: number; sourceHash: string },
  recordHash: string,
): boolean =>
  stored.promptVersion === EXPLAINER_PROMPT_VERSION &&
  stored.sourceHash.split(".")[1] === recordHash;
