import { and, desc, eq, inArray, max, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { type Chamber, ingestRuns } from "../db/schema";

/** When each source last finished a successful run. One that never did has no row. */
export async function latestSuccesses(
  db: Db,
  sourceIds: string[],
): Promise<{ source: string; finishedAt: Date | null }[]> {
  return db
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
}

/**
 * The oldest of each source's latest successful finish, so a page never looks fresher than
 * its stalest source. Null if any of the sources has never succeeded.
 */
export async function lastUpdated(
  db: Db,
  sourceIds: string[],
): Promise<Date | null> {
  return oldestOf(await latestSuccesses(db, sourceIds), sourceIds);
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
 * stopped, any number may be missing, and `since` is when a run last had no stop, or null if no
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

const succeeded = (source: string) =>
  and(eq(ingestRuns.source, source), eq(ingestRuns.status, "succeeded"));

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
export function latestSummary(db: Db, source: string) {
  const latest = db
    .select({ summary: ingestRuns.summary })
    .from(ingestRuns)
    .where(succeeded(source))
    .orderBy(desc(ingestRuns.finishedAt))
    .limit(1);
  return sql<Record<string, unknown> | null>`${latest}`.mapWith(
    ingestRuns.summary,
  );
}

/** When the last successful run finished. */
export function latestFinish(db: Db, source: string) {
  const latest = db
    .select({ finishedAt: max(ingestRuns.finishedAt) })
    .from(ingestRuns)
    .where(succeeded(source));
  return sql<Date | null>`${latest}`.mapWith(ingestRuns.finishedAt);
}

/**
 * When a run last had no stop in this half. It may have left a few votes out: one that fails in
 * every run would otherwise date a later stop back to before it.
 */
function lastWithoutStop(db: Db, chamber: Chamber) {
  const finishedAt = db
    .select({ finishedAt: ingestRuns.finishedAt })
    .from(ingestRuns)
    // A run from before the Senate's votes were loaded has no field for them, and says nothing.
    .where(
      and(
        succeeded("votes"),
        sql`${ingestRuns.summary} -> ${halfFields[chamber].stop}::text = 'null'::jsonb`,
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
      summary: latestSummary(db, "votes"),
      houseSince: lastWithoutStop(db, "house"),
      senateSince: lastWithoutStop(db, "senate"),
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

/**
 * What leaves the numbers of documents in doubt. All but `otherPresident`, which the query on the
 * documents counts, are what the last successful run of `presidential-documents` could not settle:
 * docs/wiki/integration-federal-register.md says what each field counts.
 */
export interface DocumentGaps {
  rejected: number;
  /** The kinds, signing dates, and presidents that could not be read. Other fields change no number. */
  malformed: number;
  unlisted: number;
  unknownSubtypes: number;
  withoutPresident: number;
  /** Documents of the term that name another president where that looks like a mistake. */
  otherPresident: number;
}

/**
 * When the president's documents were last updated, or null if they never were, and their gaps.
 * `othersUpdated` is the same for the other sources, in the one query. It is null too if only some
 * of them were ever updated, which `hasOthers` tells apart.
 */
export async function documentsFreshness(
  db: Db,
  otherIds: string[] = [],
): Promise<{
  updated: Date | null;
  othersUpdated: Date | null;
  hasOthers: boolean;
  gaps: Omit<DocumentGaps, "otherPresident">;
}> {
  const id = "presidential-documents";
  const latest = await db
    .select({
      source: ingestRuns.source,
      finishedAt: max(ingestRuns.finishedAt),
      summary: latestSummary(db, id),
    })
    .from(ingestRuns)
    .where(
      and(
        inArray(ingestRuns.source, [id, ...otherIds]),
        eq(ingestRuns.status, "succeeded"),
      ),
    )
    .groupBy(ingestRuns.source);
  const summary = latest.find(({ source }) => source === id)?.summary;
  const gap = (field: string) => Number(summary?.[field] ?? 0);
  return {
    updated: oldestOf(latest, [id]),
    othersUpdated: oldestOf(latest, otherIds),
    hasOthers: latest.some(({ source }) => source !== id),
    gaps: {
      rejected: gap("rejected"),
      malformed:
        gap("malformedSubtypes") +
        gap("malformedSigningDates") +
        gap("malformedPresidents"),
      unlisted: gap("unlisted"),
      unknownSubtypes: gap("unknownSubtypes"),
      withoutPresident: gap("withoutPresident"),
    },
  };
}

/** The age and the sources of a page that also shows the data of this publisher, once loaded. */
export function withSource(
  page: { updated: Date | null; sources: string[] },
  publisher: string,
  source: { updated: Date | null; hasOthers: boolean },
): { updated: Date | null; sources: string[] } {
  if (!source.updated) return page;
  // Nothing else was ever loaded, so this is all the data on the page.
  if (!source.hasOthers) {
    return { updated: source.updated, sources: [publisher] };
  }
  return {
    // Without one of the other sources the page has no time, because some of its data is missing.
    updated:
      page.updated && source.updated < page.updated
        ? source.updated
        : page.updated,
    sources: [...page.sources, publisher],
  };
}

/** The same with the president's documents. */
export const withDocuments = (
  page: { updated: Date | null; sources: string[] },
  documents: { updated: Date | null; hasOthers: boolean },
) => withSource(page, "Federal Register", documents);
