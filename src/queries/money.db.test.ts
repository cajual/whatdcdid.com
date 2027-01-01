import { afterAll, beforeEach, expect, test } from "vitest";
import { treasuryRecords } from "../../test/treasury";
import { createDb } from "../db/client";
import { ingestRuns } from "../db/schema";
import { storeTreasury } from "../ingest/sources/treasury";
import { completeYear, purposeBars, yearSoFar } from "../lib/money";
import { sumOf, toCents } from "../treasury/cents";
import { moneyPage } from "./money";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

const now = new Date("2026-12-15T11:30:00Z");

beforeEach(async () => {
  await db.execute(
    "truncate table treasury_debt, treasury_months, treasury_outlays_by_function, ingest_runs",
  );
});

afterAll(close);

const load = (records = treasuryRecords()) =>
  db.transaction((tx) => storeTreasury(tx, records, now));

test("the debt is the newest record, the one a year before, and the last of each year", async () => {
  await load();
  const { debt } = await moneyPage(db);
  expect(debt?.newest).toEqual({
    recordDate: "2026-12-14",
    total: "40813138718473.76",
    heldByPublic: expect.any(String),
    intragovernmental: expect.any(String),
  });
  expect(debt?.previous).toEqual({
    recordDate: "2026-12-11",
    total: "40808018192972.59",
  });
  // December 14, 2025 was a Sunday.
  expect(debt?.yearBefore).toEqual({
    recordDate: "2025-12-12",
    total: "38339541810902.33",
  });
  const points = debt?.byYear ?? [];
  expect(points).toHaveLength(34);
  expect(points[0]?.recordDate).toBe("1993-12-31");
  // Of the last days of a year only one is shown, and of 2026 the newest record.
  expect(points.slice(-2)).toEqual([
    { recordDate: "2025-12-31", total: "38514009184232.72" },
    { recordDate: "2026-12-14", total: "40813138718473.76" },
  ]);
});

test("a record on the same day a year before is the one compared with", async () => {
  const records = treasuryRecords();
  const [day] = records.days;
  if (!day) throw new Error("no day");
  await load({
    ...records,
    days: ["2024-02-28", "2024-02-29", "2025-02-28"].map((recordDate) => ({
      ...day,
      recordDate,
    })),
  });
  expect((await moneyPage(db)).debt?.yearBefore?.recordDate).toBe("2024-02-28");
});

test("without a record a year before there is nothing to compare", async () => {
  const records = treasuryRecords();
  await load({ ...records, days: records.days.slice(-1) });
  const { debt } = await moneyPage(db);
  expect(debt?.yearBefore).toBeNull();
  expect(debt?.previous).toBeNull();
  expect(debt?.byYear).toHaveLength(1);
});

test("the figures of a year add up, and the purposes are of the statement that closed it", async () => {
  await load();
  const { months, outlays } = await moneyPage(db);
  const year = completeYear(months);
  expect(year).toMatchObject({
    fiscalYear: 2026,
    receipts: 540332790559358n,
    outlays: 739165367766593n,
    deficit: 198832577207235n,
    statementDate: "2026-11-30",
  });
  expect(outlays?.statementDate).toBe("2026-09-30");
  const { purposes, total } = purposeBars(outlays?.lines ?? []);
  expect(purposes).toHaveLength(19);
  expect(sumOf(purposes.map(({ amount }) => amount))).toBe(total);
  expect(total).toBe(739579998331323n);
  expect(yearSoFar(months)).toMatchObject({
    fiscalYear: 2027,
    now: { outlays: toCents("1312680832203.19") },
    // Treasury's own sum of the same months a year before.
    before: { outlays: toCents("1197982988251.97") },
  });
});

test("a complete year without its closing statement has no purposes", async () => {
  await load();
  await db.execute(
    "delete from treasury_outlays_by_function where statement_date = '2026-09-30'",
  );
  const { months, outlays } = await moneyPage(db);
  expect(completeYear(months)?.fiscalYear).toBe(2026);
  expect(outlays).toBeNull();
});

test("nothing loaded is nothing, and the time is that of the source alone", async () => {
  expect(await moneyPage(db)).toEqual({
    debt: null,
    months: [],
    outlays: null,
    updated: null,
  });
  await db.insert(ingestRuns).values({
    source: "treasury",
    status: "succeeded",
    startedAt: now,
    finishedAt: now,
  });
  expect((await moneyPage(db)).updated).toEqual(now);
  // A later run that failed changes nothing. One that could read only the newest records counts,
  // although its summary says that the full history failed.
  const minutes = (count: number) => new Date(now.getTime() + count * 60_000);
  await db.insert(ingestRuns).values([
    {
      source: "treasury",
      status: "succeeded",
      startedAt: minutes(30),
      finishedAt: minutes(31),
      summary: { read: "window", fullReadProblem: "status 503" },
    },
    {
      source: "treasury",
      status: "failed",
      startedAt: minutes(60),
      finishedAt: minutes(61),
    },
  ]);
  expect((await moneyPage(db)).updated).toEqual(minutes(31));
});
