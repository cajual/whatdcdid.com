import { eq, inArray, sql } from "drizzle-orm";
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

// This many in a row means that the API or our schema is broken, not one record.
const maxFailuresInARow = 5;
const maxFailedIds = 10;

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

/**
 * The listed members whose stored detail is missing or out of date. The newest change comes
 * first, so members whose detail keeps failing cannot hold up a later change.
 */
async function findOutdated(
  db: SourceContext["db"],
  listed: MemberListItem[],
): Promise<MemberListItem[]> {
  const stored = await db
    .select({
      bioguideId: membersTable.bioguideId,
      syncedDate: membersTable.detailSyncedUpdateDate,
    })
    .from(membersTable)
    .where(
      inArray(
        membersTable.bioguideId,
        listed.map(({ bioguideId }) => bioguideId),
      ),
    );
  const syncedDates = new Map(
    stored.map(({ bioguideId, syncedDate }) => [bioguideId, syncedDate]),
  );
  // Sorting keeps the list's order for members with the same date.
  return listed
    .filter(
      ({ bioguideId, listUpdateDate }) =>
        syncedDates.get(bioguideId) !== listUpdateDate,
    )
    .sort((a, b) => compareText(b.listUpdateDate, a.listUpdateDate));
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

type FetchedDetail = { member: MemberListItem; detail: MemberDetail };

/** Fetches details until none are left or a limit stops it, and skips one that fails. */
async function fetchDetails(
  { congress: client, clock, deadline }: SourceContext,
  outdated: MemberListItem[],
) {
  const fetched: FetchedDetail[] = [];
  const failures: string[] = [];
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
      fetched.push({ member, detail });
      failuresInARow = 0;
    } catch (error) {
      if (!(error instanceof CongressApiError)) throw error;
      failures.push(`${bioguideId}: ${failureReason(error)}`);
      failuresInARow += 1;
      if (failuresInARow === maxFailuresInARow) {
        stoppedBy = "failures";
        break;
      }
    }
  }
  return { fetched, failures, stoppedBy };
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
    for (const { member, detail } of fetched) {
      await storeDetail(tx, member.bioguideId, member.listUpdateDate, detail);
    }

    return {
      listed: listed.length,
      fetched: fetched.length,
      failed: failures.length,
      failedIds: failures.slice(0, maxFailedIds),
      requests: budget - client.remaining,
      stoppedBy,
    };
  },
};
