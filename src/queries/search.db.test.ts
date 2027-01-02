import { afterAll, beforeEach, describe, expect, test } from "vitest";
import {
  addBill,
  addMember,
  billRow,
  democrat,
  reserved,
} from "../../test/db/rows";
import { createDb } from "../db/client";
import { bills, ingestRuns } from "../db/schema";
import { searchPage } from "./search";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

const inThe119th = new Date("2026-12-15T12:00:00Z");
const inThe120th = new Date("2027-01-03T17:00:00Z");

beforeEach(async () => {
  await db.execute("truncate table members, bills, ingest_runs cascade");
});

afterAll(close);

const search = (q: string, now = inThe119th, congress = 119) =>
  searchPage(db, { q, congress, now });

const nothing = {
  bill: null,
  bills: [],
  billTotal: 0,
  members: [],
  memberTotal: 0,
};

describe("a bill's number", () => {
  test("gives that bill alone, whatever else matches the words", async () => {
    await addBill(db, "hr", 1, { title: "The hr 1 Act" });
    await addBill(db, "hr", 2, { title: "To amend hr 1" });
    await addBill(db, "hr", 1, { congress: 120 });
    await addMember(db, "M1", {
      directOrderName: "Chris 1",
      terms: [{ chamber: "house" }],
    });
    expect(await search("amend hr 1")).toMatchObject({ billTotal: 1 });
    expect(await search("chris 1")).toMatchObject({ memberTotal: 1 });
    for (const q of ["H.R. 1", "hr 1"]) {
      const found = await search(q);
      expect(found, q).toMatchObject({ ...nothing, bill: { number: 1 } });
      expect(found.bill, q).toMatchObject({
        congress: 119,
        type: "hr",
        displayStage: "in-committee",
        pending: false,
      });
    }
  });

  test("of a bill that is not stored is searched for like any words", async () => {
    await addBill(db, "s", 1, { title: "A rule named HR 77" });
    const found = await search("hr 77");
    expect(found.bill).toBeNull();
    expect(found.bills).toHaveLength(1);
    expect(await search("hr 999999")).toMatchObject(nothing);
  });
});

describe("titles", () => {
  test("match on every word, in any order and case, in the Congress asked for", async () => {
    await addBill(db, "hr", 1, { title: "Clean Water Act" });
    await addBill(db, "hr", 2, { title: "Clean Air Act" });
    await addBill(db, "hr", 3, { title: "Clean Water Act", congress: 120 });
    const found = await search("WATER clean");
    expect(found.bills.map(({ number }) => number)).toEqual([1]);
    expect(found.billTotal).toBe(1);
  });

  test("come with the newest action first, 20 of them, with the total", async () => {
    await db.insert(bills).values(
      Array.from({ length: 21 }, (_, index) =>
        billRow("hr", index + 1, {
          title: "Clean Water Act",
          latestActionDate: `2025-06-${String(index + 1).padStart(2, "0")}`,
        }),
      ),
    );
    await addBill(db, "hr", 30, { ...reserved, title: "Clean Water Act" });
    const { bills: found, billTotal } = await search("water");
    expect(found.map(({ number }) => number)).toEqual(
      Array.from({ length: 20 }, (_, index) => 21 - index),
    );
    expect(billTotal).toBe(22);
  });

  test("are compared with %, _, and \\ as the characters they are", async () => {
    await addBill(db, "hr", 1, { title: "A 50% cut" });
    await addBill(db, "hr", 2, { title: "A 500 cut" });
    await addBill(db, "hr", 3, { title: "snake_case" });
    await addBill(db, "hr", 4, { title: "snakes case" });
    await addBill(db, "hr", 5, { title: "back\\slash" });
    const numbers = async (q: string) =>
      (await search(q)).bills.map(({ number }) => number);
    expect(await numbers("50%")).toEqual([1]);
    expect(await numbers("%")).toEqual([1]);
    expect(await numbers("snake_")).toEqual([3]);
    expect(await numbers("_")).toEqual([3]);
    expect(await numbers("\\")).toEqual([5]);
    expect(await numbers("k\\s")).toEqual([5]);
  });

  test("match whichever apostrophe is typed", async () => {
    await addBill(db, "hr", 1, { title: "Veterans' Care Act" });
    await addBill(db, "hr", 2, { title: "Veterans’ Care Act" });
    for (const q of ["veterans' care", "veterans’ care"]) {
      expect((await search(q)).billTotal, q).toBe(2);
    }
  });

  test("match an apostrophe only with an apostrophe", async () => {
    await addBill(db, "hr", 1, { title: "Veterans' Care Act" });
    await addBill(db, "hr", 2, { title: "Veterans’ Care Act" });
    await addBill(db, "hr", 3, { title: "Department of Veterans Affairs" });
    for (const q of ["'", "’", "‘", "veterans'", "veterans’"]) {
      const { bills: found } = await search(q);
      expect(
        found.map(({ number }) => number),
        q,
      ).toEqual([1, 2]);
    }
    expect((await search("veterans")).billTotal).toBe(3);
  });

  test("are not searched for the words after the eighth", async () => {
    await addBill(db, "hr", 1, { title: "a b c d e f g h" });
    expect((await search("a b c d e f g h zebra")).billTotal).toBe(1);
  });
});

describe("members", () => {
  test("match on first and last name in either order, and are described like a list's", async () => {
    await addMember(db, "M1", {
      firstName: "Jodey",
      lastName: "Arrington",
      directOrderName: "Jodey C. Arrington",
      invertedOrderName: "Arrington, Jodey C.",
      terms: [{ chamber: "house", stateCode: "TX", district: 19 }],
      parties: [democrat(2017)],
    });
    await addMember(db, "M2", {
      firstName: "Jodey",
      lastName: "Smith",
      terms: [{ chamber: "senate" }],
    });
    for (const q of [
      "jodey arrington",
      "ARRINGTON jodey",
      "Arrington, Jodey",
      "arring",
    ]) {
      const { members, memberTotal } = await search(q);
      expect(memberTotal, q).toBe(1);
      expect(members, q).toEqual([
        {
          bioguideId: "M1",
          lastName: "Arrington",
          name: "Jodey C. Arrington",
          title: "Representative",
          chamber: "house",
          stateCode: "TX",
          seat: "Texas, 19th district",
          party: { letter: "D", name: "Democrat" },
          currentMember: true,
          serving: true,
          updateWaiting: false,
          congress: 119,
        },
      ]);
    }
  });

  test("match with and without the accents of a name", async () => {
    await addMember(db, "M1", {
      firstName: "Linda",
      lastName: "Sánchez",
      directOrderName: "Linda T. Sánchez",
      invertedOrderName: "Sánchez, Linda T.",
      terms: [{ chamber: "house" }],
    });
    for (const q of ["sanchez", "SÁNCHEZ", "sa\u0301nchez"]) {
      expect((await search(q)).memberTotal, q).toBe(1);
    }
  });

  test("match an apostrophe of either style, and only that", async () => {
    for (const [id, lastName] of [
      ["M1", "O'Brien"],
      ["M2", "O’Brien"],
      ["M3", "Obrien"],
    ] as const) {
      await addMember(db, id, {
        lastName,
        directOrderName: `Pat ${lastName}`,
        invertedOrderName: `${lastName}, Pat`,
        terms: [{ chamber: "house" }],
      });
    }
    for (const q of ["'", "o'brien", "O’BRIEN"]) {
      const { members } = await search(q);
      expect(members.map(({ bioguideId }) => bioguideId).toSorted(), q).toEqual(
        ["M1", "M2"],
      );
    }
  });

  test("are not matched by a word that is only an accent", async () => {
    await addBill(db, "hr", 1);
    await addMember(db, "M1", { terms: [{ chamber: "house" }] });
    expect(await search("\u0301")).toMatchObject(nothing);
    expect(await search("\u0301 \u0300")).toMatchObject(nothing);
    // Beside another word it is left out.
    expect((await search("pat \u0301")).memberTotal).toBe(1);
  });

  test("come by last name, 20 of them, with the total", async () => {
    for (let index = 21; index >= 1; index -= 1) {
      const id = `M${String(index).padStart(2, "0")}`;
      await addMember(db, id, { terms: [{ chamber: "house" }] });
    }
    const { members, memberTotal } = await search("pat");
    expect(members).toHaveLength(20);
    expect(members[0]?.bioguideId).toBe("M01");
    expect(members[19]?.bioguideId).toBe("M20");
    expect(memberTotal).toBe(21);
  });

  test("are those a members list can show, as of their newest Congress that has started", async () => {
    // Only listed, so no list has them.
    await addMember(db, "M1");
    await addMember(db, "M2", { terms: [{ chamber: "house" }] });
    await addMember(db, "M3", {
      terms: [
        { chamber: "house" },
        { chamber: "senate", congress: 120, startYear: 2027 },
      ],
    });
    const shown = async (now: Date) =>
      (await search("pat", now, 120)).members.map(
        ({ bioguideId, congress, chamber }) => [bioguideId, congress, chamber],
      );
    expect(await shown(inThe119th)).toEqual([
      ["M2", 119, "house"],
      ["M3", 119, "house"],
    ]);
    expect(await shown(inThe120th)).toEqual([
      ["M2", 119, "house"],
      ["M3", 120, "senate"],
    ]);
  });
});

test.each(["", "  ", "\0", "\u200b \u0007"])(
  "the empty query %j finds nothing",
  async (q) => {
    await addBill(db, "hr", 1);
    expect(await search(q)).toEqual({ ...nothing, lastUpdated: null });
  },
);

test.each(["wa\0ter", "\ud800", "'; drop table bills; --", "%'", "😀", "\\"])(
  "the odd query %j does not fail",
  async (q) => {
    await addBill(db, "hr", 1, { title: "Clean Air Act" });
    expect(await search(q)).toMatchObject(nothing);
  },
);

test("a Congress that no row can have finds no bills", async () => {
  await addBill(db, "hr", 1);
  expect(await search("title", inThe119th, 2 ** 31)).toMatchObject(nothing);
  expect((await search("hr 1", inThe119th, 1.5)).bill).toBeNull();
});

test("the time of the last update is that of what was searched", async () => {
  const older = new Date("2026-12-01T00:00:00Z");
  const newer = new Date("2026-12-02T00:00:00Z");
  await db.insert(ingestRuns).values(
    [
      { source: "members", finishedAt: older },
      { source: "bills", finishedAt: newer },
    ].map((run) => ({
      ...run,
      status: "succeeded" as const,
      startedAt: older,
    })),
  );
  expect((await search("x")).lastUpdated).toEqual(older);
  // The page of a named bill shows no members.
  await addBill(db, "hr", 1);
  expect((await search("hr 1")).lastUpdated).toEqual(newer);
});
