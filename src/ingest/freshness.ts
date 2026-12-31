import { and, desc, eq, inArray, max, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { type Chamber, ingestRuns } from "../db/schema";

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

export interface VotesFreshness {
  updated: Date | null;
  /** Who published the data, for the footer. */
  sources: string[];
  /**
   * Set when the last successful run stopped before it had every Senate vote. `since` is when
   * a run last finished without a stop, or null if no stored run is known to have.
   */
  senateBehind: { since: Date | null } | null;
}

/**
 * How fresh a page is that shows votes of these chambers, and with `bills` also their titles.
 * A run succeeds even if its Senate half stopped, so its time alone would claim too much.
 */
export async function votesFreshness(
  db: Db,
  { chambers, bills }: { chambers: readonly Chamber[]; bills: boolean },
): Promise<VotesFreshness> {
  const hasSenate = chambers.includes("senate");
  const sources = [
    ...(bills || chambers.includes("house") ? ["Congress.gov"] : []),
    ...(hasSenate ? ["Senate.gov"] : []),
  ];
  const updated = await lastUpdated(db, bills ? ["votes", "bills"] : ["votes"]);
  const fresh = { updated, sources, senateBehind: null };
  if (!hasSenate) return fresh;

  const succeeded = and(
    eq(ingestRuns.source, "votes"),
    eq(ingestRuns.status, "succeeded"),
  );
  const [latest] = await db
    .select({
      stoppedBy: sql<
        string | null
      >`${ingestRuns.summary} ->> 'senateStoppedBy'`,
    })
    .from(ingestRuns)
    .where(succeeded)
    .orderBy(desc(ingestRuns.finishedAt))
    .limit(1);
  // At its cap a run has done all it is meant to do. Every other reason is a fault or a limit.
  if (!latest?.stoppedBy || latest.stoppedBy === "cap") return fresh;

  const [complete] = await db
    .select({ since: max(ingestRuns.finishedAt) })
    .from(ingestRuns)
    // A run from before the Senate's votes were loaded has no such field, and says nothing.
    .where(
      and(
        succeeded,
        sql`${ingestRuns.summary} @> '{"senateStoppedBy": null}'::jsonb`,
      ),
    );
  const since = complete?.since ?? null;
  return {
    updated: since && updated && since < updated ? since : updated,
    sources,
    senateBehind: { since },
  };
}
