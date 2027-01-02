import { afterAll, beforeEach, describe, expect, test } from "vitest";
import {
  addBill,
  addMember,
  billRow,
  democrat,
  republican,
  reserved,
} from "../../test/db/rows";
import { createDb } from "../db/client";
import { billCosponsors, bills } from "../db/schema";
import {
  getMember,
  listMembers,
  listSponsored,
  membersListPage,
} from "./members";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

beforeEach(async () => {
  await db.execute("truncate table members, bills cascade");
});

afterAll(close);

// Postgres rejects a NUL character in any text.
const notAnId = ["\0", "M1\0", "M-1", "", "M".repeat(21)];

const ids = (rows: { bioguideId: string }[]) =>
  rows.map(({ bioguideId }) => bioguideId);

describe("listMembers", () => {
  test("by last name, then first name, with title, party, and seat", async () => {
    await addMember(db, "M1", {
      lastName: "Young",
      terms: [{ chamber: "senate", stateCode: "IN" }],
      parties: [republican(2011)],
    });
    await addMember(db, "M2", {
      firstName: "Zoe",
      lastName: "Adams",
      directOrderName: "Zoe Adams",
      terms: [
        {
          chamber: "house",
          memberType: "Delegate",
          stateCode: "DC",
        },
      ],
      parties: [democrat(2015)],
      currentMember: false,
    });
    await addMember(db, "M3", {
      firstName: "Al",
      lastName: "Adams",
      terms: [{ chamber: "house", stateCode: "NC", district: 12 }],
    });

    const list = await listMembers(db, { congress: 119 });
    expect(ids(list)).toEqual(["M3", "M2", "M1"]);
    expect(list[1]).toEqual({
      bioguideId: "M2",
      name: "Zoe Adams",
      lastName: "Adams",
      party: { letter: "D", name: "Democrat" },
      title: "Delegate",
      chamber: "house",
      stateCode: "DC",
      seat: "District of Columbia",
      currentMember: false,
      serving: false,
      updateWaiting: false,
    });
    expect(list[0]).toMatchObject({
      party: null,
      seat: "North Carolina, 12th district",
      serving: true,
    });
  });

  test("two members of one name are always in the same order", async () => {
    const same = { lastName: "Lee", terms: [{ chamber: "house" as const }] };
    await addMember(db, "M2", same);
    await addMember(db, "M1", same);
    expect(ids(await listMembers(db, { congress: 119 }))).toEqual(["M1", "M2"]);
  });

  test("filters by chamber and state, alone and together", async () => {
    await addMember(db, "M1", {
      terms: [{ chamber: "house", stateCode: "TX" }],
    });
    await addMember(db, "M2", {
      terms: [{ chamber: "senate", stateCode: "TX" }],
    });
    await addMember(db, "M3", {
      terms: [{ chamber: "senate", stateCode: "OK" }],
    });
    const listed = async (
      filter: Omit<Parameters<typeof listMembers>[1], "congress">,
    ) => ids(await listMembers(db, { congress: 119, ...filter }));
    expect(await listed({ chamber: "senate" })).toEqual(["M2", "M3"]);
    expect(await listed({ state: "TX" })).toEqual(["M1", "M2"]);
    expect(await listed({ chamber: "senate", state: "TX" })).toEqual(["M2"]);
  });

  test("leaves out a member with no term in the Congress", async () => {
    await addMember(db, "M1", { parties: [democrat(2019)] });
    await addMember(db, "M2", { terms: [{ chamber: "house", congress: 120 }] });
    expect(await listMembers(db, { congress: 119 })).toEqual([]);
  });

  test("a member is as they were in the Congress asked for", async () => {
    await addMember(db, "M1", {
      terms: [
        { chamber: "house", district: 1 },
        { chamber: "senate", congress: 120, startYear: 2027 },
      ],
      parties: [democrat(2019), republican(2027)],
    });
    expect(
      await listMembers(db, { congress: 119, chamber: "house" }),
    ).toMatchObject([
      {
        title: "Representative",
        seat: "Oklahoma, 1st district",
        party: { letter: "D" },
      },
    ]);
    expect(await listMembers(db, { congress: 119, chamber: "senate" })).toEqual(
      [],
    );
    expect(
      await listMembers(db, { congress: 120, chamber: "senate" }),
    ).toMatchObject([
      { title: "Senator", seat: "Oklahoma", party: { letter: "R" } },
    ]);
    expect(await listMembers(db, { congress: 120, chamber: "house" })).toEqual(
      [],
    );
  });

  test("a party history given newest first reads the same", async () => {
    await addMember(db, "M1", {
      terms: [{ chamber: "house" }, { chamber: "house", congress: 120 }],
      parties: [republican(2027), democrat(2019)],
    });
    expect(await listMembers(db, { congress: 119 })).toMatchObject([
      { party: { letter: "D" } },
    ]);
    expect(await listMembers(db, { congress: 120 })).toMatchObject([
      { party: { letter: "R" } },
    ]);
  });

  test("two parties that start in one year leave the party unknown", async () => {
    await addMember(db, "M1", {
      terms: [{ chamber: "house" }],
      parties: [republican(2026), democrat(2026)],
    });
    expect(await listMembers(db, { congress: 119 })).toMatchObject([
      { bioguideId: "M1", party: null },
    ]);
  });

  test("terms given newest first are read by their years", async () => {
    await addMember(db, "M1", {
      terms: [
        { chamber: "senate", startYear: 2026 },
        { chamber: "house", startYear: 2025 },
      ],
    });
    expect(await listMembers(db, { congress: 119 })).toMatchObject([
      { title: "Senator", serving: true },
    ]);
    const member = await getMember(db, "M1");
    expect(member?.title).toBe("Senator");
    expect(member?.terms.map(({ title }) => title)).toEqual([
      "Representative",
      "Senator",
    ]);
  });

  test("a member who changed chamber in the year the term began has the open seat", async () => {
    await addMember(db, "M1", {
      terms: [
        { chamber: "senate" },
        { chamber: "house", district: 1, endYear: 2025 },
      ],
    });
    expect(await listMembers(db, { congress: 119 })).toMatchObject([
      { title: "Senator", serving: true },
    ]);
    expect(
      await listMembers(db, { congress: 119, chamber: "house" }),
    ).toMatchObject([{ title: "Representative", serving: false }]);
    const member = await getMember(db, "M1");
    expect(member?.title).toBe("Senator");
    expect(member?.terms.map(({ title }) => title)).toEqual([
      "Representative",
      "Senator",
    ]);
  });

  test.each([null, 2026])(
    "two seats with the same start year and an end year of %s leave the last one unknown",
    async (endYear) => {
      await addMember(db, "M1", {
        terms: [
          { chamber: "senate", endYear },
          { chamber: "house", district: 1, endYear },
        ],
        parties: [republican(2018)],
      });
      const unknown = {
        party: { letter: "R" },
        title: null,
        chamber: null,
        stateCode: null,
        seat: null,
      };
      expect(await listMembers(db, { congress: 119 })).toMatchObject([
        { ...unknown, serving: null },
      ]);
      expect(await getMember(db, "M1")).toMatchObject(unknown);
      // Each chamber's list knows the seat, but not whether it is the last one.
      for (const [chamber, title] of [
        ["house", "Representative"],
        ["senate", "Senator"],
      ] as const) {
        expect(await listMembers(db, { congress: 119, chamber })).toMatchObject(
          [{ title, serving: null }],
        );
      }
      expect(
        await listMembers(db, { congress: 119, state: "OK" }),
      ).toHaveLength(1);
      expect(await listMembers(db, { congress: 119, state: "TX" })).toEqual([]);
    },
  );

  test("a former member with two such seats is not serving", async () => {
    await addMember(db, "M1", {
      terms: [{ chamber: "senate" }, { chamber: "house" }],
      currentMember: false,
    });
    expect(await listMembers(db, { congress: 119 })).toMatchObject([
      { serving: false },
    ]);
  });

  test("one seat recorded twice is that seat", async () => {
    await addMember(db, "M1", {
      terms: [{ chamber: "house" }, { chamber: "house" }],
    });
    expect(await listMembers(db, { congress: 119 })).toMatchObject([
      { title: "Representative", serving: true },
    ]);
  });

  test.each([2_147_483_648, 119.5, 0, -1, Number.NaN])(
    "nothing for a Congress of %s",
    async (congress) => {
      await addMember(db, "M1", { terms: [{ chamber: "house" }] });
      expect(await listMembers(db, { congress })).toEqual([]);
    },
  );

  test.each(["\0", "OK\0", "nonsense", "ZZ", "ok", ""])(
    "nothing for the state or chamber %j",
    async (value) => {
      await addMember(db, "M1", { terms: [{ chamber: "house" }] });
      expect(await listMembers(db, { congress: 119, state: value })).toEqual(
        [],
      );
      expect(
        await listMembers(db, { congress: 119, chamber: value as never }),
      ).toEqual([]);
    },
  );

  test("a member who moved to the Senate in mid-Congress serves only there", async () => {
    await addMember(db, "M1", {
      terms: [
        { chamber: "house", district: 1, endYear: 2026 },
        { chamber: "senate", startYear: 2026 },
      ],
    });
    expect(await listMembers(db, { congress: 119 })).toMatchObject([
      { title: "Senator", serving: true },
    ]);
    expect(
      await listMembers(db, { congress: 119, chamber: "senate" }),
    ).toMatchObject([{ title: "Senator", serving: true }]);
    expect(
      await listMembers(db, { congress: 119, chamber: "house" }),
    ).toMatchObject([
      { title: "Representative", currentMember: true, serving: false },
    ]);
  });
});

const newer = { listUpdateDate: "2026-12-09T00:00:00Z" };
const neverLoaded = {
  firstName: null,
  lastName: null,
  directOrderName: null,
  currentMember: null,
  detailSyncedUpdateDate: null,
};

test("a member not known to be current is neither serving nor gone", async () => {
  await addMember(db, "M1", {
    terms: [{ chamber: "house" }],
    currentMember: null,
  });
  expect(await listMembers(db, { congress: 119 })).toMatchObject([
    { currentMember: null, serving: null },
  ]);
});

const inThe119th = new Date("2027-01-03T16:59:59Z");
const inThe120th = new Date("2027-01-03T17:00:00Z");

describe("membersListPage", () => {
  test("an update can add a term only in the Congress in session", async () => {
    await addMember(db, "M1", { terms: [{ chamber: "house" }], ...newer });
    await addMember(db, "M2", {
      terms: [{ chamber: "house", congress: 120, startYear: 2027 }],
      ...newer,
    });
    const updatesWithoutTerm = async (congress: number, now: Date) =>
      (await membersListPage(db, { congress }, now)).loading.updatesWithoutTerm;
    expect(await updatesWithoutTerm(119, inThe119th)).toBe(1);
    expect(await updatesWithoutTerm(120, inThe119th)).toBe(0);
    // The 119th has ended, so nobody new to the 120th can be missing from it.
    expect(await updatesWithoutTerm(119, inThe120th)).toBe(0);
    expect(await updatesWithoutTerm(120, inThe120th)).toBe(1);
  });

  test("a member never loaded is counted only in the Congress in session", async () => {
    await addMember(db, "M1", { terms: [{ chamber: "house" }] });
    await addMember(db, "M2", neverLoaded);
    const notLoaded = async (congress: number, now: Date) =>
      (await membersListPage(db, { congress }, now)).loading.notLoaded;
    expect(await notLoaded(119, inThe119th)).toBe(1);
    // A new member of the 120th does not make the list of the 119th incomplete.
    expect(await notLoaded(119, inThe120th)).toBe(0);
    expect(await notLoaded(120, inThe120th)).toBe(1);
  });

  test("nothing is waiting when every detail is loaded", async () => {
    await addMember(db, "M1", { terms: [{ chamber: "house" }] });
    const page = await membersListPage(db, { congress: 119 }, inThe119th);
    expect(page.loading).toEqual({ notLoaded: 0, updatesWithoutTerm: 0 });
    expect(page.members).toMatchObject([{ updateWaiting: false }]);
  });

  test("counts who is left out, and marks who may be out of date", async () => {
    await addMember(db, "M1", { terms: [{ chamber: "house" }] });
    await addMember(db, "M2", { terms: [{ chamber: "senate" }], ...newer });
    await addMember(db, "M3", neverLoaded);
    // A failed attempt leaves the dates apart, so it needs no rule of its own.
    await addMember(db, "M4", {
      ...neverLoaded,
      detailFailedAt: new Date("2026-12-01T00:00:00Z"),
    });
    const now = await membersListPage(
      db,
      { congress: 119, state: "TX" },
      inThe119th,
    );
    expect(now.loading).toEqual({ notLoaded: 2, updatesWithoutTerm: 0 });
    expect(now.members).toEqual([]);
    expect(now.byChamber).toMatchObject({
      house: [{ bioguideId: "M1", updateWaiting: false }],
      senate: [{ bioguideId: "M2", updateWaiting: true }],
    });
    // In a new Congress, a member who returned has no term in it until the update is loaded.
    expect(
      await membersListPage(db, { congress: 120 }, inThe120th),
    ).toMatchObject({
      members: [],
      loading: { notLoaded: 2, updatesWithoutTerm: 1 },
    });
  });

  test("the lists are those that listMembers gives", async () => {
    await addMember(db, "M1", {
      terms: [
        { chamber: "house", district: 1, endYear: 2026 },
        { chamber: "senate", startYear: 2026 },
      ],
      parties: [republican(2018)],
    });
    await addMember(db, "M2", {
      terms: [{ chamber: "house", stateCode: "TX" }],
    });
    for (const filter of [
      {},
      { chamber: "house" as const },
      { state: "TX" },
      { state: "" },
      { chamber: "" as never },
    ]) {
      const list = { congress: 119, ...filter };
      const page = await membersListPage(db, list, inThe119th);
      expect(page.members).toEqual(await listMembers(db, list));
      expect(page.byChamber).toEqual({
        house: await listMembers(db, { congress: 119, chamber: "house" }),
        senate: await listMembers(db, { congress: 119, chamber: "senate" }),
      });
    }
    expect(
      (await membersListPage(db, { congress: 2_147_483_648 }, inThe119th))
        .members,
    ).toEqual([]);
  });
});

describe("getMember", () => {
  test.each([
    [{}, "current"],
    [newer, "update-waiting"],
    [neverLoaded, "not-loaded"],
  ])("with the fields %j, the detail is %s", async (fields, detailState) => {
    await addMember(db, "M1", fields);
    expect(await getMember(db, "M1")).toMatchObject({ detailState });
  });

  test("a member as of the newest Congress they have a term in", async () => {
    await addMember(db, "M1", {
      terms: [
        { chamber: "house", district: 1, endYear: 2027 },
        { chamber: "senate", congress: 120, startYear: 2027 },
      ],
      parties: [democrat(2019), republican(2027)],
    });
    await addBill(db, "hr", 1, { sponsorBioguideId: "M1" });
    await addBill(db, "hr", 2, { sponsorBioguideId: "M1", congress: 120 });
    for (const [number, withdrawnDate] of [
      [3, null],
      [4, "2025-03-01"],
    ] as const) {
      await db.insert(billCosponsors).values({
        billId: await addBill(db, "hr", number),
        position: 0,
        bioguideId: "M1",
        sponsorshipDate: "2025-01-03",
        isOriginalCosponsor: true,
        withdrawnDate,
      });
    }

    expect(await getMember(db, "M1")).toEqual({
      bioguideId: "M1",
      name: "Pat M1",
      sourceUrl: "https://bioguide.congress.gov/search/bio/M1",
      detailState: "current",
      currentMember: true,
      party: { letter: "R", name: "Republican" },
      title: "Senator",
      chamber: "senate",
      stateCode: "OK",
      seat: "Oklahoma",
      terms: [
        {
          congress: 119,
          title: "Representative",
          chamber: "house",
          stateCode: "OK",
          seat: "Oklahoma, 1st district",
          startYear: 2025,
          endYear: 2027,
        },
        {
          congress: 120,
          title: "Senator",
          chamber: "senate",
          stateCode: "OK",
          seat: "Oklahoma",
          startYear: 2027,
          endYear: null,
        },
      ],
      partyHistory: [
        { letter: "D", name: "Democrat", startYear: 2019 },
        { letter: "R", name: "Republican", startYear: 2027 },
      ],
      sponsoredCount: 2,
      cosponsoredCount: 1,
    });
  });

  test("a party that starts after the member's last Congress is not theirs yet", async () => {
    await addMember(db, "M1", {
      terms: [{ chamber: "house" }],
      parties: [democrat(2019), republican(2027)],
    });
    expect((await getMember(db, "M1"))?.party?.letter).toBe("D");
  });

  test("a party history given newest first is put oldest first", async () => {
    await addMember(db, "M1", {
      terms: [{ chamber: "house" }],
      parties: [republican(2020), democrat(2019)],
    });
    expect(await getMember(db, "M1")).toMatchObject({
      party: { letter: "R" },
      partyHistory: [{ letter: "D" }, { letter: "R" }],
    });
  });

  test("two parties that start in one year keep their stored order, and neither is current", async () => {
    const parties = [republican(2026), democrat(2026), democrat(2019)];
    // One is placed by a term and the other has none.
    await addMember(db, "M1", { terms: [{ chamber: "house" }], parties });
    await addMember(db, "M2", { parties });
    for (const id of ["M1", "M2"]) {
      expect(await getMember(db, id)).toMatchObject({
        party: null,
        partyHistory: [
          { letter: "D", startYear: 2019 },
          { letter: "R", startYear: 2026 },
          { letter: "D", startYear: 2026 },
        ],
      });
    }
  });

  test("a bill that lists the member twice as a cosponsor counts once", async () => {
    await addMember(db, "M1");
    const billId = await addBill(db, "hr", 1);
    await db.insert(billCosponsors).values(
      [0, 1].map((position) => ({
        billId,
        position,
        bioguideId: "M1",
        sponsorshipDate: "2025-01-03",
        isOriginalCosponsor: false,
      })),
    );
    expect((await getMember(db, "M1"))?.cosponsoredCount).toBe(1);
  });

  test("a member whose detail is not stored", async () => {
    await addMember(db, "M1", {
      invertedOrderName: "Doe, Pat",
      firstName: null,
      lastName: null,
      directOrderName: null,
      currentMember: null,
    });
    expect(await getMember(db, "M1")).toMatchObject({
      name: "Doe, Pat",
      currentMember: null,
      party: null,
      title: null,
      chamber: null,
      stateCode: null,
      seat: null,
      terms: [],
      partyHistory: [],
      sponsoredCount: 0,
      cosponsoredCount: 0,
    });
  });

  test("a member with a party and no term keeps the party", async () => {
    await addMember(db, "M1", { parties: [democrat(2019)] });
    expect(await getMember(db, "M1")).toMatchObject({
      party: { letter: "D" },
      title: null,
    });
  });

  test("null for an unknown ID", async () => {
    await addMember(db, "M1");
    expect(await getMember(db, "M2")).toBeNull();
  });

  test.each(notAnId)("null for %j, which cannot be an ID", async (id) => {
    await addMember(db, "M1");
    expect(await getMember(db, id)).toBeNull();
  });
});

describe("listSponsored", () => {
  test.each([...notAnId, "M2"])("an empty page for %j", async (id) => {
    await addMember(db, "M1");
    await addBill(db, "hr", 1, { sponsorBioguideId: "M1" });
    expect(await listSponsored(db, id, 2)).toEqual({
      items: [],
      total: 0,
      page: 2,
      pages: 0,
    });
  });

  test("newest action first, then newest Congress, type, and number, with a reserved number last", async () => {
    await addMember(db, "M1");
    await addMember(db, "M2");
    const own = { sponsorBioguideId: "M1" };
    await addBill(db, "hr", 1, { ...own, ...reserved });
    await addBill(db, "s", 7, own);
    await addBill(db, "hr", 10, own);
    await addBill(db, "hr", 9, own);
    await addBill(db, "hr", 9, { ...own, congress: 120 });
    await addBill(db, "hr", 11, { ...own, latestActionDate: "2025-06-02" });
    await addBill(db, "hr", 12, { sponsorBioguideId: "M2" });

    const list = await listSponsored(db, "M1", 1);
    expect(
      list.items.map((b) => `${b.congress} ${b.type} ${b.number}`),
    ).toEqual([
      "119 hr 11",
      "120 hr 9",
      "119 hr 9",
      "119 hr 10",
      "119 s 7",
      "119 hr 1",
    ]);
    expect(list).toMatchObject({ total: 6, page: 1, pages: 1 });
    expect(list.items.at(-1)?.displayStage).toBe("no-actions");
    expect(await listSponsored(db, "M1", 1)).toEqual(list);
  });

  test("fifty a page", async () => {
    await addMember(db, "M1");
    await db
      .insert(bills)
      .values(
        Array.from({ length: 51 }, (_, index) =>
          billRow("hr", index + 1, { sponsorBioguideId: "M1" }),
        ),
      );
    const second = await listSponsored(db, "M1", 2);
    expect(second).toMatchObject({ total: 51, page: 2, pages: 2 });
    expect(second.items.map(({ number }) => number)).toEqual([51]);
    expect((await listSponsored(db, "M1", 3)).items).toEqual([]);
    const first = await listSponsored(db, "M1", 1);
    for (const page of [0, -3, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(await listSponsored(db, "M1", page)).toEqual(first);
    }
    expect((await listSponsored(db, "M1", 1e300)).page).toBe(10_000);
  });
});
