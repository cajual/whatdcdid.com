import { afterAll, beforeEach, describe, expect, test } from "vitest";
import {
  addBill,
  addMember,
  democrat,
  listedOnly,
  republican,
  reserved,
} from "../../test/db/rows";
import { createDb } from "../db/client";
import { billCosponsors, billStages, billTypes } from "../db/schema";
import { billsListPage } from "./bills";
import { partyBillsPage } from "./party-bills";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

beforeEach(async () => {
  await db.execute("truncate table members, bills, ingest_runs cascade");
  await addMember(db, "D1", { parties: [democrat(2019)] });
  await addMember(db, "D2", { parties: [democrat(2021)] });
  await addMember(db, "R1", { parties: [republican(2019)] });
  await addMember(db, "I1", {
    parties: [{ abbreviation: "I", name: "Independent", startYear: 2013 }],
  });
  await addMember(db, "N1");
});

afterAll(close);

const by = (sponsorBioguideId: string) => ({ sponsorBioguideId });

async function cosponsor(
  billId: number,
  ...people: (string | { id: string; withdrawnDate: string })[]
) {
  await db.insert(billCosponsors).values(
    people.map((person, position) => ({
      billId,
      position,
      bioguideId: typeof person === "string" ? person : person.id,
      sponsorshipDate: "2025-02-01",
      isOriginalCosponsor: false,
      withdrawnDate: typeof person === "string" ? null : person.withdrawnDate,
    })),
  );
}

describe("the bills by the sponsor's party", () => {
  test("the parts add up to the total of the bills list, for every type and without one", async () => {
    let number = 0;
    for (const type of billTypes) {
      for (const fields of [
        by("D1"),
        by("D2"),
        by("R1"),
        by("I1"),
        by("N1"),
        {},
        listedOnly,
        { ...reserved, ...by("R1") },
        { ...reserved, ...listedOnly },
        // A reserved number that has been used since it was loaded.
        {
          ...reserved,
          ...by("D1"),
          latestActionDate: "2025-07-01",
          needsDetail: true,
        },
      ]) {
        number += 1;
        await addBill(db, type, number, fields);
      }
    }
    await addBill(db, "hr", 900, { ...by("D1"), congress: 120 });

    for (const type of [undefined, ...billTypes]) {
      const { rows, reservedNumbers } = await partyBillsPage(db, {
        congress: 119,
        type,
      });
      const list = await billsListPage(db, { congress: 119, type, page: 1 });
      const times = type ? 1 : billTypes.length;
      expect(rows.map(({ party, introduced }) => [party, introduced])).toEqual([
        ["Democrat", 3 * times],
        ["Independent", times],
        ["Republican", times],
        // Without a party, without a sponsor, and not loaded.
        [null, 3 * times],
      ]);
      expect(reservedNumbers).toBe(2 * times);
      expect(
        rows.reduce((sum, { introduced }) => sum + introduced, reservedNumbers),
      ).toBe(list.bills.total);
      // One of the last row is not loaded, so nothing says how far it got.
      expect(rows.at(-1)?.loaded).toBe(2 * times);
    }
  });

  test("the party is the one the sponsor had in that Congress", async () => {
    await addMember(db, "X1", { parties: [republican(2027), democrat(2019)] });
    await addBill(db, "hr", 1, by("X1"));
    await addBill(db, "hr", 1, { ...by("X1"), congress: 120 });
    const partyIn = async (congress: number) =>
      (await partyBillsPage(db, { congress })).rows.map(({ party }) => party);
    expect(await partyIn(119)).toEqual(["Democrat"]);
    expect(await partyIn(120)).toEqual(["Republican"]);
  });

  test("a Congress without bills, and one that cannot be stored", async () => {
    for (const congress of [120, 0, 1.5, 2_147_483_648]) {
      expect(await partyBillsPage(db, { congress })).toMatchObject({
        rows: [],
        counts: [],
        reservedNumbers: 0,
      });
    }
  });
});

describe("the steps", () => {
  const reachedBy = async (
    type: (typeof billTypes)[number],
    fields: Parameters<typeof addBill>[3],
  ) => {
    await db.execute("truncate table bills cascade");
    await addBill(db, type, 1, { ...by("D1"), ...fields });
    const { rows } = await partyBillsPage(db, { congress: 119 });
    const { introduced, ...further } = rows[0]?.reached ?? { introduced: 0 };
    expect(introduced).toBe(1);
    return Object.values(further).reduce((sum, count) => sum + count, 0);
  };

  // How many steps after the introduction a House bill at the stage has reached.
  const expected: Record<(typeof billStages)[number], number> = {
    introduced: 0,
    "in-committee": 0,
    "passed-house": 1,
    "passed-senate": 1,
    "failed-house": 0,
    "failed-senate": 0,
    "chambers-disagree": 1,
    "passed-both": 2,
    "to-president": 3,
    law: 4,
    vetoed: 3,
    "veto-overridden": 4,
    "pocket-vetoed": 3,
    "sent-to-states": 2,
    "agreed-to": 1,
    died: 0,
  };

  test("each stage counts for the steps up to it", async () => {
    for (const stage of billStages) {
      expect(await reachedBy("hr", { stage }), stage).toBe(expected[stage]);
    }
    expect(await reachedBy("hr", { stage: null })).toBe(0);
  });

  test("a resolution agreed to has passed one chamber, or both if it is concurrent", async () => {
    expect(await reachedBy("hres", { stage: "agreed-to" })).toBe(1);
    expect(await reachedBy("sconres", { stage: "agreed-to" })).toBe(2);
  });

  test("a passage counts although the stage no longer shows it", async () => {
    const passed = { milestonesVersion: 1, passedHouseOn: "2025-03-01" };
    for (const stage of ["died", "failed-senate", null] as const) {
      expect(await reachedBy("hr", { ...passed, stage }), String(stage)).toBe(
        1,
      );
    }
    expect(
      await reachedBy("s", {
        milestonesVersion: 1,
        passedSenateOn: "2025-03-01",
        stage: "died",
      }),
    ).toBe(1);
    // A date from older rules is not used, as on the home page.
    expect(
      await reachedBy("hr", { ...passed, milestonesVersion: 0, stage: "died" }),
    ).toBe(0);
  });

  test("counts the bills whose passage could be hidden, because their dates are not current", async () => {
    const old = { milestonesVersion: 0, passedHouseOn: "2025-03-01" };
    let number = 0;
    const add = (type: "hr" | "s", fields: Parameters<typeof addBill>[3]) => {
      number += 1;
      return addBill(db, type, number, { ...by("D1"), ...fields });
    };
    for (const stage of [
      "died",
      "failed-house",
      "failed-senate",
      null,
    ] as const) {
      await add("hr", { ...old, stage });
      // Never filled, and filled by the current rules.
      await add("s", { ...by("N1"), stage });
      await add("hr", { ...old, milestonesVersion: 1, stage });
    }
    // The stage of these settles whether a chamber passed them, whatever the dates.
    for (const stage of [
      "introduced",
      "in-committee",
      "passed-house",
      "law",
    ] as const) {
      await add("hr", { ...old, stage });
    }
    await add("hr", { ...old, ...reserved });
    await add("hr", listedOnly);
    const undated = async (type?: "hr" | "s" | "hres") =>
      (await partyBillsPage(db, { congress: 119, type })).undated;
    expect(await undated()).toBe(8);
    expect(await undated("hr")).toBe(4);
    expect(await undated("s")).toBe(4);
    expect(await undated("hres")).toBe(0);
  });

  test("bills in committee are counted by party", async () => {
    await addBill(db, "hr", 1, by("D1"));
    await addBill(db, "hr", 2, { ...by("D1"), stage: "introduced" });
    const { rows } = await partyBillsPage(db, { congress: 119 });
    expect(rows).toMatchObject([{ loaded: 2, inCommittee: 1 }]);
  });
});

test("each party's numbers are the totals of the lists limited to it", async () => {
  // The letter of the first is that of the Independents, and of the second the Republicans'.
  await addMember(db, "ID1", {
    parties: [
      { abbreviation: "ID", name: "Independent Democrat", startYear: 2019 },
    ],
  });
  await addMember(db, "RE1", {
    parties: [{ abbreviation: "RE", name: "Reform", startYear: 2019 }],
  });
  const sponsors = ["D1", "D2", "I1", "R1", "N1", "ID1", "RE1"];
  let number = 0;
  for (const type of ["hr", "s"] as const) {
    for (const [index, sponsor] of sponsors.entries()) {
      // A different number of laws for each sponsor.
      for (let law = 0; law <= index; law += 1) {
        number += 1;
        await addBill(db, type, number, {
          ...by(sponsor),
          stage: law % 2 ? "veto-overridden" : "law",
        });
      }
      number += 1;
      await addBill(db, type, number, by(sponsor));
      number += 1;
      await addBill(db, type, number, { ...reserved, ...by(sponsor) });
    }
  }
  for (const type of [undefined, "hr", "s"] as const) {
    const { rows } = await partyBillsPage(db, { congress: 119, type });
    expect(
      rows.map(({ party, filter, letter }) => [party, filter, letter]),
    ).toEqual([
      ["Democrat", "D", "D"],
      ["Independent", "I", "I"],
      ["Independent Democrat", null, null],
      ["Reform", null, null],
      ["Republican", "R", "R"],
      [null, null, null],
    ]);
    for (const { filter, introduced, reached } of rows) {
      if (filter === null) continue;
      const list = { congress: 119, type, party: filter, page: 1 };
      const all = await billsListPage(db, list);
      const laws = await billsListPage(db, { ...list, stage: "became-law" });
      const reservedNumbers = (filter === "D" ? 2 : 1) * (type ? 1 : 2);
      expect(all.bills.total, `${type} ${filter}`).toBe(
        introduced + reservedNumbers,
      );
      expect(laws.bills.total, `${type} ${filter}`).toBe(reached.law);
    }
  }
});

test("the row without a party has the loaded bills that a list by party leaves out", async () => {
  // Without a sponsor, and with one whose party is not known.
  await addBill(db, "hr", 1);
  await addBill(db, "hr", 2, by("N1"));
  await addBill(db, "hr", 3, by("D1"));
  await addBill(db, "hr", 4, listedOnly);
  const { rows } = await partyBillsPage(db, { congress: 119 });
  const { unrecorded } = await billsListPage(db, {
    congress: 119,
    party: "D",
    page: 1,
  });
  expect(rows.at(-1)).toMatchObject({ party: null, introduced: 3, loaded: 2 });
  expect(unrecorded).toBe(2);
});

test("a cosponsor from another party counts a bill once, unless they withdrew or have no party", async () => {
  await cosponsor(await addBill(db, "hr", 1, by("D1")), "R1", "I1", "D2");
  await cosponsor(await addBill(db, "hr", 2, by("D1")), "D2");
  await cosponsor(await addBill(db, "hr", 3, by("D1")), "N1");
  await cosponsor(await addBill(db, "hr", 4, by("D1")), {
    id: "R1",
    withdrawnDate: "2025-03-01",
  });
  await cosponsor(await addBill(db, "hr", 5, by("I1")), "D1");
  // Nothing says that the sponsor's party is another one.
  await cosponsor(await addBill(db, "hr", 6, by("N1")), "D1");
  await cosponsor(await addBill(db, "s", 7, by("R1")), "D1");
  await addBill(db, "hr", 8, by("R1"));

  const crossed = async (type?: "hr") =>
    (await partyBillsPage(db, { congress: 119, type })).rows.map(
      ({ party, loaded, crossParty }) => [party, crossParty, loaded],
    );
  expect(await crossed()).toEqual([
    ["Democrat", 1, 4],
    ["Independent", 1, 1],
    ["Republican", 1, 2],
    [null, 0, 1],
  ]);
  expect(await crossed("hr")).toContainEqual(["Republican", 0, 1]);
});
