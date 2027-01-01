import { eq } from "drizzle-orm";
import { afterAll, beforeEach, expect, test } from "vitest";
import { createDb } from "./client";
import {
  billActions,
  billCosponsors,
  billCostEstimates,
  billSummaries,
  bills,
  memberParties,
  members,
  memberTerms,
} from "./schema";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

beforeEach(async () => {
  await db.execute(
    "truncate table members, member_terms, member_parties, bills, bill_actions, bill_cosponsors, bill_summaries, bill_cost_estimates, votes, vote_party_totals, vote_positions",
  );
});

afterAll(close);

// Only the fields the list endpoints carry.
const listedMember = {
  bioguideId: "H001082",
  invertedOrderName: "Hern, Kevin",
  sourceUrl: "https://bioguide.congress.gov/search/bio/H001082",
  listUpdateDate: "2026-12-29T18:25:59Z",
};
const listedBill = {
  congress: 119,
  type: "hr",
  number: 139,
  title: "Sunshine Protection Act of 2025",
  originChamber: "house",
  introducedDate: "2025-01-03",
  listUpdateDate: "2026-12-30",
} as const;
const houseTerm = {
  bioguideId: "H001082",
  position: 0,
  congress: 119,
  chamber: "house",
  memberType: "Representative",
  stateCode: "OK",
  district: 1,
  startYear: 2025,
  endYear: 2026,
} as const;

async function insertBill(): Promise<number> {
  const [row] = await db
    .insert(bills)
    .values(listedBill)
    .returning({ id: bills.id });
  if (!row) throw new Error("insert returned no row");
  return row.id;
}

test("stores and reads back a member with a term and a party", async () => {
  const member = {
    ...listedMember,
    detailSyncedUpdateDate: "2026-12-29T18:25:59Z",
    firstName: "Kevin",
    lastName: "Hern",
    directOrderName: "Kevin Hern",
    currentMember: true,
    detailFailedAt: null,
  };
  const party = {
    bioguideId: "H001082",
    position: 0,
    partyAbbreviation: "R",
    partyName: "Republican",
    startYear: 2018,
  };
  await db.insert(members).values(member);
  await db.insert(memberTerms).values(houseTerm);
  await db.insert(memberParties).values(party);

  expect(await db.select().from(members)).toEqual([member]);
  expect(await db.select().from(memberTerms)).toEqual([houseTerm]);
  expect(await db.select().from(memberParties)).toEqual([party]);
});

test("keys a member's terms by position, not by Congress and chamber", async () => {
  await db.insert(members).values(listedMember);
  await db
    .insert(memberTerms)
    .values([houseTerm, { ...houseTerm, position: 1 }]);
  expect(await db.select().from(memberTerms)).toHaveLength(2);

  await expect(
    db.insert(memberTerms).values({ ...houseTerm, chamber: "senate" }),
  ).rejects.toMatchObject({
    cause: { constraint_name: "member_terms_bioguide_id_position_pk" },
  });
});

test("rejects a bill type outside the eight allowed values", async () => {
  await expect(
    db.insert(bills).values({ ...listedBill, type: "hb" as never }),
  ).rejects.toMatchObject({ cause: { constraint_name: "bills_type_check" } });
});

test("rejects a second bill with the same Congress, type, and number", async () => {
  await insertBill();
  await expect(insertBill()).rejects.toMatchObject({
    cause: { constraint_name: "bills_congress_type_number_unique" },
  });
});

test("rejects a bill whose sponsor is not a stored member", async () => {
  await expect(
    db.insert(bills).values({ ...listedBill, sponsorBioguideId: "X000000" }),
  ).rejects.toMatchObject({
    cause: {
      constraint_name: "bills_sponsor_bioguide_id_members_bioguide_id_fk",
    },
  });
});

test("deletes a bill's actions, cosponsors, and summaries with the bill", async () => {
  await db.insert(members).values(listedMember);
  const billId = await insertBill();
  await db.insert(billActions).values({
    billId,
    position: 0,
    actionDate: "2025-01-03",
    text: "Introduced in House",
  });
  await db.insert(billCosponsors).values({
    billId,
    position: 0,
    bioguideId: "H001082",
    sponsorshipDate: "2025-01-09",
    isOriginalCosponsor: false,
  });
  await db.insert(billSummaries).values({
    billId,
    position: 0,
    versionCode: "00",
    actionDate: "2025-01-03",
    actionDesc: "Introduced in House",
    textHtml: "<p>Summary</p>",
    updateDate: "2025-02-01T00:00:00Z",
  });
  await db.insert(billCostEstimates).values({
    billId,
    position: 0,
    title: "H.R. 139, Sunshine Protection Act of 2025",
    publishedAt: new Date("2025-02-03T17:00:00Z"),
    url: "https://www.cbo.gov/publication/1",
  });
  expect(await db.$count(billCostEstimates)).toBe(1);
  expect(await db.$count(billActions)).toBe(1);
  expect(await db.$count(billCosponsors)).toBe(1);
  expect(await db.$count(billSummaries)).toBe(1);

  await db.delete(bills).where(eq(bills.id, billId));

  expect(await db.$count(billActions)).toBe(0);
  expect(await db.$count(billCosponsors)).toBe(0);
  expect(await db.$count(billSummaries)).toBe(0);
  expect(await db.$count(billCostEstimates)).toBe(0);
  expect(await db.$count(members)).toBe(1);
});

test("stores a member and a bill from their list fields alone", async () => {
  await db.insert(members).values(listedMember);
  await insertBill();

  expect(await db.select().from(members)).toEqual([
    {
      ...listedMember,
      detailSyncedUpdateDate: null,
      firstName: null,
      lastName: null,
      directOrderName: null,
      currentMember: null,
      detailFailedAt: null,
    },
  ]);
  expect(await db.select().from(bills)).toEqual([
    {
      ...listedBill,
      id: expect.any(Number),
      sponsorBioguideId: null,
      policyArea: null,
      laws: [],
      latestActionDate: null,
      latestActionText: null,
      stage: null,
      sourceUrl: null,
      needsDetail: true,
      detailVersion: null,
      detailFailedAt: null,
      passedHouseOn: null,
      passedSenateOn: null,
      becameLawOn: null,
      failedHouseOn: null,
      failedSenateOn: null,
      milestonesVersion: null,
      newerDetailSeen: false,
      costEstimatesLoaded: false,
    },
  ]);
});

test("allows a repeated cosponsor and a repeated summary version on one bill", async () => {
  await db.insert(members).values(listedMember);
  const billId = await insertBill();
  const cosponsor = {
    billId,
    bioguideId: "H001082",
    isOriginalCosponsor: false,
  };
  await db.insert(billCosponsors).values([
    {
      ...cosponsor,
      position: 0,
      sponsorshipDate: "2025-01-09",
      withdrawnDate: "2025-02-03",
    },
    { ...cosponsor, position: 1, sponsorshipDate: "2025-03-04" },
  ]);
  const summary = {
    billId,
    versionCode: "00",
    actionDate: "2025-01-03",
    actionDesc: "Introduced in House",
    textHtml: "<p>Summary</p>",
    updateDate: "2025-02-01T00:00:00Z",
  };
  await db.insert(billSummaries).values([
    { ...summary, position: 0 },
    { ...summary, position: 1 },
  ]);

  expect(await db.$count(billCosponsors)).toBe(2);
  expect(await db.$count(billSummaries)).toBe(2);
});
