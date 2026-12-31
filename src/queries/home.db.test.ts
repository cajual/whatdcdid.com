import { afterAll, beforeEach, expect, test } from "vitest";
import { addBill, listedOnly, reserved } from "../../test/db/rows";
import { createDb } from "../db/client";
import { ingestRuns } from "../db/schema";
import { homeFigures } from "../lib/home";
import { billsListPage, listBills, type StageFilter } from "./bills";
import { homePage, recentActivity } from "./home";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

beforeEach(async () => {
  await db.execute("truncate table bills, ingest_runs cascade");
});

afterAll(close);

test("the newest actions of one Congress, without reserved numbers", async () => {
  await addBill(db, "hr", 1, reserved);
  await addBill(db, "hr", 2, { latestActionDate: "2025-06-03" });
  await addBill(db, "hr", 3, {
    latestActionDate: "2025-06-05",
    latestActionText: null,
  });
  await addBill(db, "hr", 4, {
    ...listedOnly,
    latestActionDate: "2025-06-04",
  });
  await addBill(db, "hr", 5, {
    congress: 120,
    latestActionDate: "2027-01-04",
  });

  const activity = await recentActivity(db, { congress: 119, limit: 10 });
  expect(activity).toEqual([
    {
      congress: 119,
      type: "hr",
      number: 3,
      title: "Title of hr 3",
      latestActionDate: "2025-06-05",
      latestActionText: null,
      displayStage: "in-committee",
      pending: false,
    },
    expect.objectContaining({
      number: 4,
      displayStage: "not-loaded",
      pending: true,
    }),
    expect.objectContaining({
      number: 2,
      latestActionText: "Referred to a committee.",
    }),
  ]);
  expect(await recentActivity(db, { congress: 119, limit: 2 })).toEqual(
    activity.slice(0, 2),
  );
});

test("breaks a tie on the date by type, then number", async () => {
  await addBill(db, "s", 1);
  await addBill(db, "hr", 10);
  await addBill(db, "hr", 9);
  const read = async () =>
    (await recentActivity(db, { congress: 119, limit: 10 })).map(
      ({ type, number }) => `${type} ${number}`,
    );
  expect(await read()).toEqual(["hr 9", "hr 10", "s 1"]);
  expect(await read()).toEqual(["hr 9", "hr 10", "s 1"]);
});

test.each([2_147_483_648, 119.5, 0, -1, Number.NaN])(
  "nothing for a Congress of %s",
  async (congress) => {
    await addBill(db, "hr", 1);
    expect(await recentActivity(db, { congress, limit: 10 })).toEqual([]);
  },
);

/** Reads the home page's figures, and checks each against the list its link opens. */
async function checkedFigures(congress: number): Promise<number[]> {
  const { counts } = await homePage(db, congress);
  const figures = homeFigures(congress, counts);
  for (const { count, href } of figures) {
    const { searchParams } = new URL(href, "https://example.test");
    const stage = (searchParams.get("stage") ?? undefined) as
      | StageFilter
      | undefined;
    const list = { congress: Number(searchParams.get("congress")), stage };
    expect((await listBills(db, { ...list, page: 1 })).total, href).toBe(count);
  }
  return figures.map(({ count }) => count);
}

test("each figure on the home page is the total of the list its link opens", async () => {
  await addBill(db, "hr", 1, reserved);
  await addBill(db, "hr", 2, listedOnly);
  await addBill(db, "hr", 3, { stage: "law" });
  await addBill(db, "s", 4, { stage: "veto-overridden" });
  await addBill(db, "hr", 5, { stage: "passed-house" });
  await addBill(db, "hconres", 6, { stage: "passed-house", needsDetail: true });
  await addBill(db, "s", 7, { stage: "passed-senate" });
  await addBill(db, "s", 8, { congress: 120, stage: "law" });
  expect(await checkedFigures(119)).toEqual([7, 2, 2, 1]);
});

test("so is each figure of a Congress that has ended", async () => {
  await addBill(db, "hr", 1, { stage: "died" });
  await addBill(db, "s", 2, { stage: "died" });
  // A reserved number that nobody used has no stage, whatever is stored.
  await addBill(db, "hr", 3, { ...reserved, stage: "died" });
  await addBill(db, "hr", 4, { stage: "law" });
  await addBill(db, "hr", 5, { stage: "passed-house", needsDetail: true });
  await addBill(db, "hr", 6, { congress: 120, stage: "passed-house" });
  expect(await checkedFigures(119)).toEqual([5, 1, 2]);
  expect(await checkedFigures(120)).toEqual([1, 0, 1, 0]);
});

test("the home page lists the bills with the 30 newest actions", async () => {
  for (let number = 1; number <= 31; number += 1) {
    const day = String(number).padStart(2, "0");
    await addBill(db, "hr", number, { latestActionDate: `2025-07-${day}` });
  }
  const { activity } = await homePage(db, 119);
  expect(activity).toHaveLength(30);
  expect(activity[0]?.number).toBe(31);
  expect(activity.at(-1)?.number).toBe(2);
});

test.each([
  ["has never succeeded", null],
  ["last succeeded earlier", new Date("2026-12-01T00:00:00Z")],
])(
  "the home page is as fresh as the bills list when the members source %s",
  async (_, membersAt) => {
    const billsAt = new Date("2026-12-02T00:00:00Z");
    const run = (source: string, at: Date) => ({
      source,
      status: "succeeded" as const,
      startedAt: at,
      finishedAt: at,
    });
    await db
      .insert(ingestRuns)
      .values([
        run("bills", billsAt),
        ...(membersAt ? [run("members", membersAt)] : []),
      ]);
    const list = await billsListPage(db, { congress: 119, page: 1 });
    expect(list.updated).toEqual(billsAt);
    expect((await homePage(db, 119)).updated).toEqual(list.updated);
  },
);
