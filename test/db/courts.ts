import type { Db } from "../../src/db/client";
import {
  courtArguments,
  courtOpinionRevisions,
  courtOpinions,
} from "../../src/db/schema";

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
