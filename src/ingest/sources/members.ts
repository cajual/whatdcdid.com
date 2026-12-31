import { asc, eq, sql } from "drizzle-orm";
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
import type { Source, Tx } from "../types";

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

/** The members of the covered Congresses, with their terms and parties. */
export const members: Source = {
  id: "members",
  requestBudget: 500,
  async run({ tx, now, clock, deadline, congress: client }) {
    const budget = client.remaining;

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
    await upsertListed(tx, [...listed.values()]);

    const outdated = await tx
      .select({
        bioguideId: membersTable.bioguideId,
        listUpdateDate: membersTable.listUpdateDate,
      })
      .from(membersTable)
      .where(
        sql`${membersTable.detailSyncedUpdateDate} is distinct from ${membersTable.listUpdateDate}`,
      )
      .orderBy(asc(membersTable.bioguideId));

    let fetched = 0;
    for (const { bioguideId, listUpdateDate } of outdated) {
      // The next run fetches whatever is left.
      if (client.remaining === 0 || clock() >= deadline) break;
      const detail = await client.get(`/member/${bioguideId}`, memberDetail);
      await storeDetail(tx, bioguideId, listUpdateDate, detail);
      fetched += 1;
    }

    return {
      listed: listed.size,
      fetched,
      requests: budget - client.remaining,
    };
  },
};
