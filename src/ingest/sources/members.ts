import { eq, inArray, sql } from "drizzle-orm";
import { PostgresError } from "postgres";
import { CongressApiError, type CongressClient } from "../../congress/client";
import { congressStarted, coveredCongresses } from "../../congress/congresses";
import {
  type MemberDetail,
  type MemberListItem,
  memberDetail,
  memberListPage,
} from "../../congress/schemas";
import {
  memberParties,
  members as membersTable,
  memberTerms,
} from "../../db/schema";
import type { Source, SourceContext, Tx } from "../types";

// This many temporary failures with no success between them means that the API is down.
const maxFailuresInARow = 5;
const maxFailedIds = 10;
// From this many new failures on, a run with more of them than stored details fails. The
// fault then lies in the API or our schema, and a succeeded run would hide it. A member that
// failed before is not counted, or ten broken records would fail every run.
const minNewFailuresToFailRun = 10;

const isCovered = (congress: number) =>
  coveredCongresses.some((covered) => covered === congress);

async function upsertListed(tx: Tx, listed: MemberListItem[]) {
  // Drizzle rejects an insert of no rows.
  if (listed.length === 0) return;
  await tx
    .insert(membersTable)
    .values(
      listed.map((member) => ({
        ...member,
        sourceUrl: `https://bioguide.congress.gov/search/bio/${member.bioguideId}`,
      })),
    )
    .onConflictDoUpdate({
      target: membersTable.bioguideId,
      set: {
        invertedOrderName: sql`excluded.inverted_order_name`,
        sourceUrl: sql`excluded.source_url`,
        listUpdateDate: sql`excluded.list_update_date`,
      },
    });
}

async function storeDetail(
  tx: Tx,
  bioguideId: string,
  listUpdateDate: string,
  detail: MemberDetail,
) {
  const { firstName, lastName, directOrderName, currentMember } = detail;
  // `position` is the term's place in the whole record, so it is set before filtering.
  const terms = detail.terms
    .map((term, position) => ({ ...term, bioguideId, position }))
    .filter(({ congress }) => isCovered(congress));
  const parties = detail.parties.map((party, position) => ({
    ...party,
    bioguideId,
    position,
  }));

  await tx.delete(memberTerms).where(eq(memberTerms.bioguideId, bioguideId));
  if (terms.length > 0) await tx.insert(memberTerms).values(terms);
  await tx
    .delete(memberParties)
    .where(eq(memberParties.bioguideId, bioguideId));
  if (parties.length > 0) await tx.insert(memberParties).values(parties);
  await tx
    .update(membersTable)
    .set({
      firstName,
      lastName,
      directOrderName,
      currentMember,
      // The list's date, not the detail's: the next run compares it with the list's.
      detailSyncedUpdateDate: listUpdateDate,
      detailFailedAt: null,
    })
    .where(eq(membersTable.bioguideId, bioguideId));
}

/** The members of every covered Congress that has started, each once. */
async function fetchLists(
  client: CongressClient,
  now: Date,
): Promise<MemberListItem[]> {
  // Keyed by ID, because one insert cannot write the same row twice and a member can be
  // in both Congresses. The later answer wins.
  const listed = new Map<string, MemberListItem>();
  for (const congress of coveredCongresses) {
    if (!congressStarted(congress, now)) continue;
    const items = await client.getAll(
      `/member/congress/${congress}`,
      memberListPage,
    );
    for (const item of items) listed.set(item.bioguideId, item);
  }
  return [...listed.values()];
}

type OutdatedMember = MemberListItem & {
  /** When the detail last failed, or null if it has not failed since it was last stored. */
  failedAt: Date | null;
};

/**
 * The listed members whose stored detail is missing or out of date, in the order to fetch
 * them: the newest change first, then the members that failed before, oldest failure first.
 * So a member that always fails can hold up only others like it.
 */
async function findOutdated(
  db: SourceContext["db"],
  listed: MemberListItem[],
): Promise<OutdatedMember[]> {
  const stored = await db
    .select({
      bioguideId: membersTable.bioguideId,
      syncedDate: membersTable.detailSyncedUpdateDate,
      failedAt: membersTable.detailFailedAt,
    })
    .from(membersTable)
    .where(
      inArray(
        membersTable.bioguideId,
        listed.map(({ bioguideId }) => bioguideId),
      ),
    );
  const storedById = new Map(stored.map((row) => [row.bioguideId, row]));
  return listed
    .filter(
      ({ bioguideId, listUpdateDate }) =>
        storedById.get(bioguideId)?.syncedDate !== listUpdateDate,
    )
    .map((member) => ({
      ...member,
      failedAt: storedById.get(member.bioguideId)?.failedAt ?? null,
    }))
    .sort(
      (a, b) =>
        // Null counts as 0, which puts the members that have not failed first.
        Number(a.failedAt) - Number(b.failedAt) ||
        compareText(b.listUpdateDate, a.listUpdateDate),
    );
}

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** Why a detail failed, in a word or a status that is safe to store in the summary. */
function failureReason({ status, isTransient }: CongressApiError): string {
  const isSuccess = status !== null && status >= 200 && status < 300;
  // A success that is an error here had a body that did not match, or that never arrived.
  if (isSuccess && !isTransient) return "invalid";
  return status === null || isSuccess ? "no response" : String(status);
}

/**
 * The SQLSTATE of an error caused by the values being written: class 22 (a value its column
 * cannot hold) or 23 (a broken constraint). Null for any other error, such as a missing
 * column or a lost connection, which is not one record's fault.
 */
function badValueCode(error: unknown): string | null {
  // Drizzle wraps the driver's error and keeps it as the cause.
  const cause = error instanceof Error ? (error.cause ?? error) : error;
  if (!(cause instanceof PostgresError)) return null;
  return /^2[23]/.test(cause.code) ? cause.code : null;
}

type FetchedDetail = { member: OutdatedMember; detail: MemberDetail };

/** `reason` is stored in the summary, so it never holds an error's text. */
type Failure = { member: OutdatedMember; reason: string };

/** Fetches details until none are left or a limit stops it, and skips one that fails. */
async function fetchDetails(
  { congress: client, clock, deadline }: SourceContext,
  outdated: OutdatedMember[],
) {
  const fetched: FetchedDetail[] = [];
  const failures: Failure[] = [];
  let failuresInARow = 0;
  // Why details were left for the next run, or null if every one was asked for.
  let stoppedBy: "budget" | "deadline" | "failures" | null = null;

  for (const member of outdated) {
    if (client.remaining === 0) {
      stoppedBy = "budget";
      break;
    }
    if (clock() >= deadline) {
      stoppedBy = "deadline";
      break;
    }
    const { bioguideId } = member;
    try {
      const detail = await client.get(`/member/${bioguideId}`, memberDetail);
      if (detail.bioguideId !== bioguideId) {
        failures.push({ member, reason: "mismatch" });
        continue;
      }
      fetched.push({ member, detail });
      failuresInARow = 0;
    } catch (error) {
      if (!(error instanceof CongressApiError)) throw error;
      failures.push({ member, reason: failureReason(error) });
      // A record that is missing or invalid says nothing about the API, so it neither
      // counts nor starts the count again. Otherwise a few of them could stop every run.
      if (error.isTransient) failuresInARow += 1;
      if (failuresInARow === maxFailuresInARow) {
        stoppedBy = "failures";
        break;
      }
    }
  }
  return { fetched, failures, stoppedBy };
}

async function markFailed(tx: Tx, failures: Failure[], now: Date) {
  await tx
    .update(membersTable)
    .set({ detailFailedAt: now })
    .where(
      inArray(
        membersTable.bioguideId,
        failures.map(({ member }) => member.bioguideId),
      ),
    );
}

function describeFailure({ member, reason }: Failure): string {
  return `${member.bioguideId}: ${reason}`;
}

/** The members of the covered Congresses, with their terms and parties. */
export const members: Source = {
  id: "members",
  requestBudget: 500,
  async run(ctx) {
    const { db, tx, now, congress: client } = ctx;
    const budget = client.remaining;

    // Fetch everything before the first use of `tx`, so no table is locked while a request
    // is in flight.
    const listed = await fetchLists(client, now);
    const outdated = await findOutdated(db, listed);
    const { fetched, failures, stoppedBy } = await fetchDetails(ctx, outdated);

    await upsertListed(tx, listed);
    let storedCount = 0;
    for (const { member, detail } of fetched) {
      const { bioguideId, listUpdateDate } = member;
      try {
        // A nested transaction is a savepoint, so this undoes one member only.
        await tx.transaction((savepoint) =>
          storeDetail(savepoint, bioguideId, listUpdateDate, detail),
        );
        storedCount += 1;
      } catch (error) {
        const code = badValueCode(error);
        if (code === null) throw error;
        failures.push({ member, reason: `not stored (${code})` });
      }
    }
    await markFailed(tx, failures, now);

    const newFailures = failures.filter(
      ({ member }) => member.failedAt === null,
    );
    if (
      newFailures.length >= minNewFailuresToFailRun &&
      newFailures.length > storedCount
    ) {
      // This rolls back the marks too, so the next run counts the same failures as new.
      const examples = newFailures.slice(0, 3).map(describeFailure).join(", ");
      throw new Error(
        `members: ${newFailures.length} members failed for the first time and ${storedCount} details were stored (${examples}, ...)`,
      );
    }

    return {
      listed: listed.length,
      fetched: storedCount,
      failed: failures.length,
      newFailures: newFailures.length,
      failedIds: failures.slice(0, maxFailedIds).map(describeFailure),
      requests: budget - client.remaining,
      stoppedBy,
    };
  },
};
