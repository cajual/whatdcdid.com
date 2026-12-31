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
 * A chamber whose half of the last successful run of `votes` did not get every vote. If the half
 * stopped, any number may be missing, and `since` is when a run last got them all, or null if no
 * stored run is known to have. If it did not stop, it left out `pending` votes that it could not
 * load and `rejected` entries of the list that it could not read.
 */
export type VotesBehind = { chamber: Chamber } & (
  | { since: Date | null }
  | { pending: number; rejected: number }
);

export interface VotesFreshness {
  updated: Date | null;
  /** Who published the data, for the footer. */
  sources: string[];
  /** A half that stopped if the page could show its votes, another only if it shows some. */
  behind: VotesBehind[];
}

const succeededVotes = and(
  eq(ingestRuns.source, "votes"),
  eq(ingestRuns.status, "succeeded"),
);

/** What the summary of a run says about each half. A vote that failed is among the pending. */
const halfFields = {
  house: {
    stop: "stoppedBy",
    pending: "pending",
    rejected: "listRejected",
  },
  senate: {
    stop: "senateStoppedBy",
    pending: "senatePending",
    rejected: "senateListRejected",
  },
} as const;

/** The summary of the last successful run. */
function latestSummary(db: Db) {
  const latest = db
    .select({ summary: ingestRuns.summary })
    .from(ingestRuns)
    .where(succeededVotes)
    .orderBy(desc(ingestRuns.finishedAt))
    .limit(1);
  return sql<Record<string, unknown> | null>`${latest}`.mapWith(
    ingestRuns.summary,
  );
}

/** When a run last got every vote of this half. */
function completeAt(db: Db, chamber: Chamber) {
  const { stop, pending, rejected } = halfFields[chamber];
  const has = (field: string, value: "null" | "0") =>
    sql`${ingestRuns.summary} -> ${field}::text = ${value}::text::jsonb`;
  const finishedAt = db
    .select({ finishedAt: ingestRuns.finishedAt })
    .from(ingestRuns)
    // A run from before the Senate's votes were loaded has no fields for them, and says nothing.
    .where(
      and(
        succeededVotes,
        has(stop, "null"),
        has(pending, "0"),
        has(rejected, "0"),
      ),
    )
    .orderBy(desc(ingestRuns.finishedAt))
    .limit(1);
  return sql<Date | null>`${finishedAt}`.mapWith(ingestRuns.finishedAt);
}

/**
 * How fresh a page is that can show votes of these chambers, with `bills` also something of a
 * bill, and with `members` of a member's record. `found` are the chambers of the votes on it, if
 * the page has a part on votes only when there are some. They decide which source it names and
 * whose age counts, but not which half is said to have stopped, because the votes that are
 * missing may be the reason why there are none.
 *
 * A run succeeds even if one of its halves left votes for a later run, so its time alone would
 * claim too much. It is one query, because a page about a bill or a member has a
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
      summary: latestSummary(db),
      houseSince: completeAt(db, "house"),
      senateSince: completeAt(db, "senate"),
    })
    .from(ingestRuns)
    .where(
      and(
        inArray(ingestRuns.source, ["votes", ...otherIds]),
        eq(ingestRuns.status, "succeeded"),
      ),
    )
    .groupBy(ingestRuns.source);

  // Without votes on the page, their age says nothing about it.
  let updated = oldestOf(latest, [
    ...(found.length > 0 ? ["votes"] : []),
    ...otherIds,
  ]);
  const behind: VotesBehind[] = [];
  const run = latest.find(({ source }) => source === "votes");
  for (const chamber of chambers) {
    const fields = halfFields[chamber];
    const isShown = found.includes(chamber);
    const pending = Number(run?.summary?.[fields.pending] ?? 0);
    const rejected = Number(run?.summary?.[fields.rejected] ?? 0);
    if (run?.summary?.[fields.stop] != null) {
      const since = chamber === "house" ? run.houseSince : run.senateSince;
      behind.push({ chamber, since });
      if (isShown && since && updated && since < updated) updated = since;
    } else if (isShown && (pending > 0 || rejected > 0)) {
      // One vote can fail in every run, so this says nothing about how old the others are.
      behind.push({ chamber, pending, rejected });
    }
  }
  return { updated, sources, behind };
}
