import { and, eq } from "drizzle-orm";
import type { Db } from "../../src/db/client";
import {
  courtArguments,
  courtJudgments,
  courtJusticePositions,
  courtOpinionRevisions,
  courtOpinions,
  explainers,
} from "../../src/db/schema";
import { readRecord, recordColumns } from "../../src/explainers/record";
import { EXPLAINER_PROMPT_VERSION, opinionKey } from "../../src/lib/explainers";
import { JUDGMENT_RULES_VERSION } from "../../src/supreme-court/judgment";
import { explanation } from "../explainers";

// Hand-built rows of the Supreme Court's lists. A test gives only the fields it is about.

const at = new Date("2026-12-01T00:00:00Z");
const site = "https://www.supremecourt.gov";

export async function addOpinion(
  db: Db,
  term: number,
  rNumber: number,
  {
    revisedOn = [],
    ...fields
  }: Partial<typeof courtOpinions.$inferInsert> & { revisedOn?: string[] } = {},
): Promise<void> {
  await db.insert(courtOpinions).values({
    term,
    rNumber,
    decidedOn: `${term}-12-01`,
    docketNumber: `${term}-${rNumber}`,
    caseName: `Case ${rNumber} v. Other`,
    authorCode: "NG",
    pdfUrl: `${site}/opinions/${term}/${rNumber}.pdf`,
    firstSeenAt: at,
    updatedAt: at,
    ...fields,
  });
  for (const day of revisedOn) {
    await db.insert(courtOpinionRevisions).values({
      term,
      rNumber,
      revisedOn: day,
      diffUrl: `${site}/opinions/${term}/${rNumber}-${day}.pdf`,
      firstSeenAt: at,
    });
  }
}

export async function addArgument(
  db: Db,
  term: number,
  docketNumber: string,
  arguedOn: string,
): Promise<void> {
  await db.insert(courtArguments).values({
    term,
    docketNumber,
    arguedOn,
    caseName: `Case ${docketNumber} v. Other`,
    transcriptUrl: `${site}/oral_arguments/argument_transcripts/${docketNumber}.pdf`,
    firstSeenAt: at,
    updatedAt: at,
  });
}

/** The judgment on an opinion that is stored, with the justices at each position. */
export async function addJudgment(
  db: Db,
  term: number,
  rNumber: number,
  {
    positions = {},
    ...fields
  }: Partial<typeof courtJudgments.$inferInsert> & {
    positions?: Record<string, string>;
  } = {},
): Promise<void> {
  await db.insert(courtJudgments).values({
    term,
    rNumber,
    entryOn: `${term}-12-01`,
    entryText: "Judgment REVERSED.",
    docketUrl: `${site}/docket/docketfiles/html/public/${term}-${rNumber}.html`,
    result: "reversed",
    isRemanded: false,
    prevailingParty: "petitioner",
    rulesVersion: JUDGMENT_RULES_VERSION,
    fetchedAt: at,
    ...fields,
  });
  for (const [justiceCode, position] of Object.entries(positions)) {
    await db
      .insert(courtJusticePositions)
      .values({ term, rNumber, justiceCode, position, isAuthor: false });
  }
}

/** Stores an explanation of an opinion as the database has it now. */
export async function addExplainer(
  db: Db,
  term: number,
  rNumber: number,
  fields: Partial<typeof explainers.$inferInsert> = {},
): Promise<void> {
  const [row] = await db
    .select(recordColumns)
    .from(courtOpinions)
    .where(
      and(eq(courtOpinions.term, term), eq(courtOpinions.rNumber, rNumber)),
    );
  if (!row) throw new Error(`no opinion ${term}-${rNumber}`);
  await db.insert(explainers).values({
    subjectKind: "court-opinion",
    subjectKey: opinionKey(row),
    body: explanation,
    model: "claude-opus-5-6",
    promptVersion: EXPLAINER_PROMPT_VERSION,
    // The first part is of the PDF, which the database does not have.
    sourceHash: `pdf.${readRecord(row).recordHash}`,
    generatedAt: at,
    ...fields,
  });
}
