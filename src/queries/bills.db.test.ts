import { and, eq, gte, ne } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, test } from "vitest";
import {
  addBill,
  addMember,
  billRow,
  democrat,
  listedOnly,
  republican,
  reserved,
} from "../../test/db/rows";
import { addVote, cast } from "../../test/db/votes";
import { MILESTONES_VERSION } from "../congress/bill-stage";
import { createDb } from "../db/client";
import {
  billActions,
  billCosponsors,
  billCostEstimates,
  billStages,
  billSummaries,
  bills,
} from "../db/schema";
import { partyLetters } from "../lib/parties";
import { type DisplayStage, displayStage } from "../lib/stages";
import { displayStageSql } from "./bill-rows";
import {
  billEvents,
  billPage,
  billsListPage,
  cosponsorNorm,
  getBill,
  listBills,
  loadCounts,
  stageCounts,
} from "./bills";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

beforeEach(async () => {
  await db.execute("truncate table members, bills, votes cascade");
});

afterAll(close);

const hr1 = { congress: 119, type: "hr", number: 1 } as const;

// Postgres rejects the first, second, and last for an integer column.
const notStorable = [2_147_483_648, 119.5, 0, -1, Number.NaN];

// Postgres rejects a NUL character in any text. An empty string must not mean "no filter".
const notKnown = ["\0", "hr\0", "nonsense", ""];

const labels = (items: { type: string; number: number }[]) =>
  items.map(({ type, number }) => `${type} ${number}`);

describe("getBill", () => {
  test("a bill with its sponsor, actions, cosponsors, and summary", async () => {
    await addMember(db, "S1", {
      terms: [{ chamber: "house", stateCode: "TX", district: 19 }],
      parties: [republican(2017)],
    });
    await addMember(db, "C1", {
      terms: [{ chamber: "house", stateCode: "WY" }],
      parties: [democrat(2019)],
    });
    await addMember(db, "C2", {
      terms: [{ chamber: "house", stateCode: "OH", district: 1 }],
      parties: [republican(2019)],
    });
    const billId = await addBill(db, "hr", 1, {
      sponsorBioguideId: "S1",
      policyArea: "Taxation",
      laws: [{ type: "Public Law", number: "119-21" }],
      stage: "law",
      latestActionDate: "2025-07-04",
      latestActionText: "Became Public Law No: 119-21.",
    });
    await db.insert(billActions).values([
      {
        billId,
        position: 0,
        actionDate: "2025-07-04",
        text: "Became Public Law No: 119-21.",
        sourceSystemName: "Library of Congress",
      },
      {
        billId,
        position: 1,
        actionDate: "2025-07-03",
        actionTime: "14:31:40",
        text: "On motion to concur.",
        sourceSystemName: "House floor actions",
      },
      { billId, position: 2, actionDate: "2025-07-03", text: null },
    ]);
    await db.insert(billCosponsors).values([
      {
        billId,
        position: 0,
        bioguideId: "C2",
        sponsorshipDate: "2025-01-03",
        isOriginalCosponsor: true,
      },
      {
        billId,
        position: 1,
        bioguideId: "C1",
        sponsorshipDate: "2025-02-01",
        isOriginalCosponsor: false,
        withdrawnDate: "2025-03-01",
      },
    ]);
    await db.insert(billSummaries).values({
      billId,
      position: 0,
      versionCode: "00",
      actionDate: "2025-05-20",
      actionDesc: "Introduced in House",
      textHtml: "<p>Text</p>",
      updateDate: "2025-06-01T00:00:00Z",
    });

    expect(await getBill(db, hr1)).toEqual({
      congress: 119,
      type: "hr",
      number: 1,
      title: "Title of hr 1",
      originChamber: "house",
      introducedDate: "2025-01-03",
      latestActionDate: "2025-07-04",
      latestActionText: "Became Public Law No: 119-21.",
      policyArea: "Taxation",
      laws: [{ type: "Public Law", number: "119-21" }],
      sourceUrl: "https://www.congress.gov/bill/hr/1",
      displayStage: "law",
      pending: false,
      sponsor: {
        bioguideId: "S1",
        detailState: "current",
        name: "Pat S1",
        party: { letter: "R", name: "Republican" },
        title: "Representative",
        chamber: "house",
        stateCode: "TX",
        seat: "Texas, 19th district",
      },
      actions: [
        {
          actionDate: "2025-07-04",
          actionTime: null,
          text: "Became Public Law No: 119-21.",
          sourceSystemName: "Library of Congress",
        },
        {
          actionDate: "2025-07-03",
          actionTime: "14:31:40",
          text: "On motion to concur.",
          sourceSystemName: "House floor actions",
        },
        {
          actionDate: "2025-07-03",
          actionTime: null,
          text: null,
          sourceSystemName: null,
        },
      ],
      cosponsors: [
        {
          bioguideId: "C2",
          detailState: "current",
          name: "Pat C2",
          party: { letter: "R", name: "Republican" },
          title: "Representative",
          chamber: "house",
          stateCode: "OH",
          seat: "Ohio, 1st district",
          sponsorshipDate: "2025-01-03",
          withdrawnDate: null,
        },
        {
          bioguideId: "C1",
          detailState: "current",
          name: "Pat C1",
          party: { letter: "D", name: "Democrat" },
          title: "Representative",
          chamber: "house",
          stateCode: "WY",
          seat: "Wyoming",
          sponsorshipDate: "2025-02-01",
          withdrawnDate: "2025-03-01",
        },
      ],
      summary: {
        actionDate: "2025-05-20",
        actionDesc: "Introduced in House",
        textHtml: "<p>Text</p>",
      },
      dates: {
        passedHouseOn: null,
        passedSenateOn: null,
        failedHouseOn: null,
        failedSenateOn: null,
        becameLawOn: null,
        sentToPresidentOn: null,
        vetoedOn: null,
      },
      costEstimates: [],
      hasAllCostEstimates: false,
    });
  });

  test("null for a bill that is not stored", async () => {
    await addBill(db, "hr", 1);
    expect(await getBill(db, { ...hr1, number: 2 })).toBeNull();
    expect(await getBill(db, { ...hr1, type: "s" })).toBeNull();
    expect(await getBill(db, { ...hr1, congress: 120 })).toBeNull();
  });

  test.each(notStorable)(
    "null for a Congress or a number of %s",
    async (value) => {
      await addBill(db, "hr", 1);
      expect(await getBill(db, { ...hr1, congress: value })).toBeNull();
      expect(await getBill(db, { ...hr1, number: value })).toBeNull();
    },
  );

  test.each(notKnown)("null for the type %j", async (type) => {
    await addBill(db, "hr", 1);
    expect(await getBill(db, { ...hr1, type: type as never })).toBeNull();
  });

  test("a bill that has only been listed", async () => {
    await addBill(db, "hr", 1, listedOnly);
    expect(await getBill(db, hr1)).toMatchObject({
      displayStage: "not-loaded",
      pending: true,
      sourceUrl: null,
      sponsor: null,
      actions: [],
      cosponsors: [],
      summary: null,
      latestActionText: "Referred to a committee.",
    });
  });

  test("a reserved number", async () => {
    await addMember(db, "S1");
    await addBill(db, "hr", 1, { ...reserved, sponsorBioguideId: "S1" });
    expect(await getBill(db, hr1)).toMatchObject({
      displayStage: "no-actions",
      pending: false,
      latestActionDate: null,
      latestActionText: null,
      actions: [],
    });
  });

  test("a reserved number used since its last full load still has no actions, on its page, in the list, and in the counts", async () => {
    // The bill list gives the latest action before the detail is fetched again.
    await addBill(db, "hr", 1, {
      ...reserved,
      needsDetail: true,
      latestActionDate: "2025-06-01",
      latestActionText: "Introduced in House",
    });
    const expected = { displayStage: "no-actions", pending: true };
    expect(await getBill(db, hr1)).toMatchObject(expected);
    const all = { congress: 119, page: 1 };
    expect((await listBills(db, all)).items).toMatchObject([expected]);
    expect(await listBills(db, { ...all, stage: "no-actions" })).toMatchObject({
      total: 1,
    });
    expect(await stageCounts(db, { congress: 119 })).toEqual([
      { stage: "no-actions", count: 1, awaitingUpdate: 1 },
    ]);
  });

  test("a bill with a latest action, no stored actions, and no update waiting has no stage", async () => {
    await addBill(db, "hr", 1, {
      ...reserved,
      latestActionDate: "2025-06-01",
      latestActionText: "Introduced in House",
    });
    const expected = {
      displayStage: "none",
      pending: false,
      latestActionDate: "2025-06-01",
    };
    expect(await getBill(db, hr1)).toMatchObject(expected);
    const all = { congress: 119, page: 1 };
    expect(
      (await listBills(db, { ...all, stage: "none" })).items,
    ).toMatchObject([expected]);
    expect((await listBills(db, { ...all, stage: "no-actions" })).total).toBe(
      0,
    );
    expect(await stageCounts(db, { congress: 119 })).toEqual([
      { stage: "none", count: 1, awaitingUpdate: 0 },
    ]);
  });

  test("a stored bill with a change waiting is pending and keeps its stage", async () => {
    await addBill(db, "hr", 1, { needsDetail: true });
    expect(await getBill(db, hr1)).toMatchObject({
      displayStage: "in-committee",
      pending: true,
    });
  });

  test("a sponsor whose detail is not stored has only a name", async () => {
    await addMember(db, "S1", {
      detailSyncedUpdateDate: null,
      invertedOrderName: "Doe, Pat",
      firstName: null,
      lastName: null,
      directOrderName: null,
      currentMember: null,
    });
    await addBill(db, "hr", 1, { sponsorBioguideId: "S1" });
    expect((await getBill(db, hr1))?.sponsor).toEqual({
      bioguideId: "S1",
      detailState: "not-loaded",
      name: "Doe, Pat",
      party: null,
      title: null,
      chamber: null,
      stateCode: null,
      seat: null,
    });
  });

  test("the sponsor and each cosponsor say whether an update is waiting", async () => {
    const newer = { listUpdateDate: "2026-12-09T00:00:00Z" };
    await addMember(db, "S1", newer);
    await addMember(db, "C1");
    const billId = await addBill(db, "hr", 1, { sponsorBioguideId: "S1" });
    await db.insert(billCosponsors).values(
      ["C1", "S1"].map((bioguideId, position) => ({
        billId,
        position,
        bioguideId,
        sponsorshipDate: "2025-01-03",
        isOriginalCosponsor: true,
      })),
    );
    expect(await getBill(db, hr1)).toMatchObject({
      sponsor: { detailState: "update-waiting" },
      cosponsors: [
        { detailState: "current" },
        { detailState: "update-waiting" },
      ],
    });
  });

  test("a sponsor with no party record keeps the seat", async () => {
    await addMember(db, "S1", { terms: [{ chamber: "house", district: 1 }] });
    await addBill(db, "hr", 1, { sponsorBioguideId: "S1" });
    expect((await getBill(db, hr1))?.sponsor).toMatchObject({
      party: null,
      seat: "Oklahoma, 1st district",
    });
  });

  test("a later change of chamber and party does not change an earlier bill", async () => {
    // The change of party is in the year the 120th Congress starts.
    await addMember(db, "S1", {
      terms: [
        { chamber: "house", district: 1, endYear: 2027 },
        { chamber: "senate", congress: 120, startYear: 2027 },
      ],
      parties: [democrat(2019), republican(2027)],
    });
    for (const congress of [119, 120]) {
      const billId = await addBill(db, "hr", 1, {
        congress,
        sponsorBioguideId: "S1",
      });
      await db.insert(billCosponsors).values({
        billId,
        position: 0,
        bioguideId: "S1",
        sponsorshipDate: "2025-01-03",
        isOriginalCosponsor: true,
      });
    }

    const during119 = {
      title: "Representative",
      chamber: "house",
      seat: "Oklahoma, 1st district",
      party: { letter: "D" },
    };
    const earlier = await getBill(db, hr1);
    expect(earlier?.sponsor).toMatchObject(during119);
    expect(earlier?.cosponsors).toMatchObject([during119]);

    const during120 = {
      title: "Senator",
      chamber: "senate",
      seat: "Oklahoma",
      party: { letter: "R" },
    };
    const later = await getBill(db, { ...hr1, congress: 120 });
    // The only term in the 120th is in the other chamber, so it is used all the same.
    expect(later?.sponsor).toMatchObject(during120);
    expect(later?.cosponsors).toMatchObject([during120]);
  });

  test("a change of party during the bill's Congress is used", async () => {
    await addMember(db, "S1", {
      parties: [democrat(2019), republican(2026)],
    });
    await addBill(db, "hr", 1, { sponsorBioguideId: "S1" });
    expect((await getBill(db, hr1))?.sponsor?.party?.letter).toBe("R");
  });

  test("a party history given newest first is read by its years", async () => {
    await addMember(db, "S1", { parties: [republican(2020), democrat(2019)] });
    await addBill(db, "hr", 1, { sponsorBioguideId: "S1" });
    expect((await getBill(db, hr1))?.sponsor?.party?.letter).toBe("R");
  });

  test("a chamber left in the year the term began is not the last one", async () => {
    // Neither term is in the bill's chamber, so the last one is used.
    await addMember(db, "S1", {
      terms: [
        { chamber: "senate", stateCode: "TX" },
        { chamber: "senate", stateCode: "OK", endYear: 2025 },
      ],
    });
    await addBill(db, "hr", 1, { sponsorBioguideId: "S1" });
    expect((await getBill(db, hr1))?.sponsor?.stateCode).toBe("TX");
  });

  test("two terms of the same years give the one in the bill's chamber", async () => {
    await addMember(db, "S1", {
      terms: [{ chamber: "senate" }, { chamber: "house", district: 1 }],
    });
    await addBill(db, "hr", 1, { sponsorBioguideId: "S1" });
    await addBill(db, "s", 1, { sponsorBioguideId: "S1" });
    expect((await getBill(db, hr1))?.sponsor?.title).toBe("Representative");
    expect((await getBill(db, { ...hr1, type: "s" }))?.sponsor?.title).toBe(
      "Senator",
    );
  });

  test("two parties that start in one year leave the party unknown", async () => {
    // Congress.gov does not say which came first, and later records do not count.
    await addMember(db, "S1", {
      parties: [democrat(2019), democrat(2026), republican(2026)],
    });
    await addBill(db, "hr", 1, { sponsorBioguideId: "S1" });
    expect((await getBill(db, hr1))?.sponsor?.party).toBeNull();
  });

  test("one party recorded twice in a year is that party", async () => {
    await addMember(db, "S1", {
      parties: [democrat(2019), republican(2026), republican(2026)],
    });
    await addBill(db, "hr", 1, { sponsorBioguideId: "S1" });
    expect((await getBill(db, hr1))?.sponsor?.party?.letter).toBe("R");
  });

  test("terms stored newest first are read by their years", async () => {
    await addMember(db, "S1", {
      terms: [
        { chamber: "senate", stateCode: "TX", startYear: 2026 },
        { chamber: "senate", stateCode: "OK", startYear: 2025 },
      ],
    });
    await addBill(db, "s", 1, { sponsorBioguideId: "S1" });
    expect((await getBill(db, { ...hr1, type: "s" }))?.sponsor?.stateCode).toBe(
      "TX",
    );
  });

  test("a sponsor who moved to the Senate in mid-Congress is in the bill's chamber", async () => {
    await addMember(db, "S1", {
      terms: [
        { chamber: "house", district: 1, endYear: 2026 },
        { chamber: "senate", startYear: 2026 },
      ],
    });
    await addBill(db, "hr", 1, { sponsorBioguideId: "S1" });
    await addBill(db, "s", 1, { sponsorBioguideId: "S1" });
    expect((await getBill(db, hr1))?.sponsor?.title).toBe("Representative");
    expect((await getBill(db, { ...hr1, type: "s" }))?.sponsor?.title).toBe(
      "Senator",
    );
  });

  test("the newest summary is by action date, then by position", async () => {
    const billId = await addBill(db, "hr", 1);
    const summary = (
      position: number,
      actionDate: string,
      updateDate: string,
    ) => ({
      billId,
      position,
      versionCode: "00",
      actionDate,
      actionDesc: `Summary ${position}`,
      textHtml: "",
      updateDate,
    });
    await db
      .insert(billSummaries)
      .values([
        summary(0, "2025-05-22", "2025-06-01T00:00:00Z"),
        summary(1, "2025-05-20", "2025-12-01T00:00:00Z"),
      ]);
    expect((await getBill(db, hr1))?.summary?.actionDesc).toBe("Summary 0");

    await db
      .insert(billSummaries)
      .values(summary(2, "2025-05-22", "2025-05-23T00:00:00Z"));
    expect((await getBill(db, hr1))?.summary?.actionDesc).toBe("Summary 2");
  });
});

describe("the steps of a bill", () => {
  test("have the stored dates, and those with the president from the actions", async () => {
    const billId = await addBill(db, "hr", 1, {
      stage: "vetoed",
      passedHouseOn: "2025-02-01",
      passedSenateOn: "2025-03-01",
      milestonesVersion: MILESTONES_VERSION,
    });
    await db.insert(billActions).values(
      [
        ["31000", "2025-03-20", "Vetoed by President."],
        ["28000", "2025-03-10", "Presented to President."],
        ["8000", "2025-02-01", "Passed House"],
      ].map(([actionCode, actionDate = "", text], position) => ({
        billId,
        position,
        actionDate,
        actionCode,
        text,
      })),
    );
    expect((await getBill(db, hr1))?.dates).toEqual({
      passedHouseOn: "2025-02-01",
      passedSenateOn: "2025-03-01",
      failedHouseOn: null,
      failedSenateOn: null,
      becameLawOn: null,
      sentToPresidentOn: "2025-03-10",
      vetoedOn: "2025-03-20",
    });
  });

  test("have no date that older rules filled", async () => {
    await addBill(db, "hr", 1, {
      passedHouseOn: "2025-02-01",
      milestonesVersion: MILESTONES_VERSION - 1,
    });
    expect((await getBill(db, hr1))?.dates.passedHouseOn).toBeNull();
  });
});

describe("the cost estimates of a bill", () => {
  const estimate = (id: number, day: string) => ({
    title: `Estimate ${id}`,
    description: null,
    publishedAt: new Date(`${day}T14:00:00Z`),
    url: `https://www.cbo.gov/publication/${id}`,
  });

  test("are newest first, and those of one time in the order of the record", async () => {
    const billId = await addBill(db, "hr", 1, { costEstimatesLoaded: true });
    const [old, first, second] = [
      estimate(1, "2025-02-01"),
      estimate(2, "2025-03-01"),
      estimate(3, "2025-03-01"),
    ];
    await db.insert(billCostEstimates).values(
      [old, first, second].map((each, position) => ({
        ...each,
        billId,
        position,
      })),
    );
    expect((await getBill(db, hr1))?.costEstimates).toEqual([
      first,
      second,
      old,
    ]);
  });

  test("say whether they are all that the detail lists", async () => {
    await addBill(db, "hr", 1, { costEstimatesLoaded: true });
    expect(await getBill(db, hr1)).toMatchObject({
      costEstimates: [],
      hasAllCostEstimates: true,
    });
    // One of them could not be read.
    const billId = await addBill(db, "hr", 2);
    const read = estimate(1, "2025-02-01");
    await db.insert(billCostEstimates).values({ ...read, billId, position: 0 });
    expect(await getBill(db, { ...hr1, number: 2 })).toMatchObject({
      costEstimates: [read],
      hasAllCostEstimates: false,
    });
  });
});

describe("billPage", () => {
  test("gives each vote the parties of its own record", async () => {
    await addBill(db, "hr", 1);
    const bill = hr1;
    await addVote(db, 7, [...cast("D", 2, "yea"), ...cast("R", 1, "nay")], {
      bill,
    });
    await addVote(db, 7, [...cast("R", 3, "yea"), ...cast("I", 1, "present")], {
      bill,
      chamber: "senate",
    });
    await addVote(db, 8, cast("D", 5, "yea"));
    const page = await billPage(db, hr1);
    expect(
      page?.votes.map(({ chamber, parties }) => [chamber, parties]),
    ).toEqual([
      [
        "house",
        [
          { party: "D", yeas: 2, nays: 0 },
          { party: "R", yeas: 0, nays: 1 },
        ],
      ],
      [
        "senate",
        [
          { party: "I", yeas: 0, nays: 0 },
          { party: "R", yeas: 3, nays: 0 },
        ],
      ],
    ]);
  });

  test("counts the bills of the same Congress by stage, and those with the same topic", async () => {
    await addBill(db, "hr", 1, { policyArea: "Taxation" });
    await addBill(db, "hr", 2, { policyArea: "Taxation", stage: "law" });
    await addBill(db, "hr", 3, { policyArea: "Health" });
    await addBill(db, "hr", 4);
    await addBill(db, "hr", 5, listedOnly);
    await addBill(db, "hr", 6, { policyArea: "Taxation", congress: 118 });
    expect((await billPage(db, hr1))?.scale).toEqual([
      { stage: "in-committee", count: 3, labeled: 2, sameTopic: 1 },
      { stage: "law", count: 1, labeled: 1, sameTopic: 1 },
      { stage: "not-loaded", count: 1, labeled: 0, sameTopic: 0 },
    ]);
    // Without a topic, no bill shares it, and the others without one are not counted as if they did.
    const page = await billPage(db, { ...hr1, number: 4 });
    expect(page?.scale.map(({ sameTopic }) => sameTopic)).toEqual([0, 0, 0]);
  });
});

describe("listBills", () => {
  test("newest action first, then type and number, with a reserved number last", async () => {
    await addBill(db, "s", 2);
    await addBill(db, "hr", 10);
    await addBill(db, "hr", 1, reserved);
    await addBill(db, "hr", 9);
    await addBill(db, "sres", 5, { latestActionDate: "2025-06-02" });
    await addBill(db, "hr", 3, { latestActionDate: "2025-05-31" });
    await addBill(db, "hr", 4, { congress: 120 });

    const list = await listBills(db, { congress: 119, page: 1 });
    expect(labels(list.items)).toEqual([
      "sres 5",
      "hr 9",
      "hr 10",
      "s 2",
      "hr 3",
      "hr 1",
    ]);
    expect(list).toMatchObject({ total: 6, page: 1, pages: 1 });
    expect(await listBills(db, { congress: 119, page: 1 })).toEqual(list);
    expect(list.items.at(-1)).toEqual({
      congress: 119,
      type: "hr",
      number: 1,
      title: "Title of hr 1",
      latestActionDate: null,
      displayStage: "no-actions",
      pending: false,
    });
  });

  test("says which bills have an update waiting, loaded before or not", async () => {
    await addBill(db, "hr", 1);
    await addBill(db, "hr", 2, { needsDetail: true });
    await addBill(db, "hr", 3, listedOnly);
    const { items } = await listBills(db, { congress: 119, page: 1 });
    expect(items).toMatchObject([
      { number: 1, displayStage: "in-committee", pending: false },
      { number: 2, displayStage: "in-committee", pending: true },
      { number: 3, displayStage: "not-loaded", pending: true },
    ]);
  });

  test("keeps a bill whose latest action has no text", async () => {
    await addBill(db, "hr", 1, { latestActionText: null });
    const { items } = await listBills(db, { congress: 119, page: 1 });
    expect(items).toMatchObject([
      { number: 1, latestActionDate: "2025-06-01" },
    ]);
  });

  test("fifty a page, and none past the end", async () => {
    // Stored in the reverse of the order they are listed in.
    await db
      .insert(bills)
      .values(
        Array.from({ length: 51 }, (_, index) => billRow("hr", 51 - index)),
      );
    const page = (number: number) =>
      listBills(db, { congress: 119, page: number });

    const first = await page(1);
    expect(first.items.map(({ number }) => number)).toEqual(
      Array.from({ length: 50 }, (_, index) => index + 1),
    );
    expect(first).toMatchObject({ total: 51, page: 1, pages: 2 });
    expect(labels((await page(2)).items)).toEqual(["hr 51"]);
    expect(await page(9999)).toEqual({
      items: [],
      total: 51,
      page: 9999,
      pages: 2,
    });
    for (const number of [0, -3, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(await page(number)).toEqual(first);
    }
    expect(await page(1e300)).toMatchObject({ items: [], page: 10_000 });
  });

  test("a Congress with no bills", async () => {
    expect(await listBills(db, { congress: 120, page: 1 })).toEqual({
      items: [],
      total: 0,
      page: 1,
      pages: 0,
    });
  });

  test.each(notStorable)(
    "an empty list for a Congress of %s",
    async (congress) => {
      await addBill(db, "hr", 1);
      expect(await listBills(db, { congress, page: 1 })).toEqual({
        items: [],
        total: 0,
        page: 1,
        pages: 0,
      });
    },
  );

  test.each(notKnown)(
    "an empty list for the type or stage %j",
    async (value) => {
      await addBill(db, "hr", 1);
      const empty = { items: [], total: 0, page: 2, pages: 0 };
      const all = { congress: 119, page: 2 };
      expect(await listBills(db, { ...all, type: value as never })).toEqual(
        empty,
      );
      expect(await listBills(db, { ...all, stage: value as never })).toEqual(
        empty,
      );
    },
  );

  test("filters by type and stage, alone and together", async () => {
    await addBill(db, "hr", 1, { stage: "law" });
    await addBill(db, "s", 2, { stage: "law" });
    await addBill(db, "s", 3, { stage: "veto-overridden" });
    await addBill(db, "s", 4);
    const listed = async (
      filter: Omit<Parameters<typeof listBills>[1], "congress" | "page">,
    ) => {
      const list = await listBills(db, { congress: 119, page: 1, ...filter });
      expect(list.total).toBe(list.items.length);
      return labels(list.items);
    };
    expect(await listed({ type: "s" })).toEqual(["s 2", "s 3", "s 4"]);
    expect(await listed({ stage: "law" })).toEqual(["hr 1", "s 2"]);
    expect(await listed({ stage: "became-law" })).toEqual([
      "hr 1",
      "s 2",
      "s 3",
    ]);
    expect(await listed({ stage: "became-law", type: "s" })).toEqual([
      "s 2",
      "s 3",
    ]);
    expect(await listed({ stage: "died" })).toEqual([]);
  });
});

describe("the stage grouping in SQL", () => {
  test("agrees with displayStage for every combination of a bill's columns", async () => {
    // Both sides read the stage, the date of the latest action, whether an update waits, and
    // the count of actions, the second part of the version. Neither reads the rest, which varies so that a rule which starts to read some of it on
    // one side only fails here.
    const versions = [
      null,
      ...["0|0|0", "0|2|1", "1|0|0", "10|0|0"].map(
        (counts) => `2026-12-01T00:00:00Z|${counts}`,
      ),
      // Not in the format the ingest writes.
      "",
      "v1",
      "x|abc|0",
      "2025-01-01T00:00:00Z||0|0",
    ];
    let number = 0;
    const rows = [];
    for (const stage of [null, ...billStages]) {
      for (const detailVersion of versions) {
        for (const latestActionDate of [null, "2025-06-01"]) {
          for (const needsDetail of [false, true]) {
            for (const detailFailedAt of [null, new Date(0)]) {
              for (const latestActionText of [null, "Text"]) {
                for (const laws of [
                  [],
                  [{ type: "Public Law", number: "1" }],
                ]) {
                  number += 1;
                  rows.push(
                    billRow("hr", number, {
                      stage,
                      detailVersion,
                      latestActionDate,
                      needsDetail,
                      detailFailedAt,
                      latestActionText,
                      laws,
                    }),
                  );
                }
              }
            }
          }
        }
      }
    }
    // Postgres takes at most 65,535 parameters in one statement.
    for (let start = 0; start < rows.length; start += 1000) {
      await db.insert(bills).values(rows.slice(start, start + 1000));
    }

    const stored = await db
      .select({ bill: bills, inSql: displayStageSql })
      .from(bills);
    expect(stored).toHaveLength(rows.length);
    expect(
      stored.filter(({ bill, inSql }) => displayStage(bill) !== inSql),
    ).toEqual([]);

    const expected = new Map<DisplayStage, number>();
    for (const { bill } of stored) {
      const stage = displayStage(bill);
      expected.set(stage, (expected.get(stage) ?? 0) + 1);
    }
    const counts = await stageCounts(db, { congress: 119 });
    expect(new Map(counts.map(({ stage, count }) => [stage, count]))).toEqual(
      expected,
    );
    for (const [stage, total] of expected) {
      const list = await listBills(db, { congress: 119, stage, page: 1 });
      expect(list.total).toBe(total);
      expect(new Set(list.items.map((item) => item.displayStage))).toEqual(
        new Set([stage]),
      );
    }
  });
});

describe("stageCounts", () => {
  test("counts the loaded bills with an update waiting at each stage", async () => {
    const waiting = { needsDetail: true };
    await addBill(db, "hr", 1, waiting);
    await addBill(db, "hr", 2, waiting);
    await addBill(db, "hr", 3);
    await addBill(db, "hr", 4, listedOnly);
    await addBill(db, "s", 1, { ...reserved, ...waiting });
    await addBill(db, "s", 2, { ...waiting, congress: 120 });
    expect(await stageCounts(db, { congress: 119 })).toEqual([
      { stage: "in-committee", count: 3, awaitingUpdate: 2 },
      { stage: "no-actions", count: 1, awaitingUpdate: 1 },
      // It has no stage that could be out of date.
      { stage: "not-loaded", count: 1, awaitingUpdate: 0 },
    ]);
    expect(await stageCounts(db, { congress: 119, type: "s" })).toEqual([
      { stage: "no-actions", count: 1, awaitingUpdate: 1 },
    ]);
  });

  test("counts one Congress, and one type when asked", async () => {
    await addBill(db, "hr", 1);
    await addBill(db, "hr", 2);
    await addBill(db, "hr", 3, { stage: null });
    await addBill(db, "s", 1);
    await addBill(db, "s", 2, { congress: 120 });
    expect(await stageCounts(db, { congress: 119 })).toEqual([
      { stage: "in-committee", count: 3, awaitingUpdate: 0 },
      { stage: "none", count: 1, awaitingUpdate: 0 },
    ]);
    expect(await stageCounts(db, { congress: 119, type: "s" })).toEqual([
      { stage: "in-committee", count: 1, awaitingUpdate: 0 },
    ]);
  });

  test.each(notStorable)("nothing for a Congress of %s", async (congress) => {
    await addBill(db, "hr", 1);
    expect(await stageCounts(db, { congress })).toEqual([]);
  });

  test.each(notKnown)("nothing for the type %j", async (type) => {
    await addBill(db, "hr", 1);
    expect(
      await stageCounts(db, { congress: 119, type: type as never }),
    ).toEqual([]);
  });
});

describe("loadCounts", () => {
  test("counts the covered Congresses' bills, those not loaded, and those with an update waiting", async () => {
    expect(await loadCounts(db)).toEqual({
      total: 0,
      notLoaded: 0,
      awaitingUpdate: 0,
    });
    await addBill(db, "hr", 1);
    await addBill(db, "hr", 2, { needsDetail: true, congress: 120 });
    // Waiting for its first load, which is not an update.
    await addBill(db, "hr", 3, listedOnly);
    await addBill(db, "hr", 4, listedOnly);
    await addBill(db, "hr", 5, { ...listedOnly, congress: 118 });
    expect(await loadCounts(db)).toEqual({
      total: 4,
      notLoaded: 2,
      awaitingUpdate: 1,
    });
  });
});

describe("the bill with the most cosponsors", () => {
  /** Ten loaded bills: the first has `most` cosponsors, and each other the number at its place. */
  async function addCosponsored(most: number, others: number[]) {
    for (let index = 1; index <= 9; index++) {
      await addMember(db, `C${index}`);
    }
    const ids: number[] = [];
    for (const [index, held] of [most, ...others].entries()) {
      const billId = await addBill(db, "hr", index + 1);
      ids.push(billId);
      if (held === 0) continue;
      await db.insert(billCosponsors).values(
        Array.from({ length: held }, (_, position) => ({
          billId,
          position,
          bioguideId: `C${position + 1}`,
          sponsorshipDate: "2026-01-01",
          isOriginalCosponsor: false,
        })),
      );
    }
    return ids;
  }

  test("stands beside the median of every loaded bill, those without a cosponsor too", async () => {
    const [, second] = await addCosponsored(7, [6, 5, 4, 3, 2, 0, 0, 0, 0]);
    await addBill(db, "s", 1, listedOnly);
    await addBill(db, "hr", 1, { congress: 118 });
    // Those who withdrew are not cosponsors now.
    await db
      .update(billCosponsors)
      .set({ withdrawnDate: "2026-02-01" })
      .where(eq(billCosponsors.billId, second ?? 0));
    expect(await cosponsorNorm(db, 119)).toEqual({
      bill: { congress: 119, type: "hr", number: 1, title: "Title of hr 1" },
      cosponsors: 7,
      // 7 5 4 3 2 0 0 0 0 0
      median: 1,
      loaded: 10,
    });
  });

  test("is left out when it is near the median, or the median is zero", async () => {
    // Less than a quarter of the median apart.
    await addCosponsored(9, [8, 8, 8, 8, 8, 8, 8, 8, 8]);
    expect(await cosponsorNorm(db, 119)).toBeNull();
    // A quarter of it apart.
    await db.delete(billCosponsors).where(eq(billCosponsors.position, 0));
    await db.delete(billCosponsors).where(gte(billCosponsors.position, 6));
    const [first] = await db
      .select({ id: bills.id })
      .from(bills)
      .where(eq(bills.number, 1));
    await db
      .delete(billCosponsors)
      .where(
        and(
          ne(billCosponsors.billId, first?.id ?? 0),
          eq(billCosponsors.position, 5),
        ),
      );
    expect(await cosponsorNorm(db, 119)).toMatchObject({
      cosponsors: 5,
      median: 4,
    });
    // One cosponsor beside none, as in the first days of a Congress.
    await db.delete(billCosponsors).where(gte(billCosponsors.position, 2));
    await db
      .delete(billCosponsors)
      .where(ne(billCosponsors.billId, first?.id ?? 0));
    expect(await cosponsorNorm(db, 119)).toBeNull();
  });

  test("is left out when two have the most, or fewer than ten bills are loaded", async () => {
    await addCosponsored(3, [3, 1, 1, 1, 1, 1, 1, 1, 1]);
    expect(await cosponsorNorm(db, 119)).toBeNull();
    await db.delete(bills).where(eq(bills.number, 2));
    expect(await cosponsorNorm(db, 119)).toBeNull();
  });
});

describe("a list limited to dates", () => {
  const window = {
    event: "passed",
    from: "2026-11-16",
    to: "2026-12-15",
  } as const;

  test("keeps the other filters, the chart, and the pages together", async () => {
    const passed = { milestonesVersion: 1, passedHouseOn: "2026-11-16" };
    for (let number = 1; number <= 51; number += 1) {
      await addBill(db, "hr", number, { ...passed, stage: "passed-house" });
    }
    await addBill(db, "hr", 52, { ...passed, stage: "law" });
    await addBill(db, "s", 1, { ...passed, stage: "passed-house" });
    await addBill(db, "hr", 53, { passedHouseOn: "2026-11-15" });
    await addBill(db, "hr", 54, listedOnly);

    const list = { congress: 119, type: "hr", window } as const;
    const page = await billsListPage(db, {
      ...list,
      stage: "passed-house",
      page: 2,
    });
    expect(page.bills).toMatchObject({ total: 51, page: 2, pages: 2 });
    expect(page.bills.items).toHaveLength(1);
    // Each bar is the total of the list its link opens.
    expect(page.chartCounts).toEqual([
      { stage: "law", count: 1, awaitingUpdate: 0 },
      { stage: "passed-house", count: 51, awaitingUpdate: 0 },
    ]);
    // The bills without dates are at other stages, so this list would not hold them.
    expect(page.undated).toBe(0);
  });

  test.each([
    ["every type", {}, 3],
    ["House bills", { type: "hr" }, 2],
    ["Senate bills", { type: "s" }, 1],
    ["a type with none waiting", { type: "sres" }, 0],
    ["a stage that no unloaded bill is at", { type: "hr", stage: "law" }, 0],
    ["the bills that are not loaded", { stage: "not-loaded" }, 2],
  ] as const)(
    "counts the bills without dates that the other filters allow: %s",
    async (_, filters, expected) => {
      // Loaded before the site stored these dates.
      await addBill(db, "hr", 1, { stage: "in-committee" });
      await addBill(db, "hr", 2, listedOnly);
      await addBill(db, "s", 3, listedOnly);
      await addBill(db, "sres", 4, { milestonesVersion: 1 });
      await addBill(db, "sres", 5, { ...listedOnly, congress: 120 });
      const { undated } = await billsListPage(db, {
        congress: 119,
        ...filters,
        window,
        page: 1,
      });
      expect(undated).toBe(expected);
    },
  );

  test("dates filled by older rules are left out and counted as without dates", async () => {
    const passed = {
      passedHouseOn: "2026-12-01",
      stage: "passed-house",
    } as const;
    await addBill(db, "hr", 1, { ...passed, milestonesVersion: 0 });
    await addBill(db, "hr", 2, { ...passed, milestonesVersion: 1 });
    const { bills, undated } = await billsListPage(db, {
      congress: 119,
      window: { ...window, event: "passed" },
      page: 1,
    });
    expect(bills.items.map(({ number }) => number)).toEqual([2]);
    expect(undated).toBe(1);
  });

  test("a list by action leaves out only the bills that are not loaded", async () => {
    await addBill(db, "hr", 1, {
      latestActionDate: "2026-12-20",
      actionDays: ["2026-12-01", "2026-12-20"],
    });
    await addBill(db, "hr", 2, listedOnly);
    await addBill(db, "s", 1, listedOnly);
    const { bills, undated } = await billsListPage(db, {
      congress: 119,
      type: "hr",
      window: { ...window, event: "moved" },
      page: 1,
    });
    expect(bills.items.map(({ number }) => number)).toEqual([1]);
    expect(undated).toBe(1);
  });

  test("does not call any bill undated when it goes by a date that every bill has", async () => {
    await addBill(db, "hr", 1, listedOnly);
    const { undated } = await billsListPage(db, {
      congress: 119,
      window: { ...window, event: "introduced" },
      page: 1,
    });
    expect(undated).toBe(0);
  });

  test.each([{ event: "nonsense" }, { from: "2026-02-30" }, { to: "\u0000" }])(
    "is empty for %j",
    async (wrong) => {
      await addBill(db, "hr", 1, { passedHouseOn: "2026-12-01" });
      const list = { congress: 119, window: { ...window, ...wrong } as never };
      expect((await listBills(db, { ...list, page: 1 })).total).toBe(0);
      expect(await stageCounts(db, list)).toEqual([]);
    },
  );
});

describe("a list limited to the sponsor's party", () => {
  beforeEach(async () => {
    // Joined the Republicans after the 119th Congress.
    await addMember(db, "D1", { parties: [republican(2027), democrat(2019)] });
    await addMember(db, "R1", { parties: [republican(2019)] });
    await addMember(db, "N1");
  });

  test("keeps the other filters, the chart, and the list together", async () => {
    const law = { stage: "law" } as const;
    await addBill(db, "hr", 1, { ...law, sponsorBioguideId: "D1" });
    await addBill(db, "hr", 2, { sponsorBioguideId: "D1" });
    await addBill(db, "s", 3, { ...law, sponsorBioguideId: "D1" });
    await addBill(db, "hr", 4, { ...law, sponsorBioguideId: "R1" });
    await addBill(db, "hr", 5, { ...law, sponsorBioguideId: "N1" });
    await addBill(db, "hr", 6, listedOnly);
    const list = { congress: 119, type: "hr", page: 1 } as const;
    const page = await billsListPage(db, { ...list, party: "D", stage: "law" });
    expect(labels(page.bills.items)).toEqual(["hr 1"]);
    expect(page.chartCounts).toEqual([
      { stage: "in-committee", count: 1, awaitingUpdate: 0 },
      { stage: "law", count: 1, awaitingUpdate: 0 },
    ]);
    // Nothing says yet whose bill the one that waits is.
    expect(page.loadingCounts).toEqual([
      { stage: "in-committee", count: 1, awaitingUpdate: 0 },
      { stage: "law", count: 3, awaitingUpdate: 0 },
      { stage: "not-loaded", count: 1, awaitingUpdate: 0 },
    ]);
  });

  test("goes by the party in that Congress", async () => {
    await addBill(db, "hr", 1, { congress: 120, sponsorBioguideId: "D1" });
    const total = async (party: "D" | "R") =>
      (await billsListPage(db, { congress: 120, party, page: 1 })).bills.total;
    expect([await total("D"), await total("R")]).toEqual([0, 1]);
  });

  test("a party without members, and one that does not exist, match nothing", async () => {
    await addBill(db, "hr", 1, { sponsorBioguideId: "D1" });
    for (const party of ["I", ...notKnown] as "I"[]) {
      const page = await billsListPage(db, { congress: 119, party, page: 1 });
      expect(page.bills.total).toBe(0);
      expect(page.chartCounts).toEqual([]);
    }
  });

  test("counts the bills it leaves out because the sponsor's party is not recorded", async () => {
    const law = { stage: "law" } as const;
    // Joined a party only after this Congress, as far as the record says.
    await addMember(db, "N2", { parties: [democrat(2027)] });
    await addMember(db, "O1", {
      parties: [
        { abbreviation: "ID", name: "Independent Democrat", startYear: 2019 },
      ],
    });
    await addBill(db, "hr", 1, { ...law, sponsorBioguideId: "D1" });
    await addBill(db, "hr", 2, { ...law, sponsorBioguideId: "N1" });
    await addBill(db, "hr", 3, { sponsorBioguideId: "N2" });
    await addBill(db, "s", 4, { ...law, sponsorBioguideId: "N1" });
    // The party of the sponsors of these is another one, and the last has no sponsor yet.
    await addBill(db, "hr", 5, { ...law, sponsorBioguideId: "R1" });
    await addBill(db, "hr", 6, { ...law, sponsorBioguideId: "O1" });
    await addBill(db, "hr", 7, listedOnly);
    const unrecorded = async (
      filters: Partial<Parameters<typeof billsListPage>[1]>,
    ) =>
      (await billsListPage(db, { congress: 119, page: 1, ...filters }))
        .unrecorded;
    expect(await unrecorded({ party: "D" })).toBe(3);
    expect(await unrecorded({ party: "I" })).toBe(3);
    expect(await unrecorded({ party: "D", type: "hr" })).toBe(2);
    expect(await unrecorded({ party: "D", type: "hr", stage: "law" })).toBe(1);
    // Loaded without a sponsor.
    await addBill(db, "hr", 8, law);
    expect(await unrecorded({ party: "D", type: "hr", stage: "law" })).toBe(2);
    expect(await unrecorded({ party: "D", stage: "not-loaded" })).toBe(0);
    // Without the filter the list has them all.
    expect(await unrecorded({})).toBe(0);
    const { otherParty } = await billsListPage(db, {
      congress: 119,
      party: "D",
      page: 1,
    });
    expect(otherParty).toBe(1);
  });

  test.each([undefined, ...billEvents])(
    "the lists of the parties and what their sentences count are the whole list, by event %s",
    async (event) => {
      const party = (abbreviation: string, name: string) => ({
        parties: [{ abbreviation, name, startYear: 2013 }],
      });
      await addMember(db, "I1", party("I", "Independent"));
      await addMember(db, "O1", party("ID", "Independent Democrat"));
      await addMember(db, "O2", party("RE", "Reform"));
      const inWindow = "2026-12-01";
      const dated = {
        milestonesVersion: 1,
        introducedDate: inWindow,
        passedHouseOn: inWindow,
        becameLawOn: inWindow,
        failedSenateOn: inWindow,
        actionDays: [inWindow],
      };
      let number = 0;
      for (const sponsorBioguideId of [
        "D1",
        "I1",
        "R1",
        "N1",
        null,
        "O1",
        "O2",
      ]) {
        // With current dates, with dates of older rules, and a reserved number.
        for (const fields of [
          dated,
          { ...dated, milestonesVersion: 0 },
          reserved,
        ]) {
          number += 1;
          await addBill(db, "hr", number, { ...fields, sponsorBioguideId });
        }
      }
      await addBill(db, "hr", 100, { ...listedOnly, introducedDate: inWindow });
      await addBill(db, "hr", 101, { ...reserved, ...listedOnly });

      const list = {
        congress: 119,
        page: 1,
        window: event && { event, from: "2026-11-16", to: "2026-12-15" },
      };
      const all = await billsListPage(db, list);
      const pages = await Promise.all(
        partyLetters.map((letter) =>
          billsListPage(db, { ...list, party: letter }),
        ),
      );
      const [first] = pages;
      if (!first) throw new Error("no page");
      const waiting =
        first.loadingCounts.find(({ stage }) => stage === "not-loaded")
          ?.count ?? 0;
      // The two bills that wait are in the sentence on dates of every party, unless the event
      // goes by a date they have.
      const undatedWaiting = event && event !== "introduced" ? 2 : 0;
      const sum = (count: (page: (typeof pages)[number]) => number) =>
        pages.reduce((total, page) => total + count(page), 0);
      expect(
        sum(({ bills }) => bills.total) +
          sum(({ undated }) => undated - undatedWaiting) +
          undatedWaiting +
          waiting +
          first.unrecorded +
          first.otherParty,
      ).toBe(all.bills.total + all.undated);
      // The same for every party, and never empty here.
      for (const { unrecorded, otherParty } of pages) {
        expect(unrecorded).toBe(first.unrecorded);
        expect(otherParty).toBe(first.otherParty);
      }
      expect(first.unrecorded).toBeGreaterThan(0);
      expect(first.otherParty).toBe(first.unrecorded);
    },
  );

  test("a loaded bill without current dates or a known party is only in the sentence on parties", async () => {
    const passed = {
      stage: "passed-house",
      passedHouseOn: "2026-12-01",
    } as const;
    const old = { ...passed, milestonesVersion: 0 };
    await addBill(db, "hr", 1, old);
    await addBill(db, "hr", 2, { ...old, sponsorBioguideId: "N1" });
    await addBill(db, "hr", 3, { ...passed, milestonesVersion: 1 });
    // Its date is current and before the window.
    await addBill(db, "hr", 4, {
      ...passed,
      milestonesVersion: 1,
      passedHouseOn: "2026-11-01",
    });
    const window = {
      event: "passed",
      from: "2026-11-16",
      to: "2026-12-15",
    } as const;
    const list = { congress: 119, window, party: "D", page: 1 } as const;
    expect(await billsListPage(db, list)).toMatchObject({
      undated: 0,
      unrecorded: 3,
    });
  });

  test("counts the bills without dates that could be the party's", async () => {
    const window = {
      event: "passed",
      from: "2026-11-16",
      to: "2026-12-15",
    } as const;
    await addBill(db, "hr", 1, { sponsorBioguideId: "D1" });
    await addBill(db, "hr", 2, { sponsorBioguideId: "R1" });
    await addBill(db, "hr", 3, listedOnly);
    const list = { congress: 119, window, party: "D", page: 1 } as const;
    expect((await billsListPage(db, list)).undated).toBe(2);
  });
});
