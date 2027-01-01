import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client";
import { explainers } from "../db/schema";
import {
  type ExplainerBody,
  type ExplainerKind,
  explainerSchema,
} from "../lib/explainers";

export interface Explainer {
  body: ExplainerBody;
  /** The ID of the model that wrote it, such as `claude-opus-5-6`. */
  model: string;
  generatedAt: Date;
}

/**
 * The explanations of these records, by key. A record without one is not in the map. Nor is one
 * whose stored text no longer has the shape that the page lays out: the loader writes it again
 * once the version of the instructions is raised.
 */
export async function explainersFor(
  db: Db,
  kind: ExplainerKind,
  keys: string[],
): Promise<Map<string, Explainer>> {
  if (keys.length === 0) return new Map();
  const rows = await db
    .select({
      key: explainers.subjectKey,
      body: explainers.body,
      model: explainers.model,
      generatedAt: explainers.generatedAt,
    })
    .from(explainers)
    .where(
      and(
        eq(explainers.subjectKind, kind),
        inArray(explainers.subjectKey, keys),
      ),
    );
  return new Map(
    rows.flatMap(({ key, body, model, generatedAt }) => {
      const parsed = explainerSchema.safeParse(body);
      return parsed.success
        ? [[key, { body: parsed.data, model, generatedAt }] as const]
        : [];
    }),
  );
}
