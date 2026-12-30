import { and, eq, inArray, max } from "drizzle-orm";
import type { Db } from "../db/client";
import { ingestRuns } from "../db/schema";

/**
 * The oldest of each source's latest successful finish, so a page never looks fresher than
 * its stalest source. Null if any of the sources has never succeeded.
 */
export async function lastUpdated(
  db: Db,
  sourceIds: string[],
): Promise<Date | null> {
  const latest = await db
    .select({
      source: ingestRuns.source,
      finishedAt: max(ingestRuns.finishedAt),
    })
    .from(ingestRuns)
    .where(
      and(
        inArray(ingestRuns.source, sourceIds),
        eq(ingestRuns.status, "succeeded"),
      ),
    )
    .groupBy(ingestRuns.source);

  const finishedAt = new Map(latest.map((row) => [row.source, row.finishedAt]));
  let oldest: Date | null = null;
  for (const id of sourceIds) {
    const time = finishedAt.get(id);
    if (!time) return null;
    if (oldest === null || time < oldest) oldest = time;
  }
  return oldest;
}
