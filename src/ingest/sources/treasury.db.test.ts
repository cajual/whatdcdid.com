import { readFileSync } from "node:fs";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeEach, expect, test } from "vitest";
import { createCongressClient } from "../../congress/client";
import { createDb } from "../../db/client";
import {
  treasuryDebt,
  treasuryMonths,
  treasuryOutlaysByFunction,
} from "../../db/schema";
import { runSource } from "../run";
import { treasury } from "./treasury";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

const now = new Date("2026-12-31T12:00:00Z");
const later = new Date("2026-12-31T12:30:00Z");

type Row = Record<string, string>;
type Answer = { data: Row[]; meta: { "total-count": number } };
const fixture = (name: string): Answer =>
  JSON.parse(
    readFileSync(
      new URL(`../../../test/fixtures/treasury/${name}`, import.meta.url),
      "utf8",
    ),
  );
const debt = fixture("debt.json");
const table1 = fixture("table-1.json");
const table9 = fixture("table-9.json");

const answer = (data: Row[], total = data.length): Answer => ({
  data,
  meta: { "total-count": total },
});
const ofDay = (from: Answer, day: string) =>
  answer(from.data.filter((row) => row.record_date === day));
const september = {
  table1: ofDay(table1, "2026-09-30"),
  table9: ofDay(table9, "2026-09-30"),
};
const november = { table1: ofDay(table1, "2026-11-30") };

type Answers = { debt?: unknown; table1?: unknown; table9?: unknown };

/** Runs the source once. A table without an answer of its own gets the recorded one. */
async function run(answers: Answers = {}, at = now) {
  const requests: string[] = [];
  const bodies = { debt, table1, table9, ...answers };
  const result = await runSource(
    {
      db,
      clock: () => at,
      fetch: async (input) => {
        const url = String(input);
        requests.push(url);
        const body = url.includes("debt_to_penny")
          ? bodies.debt
          : url.includes("mts_table_1")
            ? bodies.table1
            : bodies.table9;
        return body === null
          ? new Response("404 Not Found", { status: 404 })
          : Response.json(body);
      },
      // The source has no budget, so a request to Congress.gov would fail.
      createCongressClient: (budget) =>
        createCongressClient({ fetch, apiKey: "unused", budget }),
      secrets: [],
      deadline: new Date("2026-12-31T12:50:00Z"),
    },
    treasury,
  );
  return { ...result, requests };
}

const stored = async () => ({
  debt: await db
    .select()
    .from(treasuryDebt)
    .orderBy(asc(treasuryDebt.recordDate)),
  months: await db
    .select()
    .from(treasuryMonths)
    .orderBy(asc(treasuryMonths.monthEnd)),
  outlays: await db
    .select()
    .from(treasuryOutlaysByFunction)
    .orderBy(
      asc(treasuryOutlaysByFunction.statementDate),
      asc(treasuryOutlaysByFunction.line),
    ),
});
const nothing = { debt: [], months: [], outlays: [] };

beforeEach(async () => {
  await db.execute(
    "truncate table treasury_debt, treasury_months, treasury_outlays_by_function, ingest_runs",
  );
});

afterAll(close);

test("the first run asks for everything and stores it to the cent", async () => {
  const { status, summary, requests } = await run();
  expect(status).toBe("succeeded");
  expect(requests).toHaveLength(3);
  expect(requests.join()).not.toContain("filter");
  expect(summary).toEqual({
    debtListed: 8,
    debtStored: 8,
    statements: 2,
    monthsListed: 26,
    monthsStored: 26,
    linesListed: 40,
    linesStored: 40,
    requests: 3,
  });
  const rows = await stored();
  expect(rows.debt[0]).toMatchObject({
    recordDate: "1993-04-01",
    total: "4225873987843.44",
    heldByPublic: null,
    intragovernmental: null,
  });
  expect(rows.debt.at(-1)).toEqual({
    recordDate: "2026-12-30",
    total: "40902130961921.10",
    heldByPublic: "33078679655779.72",
    intragovernmental: "7823451306141.38",
    fetchedAt: now,
  });
  expect(rows.months).toHaveLength(26);
  expect(rows.months.at(-1)).toEqual({
    monthEnd: "2026-11-30",
    fiscalYear: 2027,
    receipts: "357099467245.91",
    outlays: "539677165722.83",
    deficit: "182577698476.92",
    statementDate: "2026-11-30",
    fetchedAt: now,
  });
  expect(rows.outlays).toHaveLength(40);
  expect(rows.outlays.find(({ line }) => line === 20)).toMatchObject({
    statementDate: "2026-09-30",
    name: "Commerce and Housing Credit",
    isTotal: false,
    fiscalYearToDateAmount: "-15465292145.92",
  });
});

test("a month comes from the newest statement that has it", async () => {
  await run();
  const { months } = await stored();
  const restated = months.find(({ monthEnd }) => monthEnd === "2026-09-30");
  // The statement of September itself had 584.77 billion.
  expect(restated?.outlays).toMatch(/^58062\d{7}\.\d\d$/);
  expect(restated?.statementDate).toBe("2026-11-30");
  // The statement of November no longer has the year before the last.
  expect(months[0]).toMatchObject({
    monthEnd: "2024-10-31",
    statementDate: "2026-09-30",
  });
});

test("the order of the statements in an answer does not matter", async () => {
  await run();
  const before = await stored();
  const reversed = (from: Answer) =>
    answer([
      ...from.data.filter((row) => row.record_date === "2026-11-30"),
      ...from.data.filter((row) => row.record_date === "2026-09-30"),
    ]);
  const { summary } = await run(
    { table1: reversed(table1), table9: reversed(table9) },
    later,
  );
  expect(summary).toMatchObject({ monthsStored: 0, linesStored: 0 });
  expect(await stored()).toEqual(before);
});

test("an older statement never replaces the month of a newer one", async () => {
  await run();
  await db
    .update(treasuryMonths)
    .set({
      statementDate: "2026-12-31",
      receipts: "1",
      deficit: "1",
      outlays: "2",
    })
    .where(eq(treasuryMonths.monthEnd, "2026-10-31"));
  const before = await stored();
  const { status, summary } = await run({}, later);
  expect(status).toBe("succeeded");
  expect(summary).toMatchObject({ monthsListed: 26, monthsStored: 0 });
  expect(await stored()).toEqual(before);
});

test("a later run asks for a window before the newest records, however long ago they are", async () => {
  await run();
  const { requests } = await run({}, new Date("2027-12-31T12:00:00Z"));
  expect(requests.map((url) => /gte:([\d-]+)/.exec(url)?.[1])).toEqual([
    "2026-10-31",
    "2026-09-01",
    "2026-09-01",
  ]);
});

test("both tables of the statement are read in full if either is empty", async () => {
  await run();
  await db.delete(treasuryMonths);
  const { requests, summary } = await run({}, later);
  expect(requests[0]).toContain("filter");
  expect(requests.slice(1).join()).not.toContain("filter");
  expect(summary).toMatchObject({ monthsStored: 26, linesStored: 0 });
});

const withTotalDebt = (day: string, total: string) =>
  answer(
    debt.data.map((row) =>
      row.record_date === day ? { ...row, tot_pub_debt_out_amt: total } : row,
    ),
  );

test("a later run writes only what changed, also in a statement it has", async () => {
  await run();
  const reloaded = answer(
    november.table1.data.map((row) => {
      // Moves a dollar of receipts and outlays from June to July, which keeps the sums.
      const change = { June: -100n, July: 100n }[row.classification_desc ?? ""];
      if (change === undefined) return row;
      const add = (amount = "") => {
        const cents = BigInt(amount.replace(".", "")) + change;
        return `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;
      };
      return {
        ...row,
        current_month_gross_rcpt_amt: add(row.current_month_gross_rcpt_amt),
        current_month_gross_outly_amt: add(row.current_month_gross_outly_amt),
      };
    }),
  );
  const { status, summary } = await run(
    {
      debt: withTotalDebt("2026-12-29", "40898974607447.86"),
      table1: answer([...september.table1.data, ...reloaded.data]),
    },
    later,
  );
  expect(status).toBe("succeeded");
  expect(summary).toMatchObject({
    debtListed: 8,
    debtStored: 1,
    monthsStored: 2,
    linesStored: 0,
  });
  const { debt: days } = await stored();
  expect(days.at(-2)).toMatchObject({
    total: "40898974607447.86",
    fetchedAt: later,
  });
  expect(days.at(-1)?.fetchedAt).toEqual(now);
});

const without = (from: Answer, name: string) =>
  answer(
    from.data.filter(
      (row) =>
        !(row.record_date === "2026-11-30" && row.classification_desc === name),
    ),
  );

test.each<[string, Answers, string]>([
  ["a request that fails", { table9: null }, "mts_table_9: 404"],
  [
    "no debt at all",
    { debt: fixture("debt.none.json") },
    "the list of the debt by day has no rows",
  ],
  [
    "an empty table 1",
    { table1: answer([]) },
    "the list of table 1 has no rows",
  ],
  [
    "fewer rows than the API counts",
    { debt: answer(debt.data, 9) },
    "the list of the debt by day has 8 different rows, and the API counts 9",
  ],
  [
    "a row twice in place of another",
    { debt: answer([...debt.data.slice(1), ...debt.data.slice(-1)]) },
    "the list of the debt by day has 7 different rows, and the API counts 8",
  ],
  [
    "more rows than the API counts",
    { debt: answer([...debt.data, ...debt.data.slice(-1)], 8) },
    "the list of the debt by day has 9 rows, and the API counts 8",
  ],
  [
    "a value that is no amount",
    { debt: withTotalDebt("2026-12-30", "") },
    "does not match the schema at data.7.tot_pub_debt_out_amt",
  ],
  [
    "months that do not add up",
    { table1: without(table1, "May") },
    "table 1 of 2026-11-30 is unusable: fiscal year 2026 does not have the months it should",
  ],
  [
    "a deficit that is not outlays less receipts",
    {
      table1: answer(
        table1.data.map((row) =>
          row.classification_desc === "May"
            ? { ...row, current_month_dfct_sur_amt: "1.00" }
            : row,
        ),
      ),
    },
    "the deficit of the month to 2025-05-31 is not its outlays less its receipts",
  ],
  [
    "purposes that do not add up",
    { table9: without(table9, "Medicare") },
    "table 9 of 2026-11-30 is unusable: the purposes do not add up to the total",
  ],
  [
    "a statement that only table 1 has",
    { table9: september.table9 },
    "table 9 of 2026-11-30 does not have the outlays of table 1",
  ],
  [
    "a statement that only table 9 has",
    { table1: september.table1 },
    "table 9 of 2026-11-30 does not have the outlays of table 1",
  ],
  [
    "a day that has not come",
    {
      debt: answer([
        ...debt.data,
        { ...debt.data.at(-1), record_date: "2027-01-01" },
      ]),
    },
    "a record of 2027-01-01, which is after the day of the run",
  ],
])("%s fails the run and stores nothing", async (_, answers, problem) => {
  const { status, error } = await run(answers);
  expect(status).toBe("failed");
  expect(error).toContain(problem);
  expect(await stored()).toEqual(nothing);
});

test.each<[string, Answers, string]>([
  [
    "the newest day of the debt",
    { debt: answer(debt.data.slice(0, -1)) },
    "the debt by day no longer has 2026-12-30",
  ],
  [
    "the newest statement",
    september,
    "table 9 no longer has line 14 of 2026-11-30",
  ],
  [
    "a line of a statement",
    {
      table9: answer(
        table9.data.map((row) =>
          row.src_line_nbr === "33" ? { ...row, src_line_nbr: "34" } : row,
        ),
      ),
    },
    "table 9 no longer has line 33 of 2026-09-30",
  ],
])(
  "an answer that has lost %s fails the run and changes nothing",
  async (_, answers, problem) => {
    await run();
    const before = await stored();
    const { status, error } = await run(answers, later);
    expect(status).toBe("failed");
    expect(error).toContain(problem);
    expect(await stored()).toEqual(before);
  },
);

test("a run with nothing new succeeds, as after a weekend", async () => {
  await run();
  const { status, summary } = await run(
    { debt: answer(debt.data.slice(-2)) },
    later,
  );
  expect(status).toBe("succeeded");
  expect(summary).toMatchObject({
    debtListed: 2,
    debtStored: 0,
    statements: 2,
    monthsStored: 0,
    linesStored: 0,
  });
});
