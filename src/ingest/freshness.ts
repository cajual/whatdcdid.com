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

  return oldestOf(latest, sourceIds);
}

function oldestOf(
  latest: { source: string; finishedAt: Date | null }[],
  sourceIds: string[],
): Date | null {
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
 * How fresh a page is that shows votes of these chambers, with `bills` also something of a
 * bill, and with `members` of a member's record. A run succeeds even if its Senate half
 * stopped, so its time alone would claim too much. It is one query, because a page about a bill
 * or a member has a limit on how many it makes.
 */
export async function votesFreshness(
  db: Db,
  {
    chambers,
    bills,
    members = false,
  }: { chambers: readonly Chamber[]; bills: boolean; members?: boolean },
): Promise<VotesFreshness> {
  const hasSenate = chambers.includes("senate");
  const sources = [
    ...(bills || members || chambers.includes("house") ? ["Congress.gov"] : []),
    ...(hasSenate ? ["Senate.gov"] : []),
  ];
  const sourceIds = [
    "votes",
    ...(bills ? ["bills"] : []),
    ...(members ? ["members"] : []),
  ];
  const succeeded = and(
    eq(ingestRuns.source, "votes"),
    eq(ingestRuns.status, "succeeded"),
  );
  const stoppedBy = db
    .select({
      stoppedBy: sql`${ingestRuns.summary} ->> 'senateStoppedBy'`.as(
        "stopped_by",
      ),
    })
    .from(ingestRuns)
    .where(succeeded)
    .orderBy(desc(ingestRuns.finishedAt))
    .limit(1);
  const completeAt = db
    .select({ finishedAt: ingestRuns.finishedAt })
    .from(ingestRuns)
    // A run from before the Senate's votes were loaded has no such field, and says nothing.
    .where(
      and(
        succeeded,
        sql`${ingestRuns.summary} @> '{"senateStoppedBy": null}'::jsonb`,
      ),
    )
    .orderBy(desc(ingestRuns.finishedAt))
    .limit(1);
  const latest = await db
    .select({
      source: ingestRuns.source,
      finishedAt: max(ingestRuns.finishedAt),
      stoppedBy: sql<string | null>`${stoppedBy}`,
      completeAt: sql<Date | null>`${completeAt}`.mapWith(
        ingestRuns.finishedAt,
      ),
    })
    .from(ingestRuns)
    .where(
      and(
        inArray(ingestRuns.source, sourceIds),
        eq(ingestRuns.status, "succeeded"),
      ),
    )
    .groupBy(ingestRuns.source);

  const updated = oldestOf(latest, sourceIds);
  const run = latest.find(({ source }) => source === "votes");
  // At its cap a run has done all it is meant to do. Every other reason is a fault or a limit.
  if (!hasSenate || !run?.stoppedBy || run.stoppedBy === "cap") {
    return { updated, sources, senateBehind: null };
  }
  const since = run.completeAt;
  return {
    updated: since && updated && since < updated ? since : updated,
    sources,
    senateBehind: { since },
  };
}

/** How fresh the page of a bill or a member is, which may show votes of these chambers. */
export async function recordFreshness(
  db: Db,
  chambers: readonly Chamber[],
): Promise<VotesFreshness> {
  if (chambers.length > 0) {
    return votesFreshness(db, { chambers, bills: true, members: true });
  }
  return {
    updated: await lastUpdated(db, ["members", "bills"]),
    sources: ["Congress.gov"],
    senateBehind: null,
  };
}
