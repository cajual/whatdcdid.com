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

/**
 * A chamber whose half of the last successful run of `votes` stopped before it had every vote.
 * `since` is when a run last finished that half without a stop, or null if no stored run is
 * known to have.
 */
export interface VotesBehind {
  chamber: Chamber;
  since: Date | null;
}

export interface VotesFreshness {
  updated: Date | null;
  /** Who published the data, for the footer. */
  sources: string[];
  /** Of the chambers whose votes the page shows or would show. Empty when none is behind. */
  behind: VotesBehind[];
}

const succeededVotes = and(
  eq(ingestRuns.source, "votes"),
  eq(ingestRuns.status, "succeeded"),
);

/** Why this half of the last successful run stopped, or null if it did not. */
function stopReason(db: Db, field: "stoppedBy" | "senateStoppedBy") {
  const reason = db
    .select({
      reason: sql`${ingestRuns.summary} ->> ${field}::text`.as("reason"),
    })
    .from(ingestRuns)
    .where(succeededVotes)
    .orderBy(desc(ingestRuns.finishedAt))
    .limit(1);
  return sql<string | null>`${reason}`;
}

/** When this half last finished without a stop. */
function completeAt(db: Db, field: "stoppedBy" | "senateStoppedBy") {
  const finishedAt = db
    .select({ finishedAt: ingestRuns.finishedAt })
    .from(ingestRuns)
    // A run from before the Senate's votes were loaded has no field for them, and says nothing.
    .where(
      and(
        succeededVotes,
        sql`${ingestRuns.summary} -> ${field}::text = 'null'::jsonb`,
      ),
    )
    .orderBy(desc(ingestRuns.finishedAt))
    .limit(1);
  return sql<Date | null>`${finishedAt}`.mapWith(ingestRuns.finishedAt);
}

/**
 * How fresh a page is that can show votes of these chambers, with `bills` also something of a
 * bill, and with `members` of a member's record. `found` are the chambers of the votes on it, if
 * the page has a part on votes only when there are some. They decide which source it names, but
 * not which chamber may be behind, because votes may be missing just then.
 *
 * A run succeeds even if one of its halves stopped and left votes for a later run, so its time
 * alone would claim too much. It is one query, because a page about a bill or a member has a
 * limit on how many it makes.
 */
export async function votesFreshness(
  db: Db,
  {
    chambers,
    found = chambers,
    bills,
    members = false,
  }: {
    chambers: readonly Chamber[];
    found?: readonly Chamber[];
    bills: boolean;
    members?: boolean;
  },
): Promise<VotesFreshness> {
  const sources = [
    ...(bills || members || found.includes("house") ? ["Congress.gov"] : []),
    ...(found.includes("senate") ? ["Senate.gov"] : []),
  ];
  const otherIds = [
    ...(bills ? ["bills"] : []),
    ...(members ? ["members"] : []),
  ];
  const latest = await db
    .select({
      source: ingestRuns.source,
      finishedAt: max(ingestRuns.finishedAt),
      houseStop: stopReason(db, "stoppedBy"),
      houseSince: completeAt(db, "stoppedBy"),
      senateStop: stopReason(db, "senateStoppedBy"),
      senateSince: completeAt(db, "senateStoppedBy"),
    })
    .from(ingestRuns)
    .where(
      and(
        inArray(ingestRuns.source, ["votes", ...otherIds]),
        eq(ingestRuns.status, "succeeded"),
      ),
    )
    .groupBy(ingestRuns.source);

  const behind: VotesBehind[] = [];
  const run = latest.find(({ source }) => source === "votes");
  if (run?.houseStop && chambers.includes("house")) {
    behind.push({ chamber: "house", since: run.houseSince });
  }
  if (run?.senateStop && chambers.includes("senate")) {
    behind.push({ chamber: "senate", since: run.senateSince });
  }
  // Without votes on the page or any that may be missing, their age says nothing about it.
  const showsVotes = found.length > 0 || behind.length > 0;
  let updated = oldestOf(latest, [
    ...(showsVotes ? ["votes"] : []),
    ...otherIds,
  ]);
  for (const { since } of behind) {
    if (since && updated && since < updated) updated = since;
  }
  return { updated, sources, behind };
}
