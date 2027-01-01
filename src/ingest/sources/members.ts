import { eq, inArray, sql } from "drizzle-orm";
import type { CongressClient } from "../../congress/client";
import { congressStarted, coveredCongresses } from "../../congress/congresses";
import { memberDetailState } from "../../congress/member-detail";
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
import {
  compareFailedAt,
  compareText,
  type DetailRecord,
  endShort,
  fetchDetails,
  type ShortList,
  storeDetails,
  summarizeFailures,
} from "../details";
import type { Source, SourceContext, Tx } from "../types";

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

/**
 * The members of every covered Congress that has started, each once. A short list adds none,
 * so that no run takes it for the whole.
 */
async function fetchLists(
  client: CongressClient,
  now: Date,
): Promise<{ listed: MemberListItem[]; shortLists: ShortList[] }> {
  // Keyed by ID, because one insert cannot write the same row twice and a member can be
  // in both Congresses. The later answer wins.
  const listed = new Map<string, MemberListItem>();
  const shortLists: ShortList[] = [];
  for (const congress of coveredCongresses) {
    if (!congressStarted(congress, now)) continue;
    const path = `/member/congress/${congress}`;
    const { items, count } = await client.getList(path, memberListPage);
    const distinct = new Set(items.map(({ bioguideId }) => bioguideId)).size;
    if (distinct < count) {
      shortLists.push({ path, distinct, count });
      continue;
    }
    for (const item of items) listed.set(item.bioguideId, item);
  }
  return { listed: [...listed.values()], shortLists };
}

type OutdatedMember = Pick<MemberListItem, "bioguideId" | "listUpdateDate"> &
  DetailRecord;

/**
 * The listed members whose stored detail is missing or out of date, in the order to fetch
 * them: the newest change first, then the members that failed before, oldest failure first.
 * So a member that always fails can hold up only others like it. With `isListShort`, stored
 * members that are not listed are among them, because a short list may have had them.
 */
async function findOutdated(
  db: SourceContext["db"],
  listed: MemberListItem[],
  isListShort: boolean,
): Promise<OutdatedMember[]> {
  const stored = await db
    .select({
      bioguideId: membersTable.bioguideId,
      listUpdateDate: membersTable.listUpdateDate,
      syncedDate: membersTable.detailSyncedUpdateDate,
      failedAt: membersTable.detailFailedAt,
    })
    .from(membersTable);
  const storedById = new Map(stored.map((row) => [row.bioguideId, row]));
  const listedIds = new Set(listed.map(({ bioguideId }) => bioguideId));
  const unlisted = isListShort
    ? stored.filter(({ bioguideId }) => !listedIds.has(bioguideId))
    : [];
  return [...listed, ...unlisted]
    .filter(
      ({ bioguideId, listUpdateDate }) =>
        memberDetailState({
          listUpdateDate,
          detailSyncedUpdateDate:
            storedById.get(bioguideId)?.syncedDate ?? null,
        }) !== "current",
    )
    .map(({ bioguideId, listUpdateDate }) => ({
      bioguideId,
      listUpdateDate,
      label: bioguideId,
      failedAt: storedById.get(bioguideId)?.failedAt ?? null,
    }))
    .sort(
      (a, b) =>
        compareFailedAt(a, b) ||
        compareText(b.listUpdateDate, a.listUpdateDate),
    );
}

/** The member's detail, or null if the answer is for another member. */
async function fetchMember(
  client: CongressClient,
  { bioguideId }: OutdatedMember,
) {
  const detail = await client.get(`/member/${bioguideId}`, memberDetail);
  return detail.bioguideId === bioguideId ? detail : null;
}

async function markFailed(tx: Tx, failed: OutdatedMember[], now: Date) {
  await tx
    .update(membersTable)
    .set({ detailFailedAt: now })
    .where(
      inArray(
        membersTable.bioguideId,
        failed.map(({ bioguideId }) => bioguideId),
      ),
    );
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
    const { listed, shortLists } = await fetchLists(client, now);
    const outdated = await findOutdated(db, listed, shortLists.length > 0);
    const { fetched, failures, stoppedBy } = await fetchDetails(
      ctx,
      outdated,
      1,
      fetchMember,
    );

    await upsertListed(tx, listed);
    const { storedCount, rejected } = await storeDetails(
      tx,
      fetched,
      (savepoint, { bioguideId, listUpdateDate }, detail) =>
        storeDetail(savepoint, bioguideId, listUpdateDate, detail),
    );
    failures.push(...rejected);
    await markFailed(
      tx,
      failures.map(({ record }) => record),
      now,
    );
    const failureSummary = summarizeFailures("members", failures, storedCount);
    if (shortLists.length > 0) return endShort("members", shortLists);

    return {
      listed: listed.length,
      fetched: storedCount,
      ...failureSummary,
      requests: budget - client.remaining,
      stoppedBy,
    };
  },
};
