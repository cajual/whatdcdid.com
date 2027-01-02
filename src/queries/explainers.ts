import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { courtOpinions, explainers } from "../db/schema";
import {
  isCurrent,
  readRecord,
  recordColumns,
  underItsNumber,
} from "../explainers/record";
import { type ExplainerBody, explainerSchema } from "../lib/explainers";

export interface Explainer {
  body: ExplainerBody;
  /** The ID of the model that wrote it, such as `claude-opus-5-6`. */
  model: string;
  generatedAt: Date;
}

/**
 * The explanations of a term's opinions, by the Court's number. One is left out if it was written
 * under other instructions or from another state of the opinion, because it can then be about a
 * text that the Court has replaced, or about another case that had the number. The row stays
 * until the loader writes it again. One whose stored text does not have the shape that the page
 * lays out is left out too.
 */
export async function opinionExplainers(
  db: Db,
  term: number,
): Promise<Map<number, Explainer>> {
  const rows = await db
    .select({
      ...recordColumns,
      body: explainers.body,
      model: explainers.model,
      promptVersion: explainers.promptVersion,
      sourceHash: explainers.sourceHash,
      generatedAt: explainers.generatedAt,
    })
    .from(courtOpinions)
    .innerJoin(explainers, underItsNumber)
    .where(eq(courtOpinions.term, term));
  return new Map(
    rows.flatMap((row) => {
      if (!isCurrent(row, readRecord(row).recordHash)) return [];
      const { rNumber, model, generatedAt } = row;
      const parsed = explainerSchema.safeParse(row.body);
      return parsed.success
        ? [[rNumber, { body: parsed.data, model, generatedAt }] as const]
        : [];
    }),
  );
}
