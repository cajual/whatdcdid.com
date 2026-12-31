import { asc, eq, sql } from "drizzle-orm";
import { CongressApiError } from "../../congress/client";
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

    const stored = await tx
      .select({
        bioguideId: membersTable.bioguideId,
        listUpdateDate: membersTable.listUpdateDate,
      })
      .from(membersTable)
      .where(
        sql`${membersTable.detailSyncedUpdateDate} is distinct from ${membersTable.listUpdateDate}`,
      )
      .orderBy(asc(membersTable.bioguideId));
    // A member who has left the lists may have no detail any more, and the 404 would fail
    // every run.
    const outdated = stored.filter(({ bioguideId }) => listed.has(bioguideId));

    let fetched = 0;
    // Why details were left for the next run, or null if none were.
    let stoppedBy: "budget" | "deadline" | "api-error" | null = null;
    // The member whose request failed, and the status, which is null if no response came.
    let stoppedAt: string | null = null;
    let stoppedStatus: number | null = null;
    for (const { bioguideId, listUpdateDate } of outdated) {
      if (client.remaining === 0) {
        stoppedBy = "budget";
        break;
      }
      if (clock() >= deadline) {
        stoppedBy = "deadline";
        break;
      }
      let detail: MemberDetail;
      try {
        detail = await client.get(`/member/${bioguideId}`, memberDetail);
      } catch (error) {
        // One timeout must not roll back the details already stored. The lists still fail
        // the run when the API is down, so an outage shows as failed runs.
        if (error instanceof CongressApiError && error.isTransient) {
          stoppedBy = "api-error";
          stoppedAt = bioguideId;
          stoppedStatus = error.status;
          break;
        }
        throw error;
      }
      await storeDetail(tx, bioguideId, listUpdateDate, detail);
      fetched += 1;
    }

    return {
      listed: listed.size,
      fetched,
      requests: budget - client.remaining,
      stoppedBy,
      stoppedAt,
      stoppedStatus,
    };
  },
};
