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
import type { Source } from "../types";
import { createTreasury, treasury } from "./treasury";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

const now = new Date("2026-12-31T12:00:00Z");
const later = new Date("2026-12-31T12:30:00Z");
const nextDay = new Date("2027-01-01T12:30:00Z");

type Row = Record<string, string>;
type Answer = { data: Row[]; meta: { "total-count": number } };
const fixture = (name: string): Answer =>
  JSON.parse(
    readFileSync(
      new URL(`../../../test/fixtures/treasury/${name}`, import.meta.url),
      "utf8",
    ),
  );
const answer = (data: Row[], total = data.length): Answer => ({
  data,
  meta: { "total-count": total },
});
/** The statements of August to November 2026, which are recorded in two files. */
const statements = (table: 1 | 9) =>
  answer(
    [
      ...fixture(`table-${table}.json`).data,
      ...fixture(`table-${table}.august-and-october.json`).data,
    ].toSorted((a, b) =>
      (a.record_date ?? "").localeCompare(b.record_date ?? ""),
    ),
  );
const debt = fixture("debt.october-to-december.json");
const table1 = statements(1);
const table9 = statements(9);

/** The source, for a history that starts where the recorded answers do. */
const shortHistory = createTreasury({
  firstDebtDay: "2026-10-20",
  firstStatement: "2026-08-31",
});

const through = (from: Answer, day: string) =>
  answer(from.data.filter((row) => (row.record_date ?? "") <= day));
const withoutDay = (from: Answer, day: string) =>
  answer(from.data.filter((row) => row.record_date !== day));
/** The rows with `change` made in those that `isChanged` picks, which has to be one or more. */
function altered(
  from: Answer,
  isChanged: (row: Row) => boolean,
  change: (row: Row) => Row,
): Answer {
  expect(from.data.some(isChanged)).toBe(true);
  return answer(
    from.data.map((row) => (isChanged(row) ? { ...row, ...change(row) } : row)),
  );
}
const named =
  (day: string, ...names: string[]) =>
  (row: Row) =>
    row.record_date === day && names.includes(row.classification_desc ?? "");
/** An amount with this many cents more. */
function add(amount = "", cents = 0n): string {
  const sum = BigInt(amount.replace(".", "")) + cents;
  return `${sum / 100n}.${String(sum % 100n).padStart(2, "0")}`;
}

type Answers = {
  debt?: unknown;
  table1?: unknown;
  table9?: unknown;
  /** What a request for a full history gets instead of its answer. */
  full?: () => Response;
};

/** What the API would answer: the rows that the filter in the address leaves. */
function filtered(url: string, body: unknown): unknown {
  const from = /filter=record_date:gte:([\d-]+)/.exec(url)?.[1];
  if (!from) return body;
  const { data, meta } = body as Answer;
  const kept = data.filter((row) => (row.record_date ?? "") >= from);
  // A count that is wrong stays as wrong as it was.
  return answer(kept, meta["total-count"] - (data.length - kept.length));
}

/** Runs the source once. A table without an answer of its own gets the recorded one. */
async function run(
  answers: Answers = {},
  at = now,
  source: Source = shortHistory,
  from = db,
) {
  const requests: string[] = [];
  const bodies = { debt, table1, table9, ...answers };
  const result = await runSource(
    {
      db: from,
      clock: () => at,
      fetch: async (input) => {
        const url = String(input);
        requests.push(url);
        if (answers.full && !url.includes("filter")) return answers.full();
        const body = url.includes("debt_to_penny")
          ? bodies.debt
          : url.includes("mts_table_1")
            ? bodies.table1
            : bodies.table9;
        return body === null
          ? new Response("404 Not Found", { status: 404 })
          : Response.json(filtered(url, body));
      },
      // The source has no budget, so a request to Congress.gov would fail.
      createCongressClient: (budget) =>
        createCongressClient({ fetch, apiKey: "unused", budget }),
      secrets: [],
      deadline: new Date("2026-12-31T12:50:00Z"),
    },
    source,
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
    read: "full",
    debtListed: 49,
    debtStored: 49,
    statements: 4,
    monthsListed: 26,
    monthsStored: 26,
    linesListed: 80,
    linesStored: 80,
    linesRemoved: 0,
    requests: 3,
  });
  const rows = await stored();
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
  expect(rows.outlays).toHaveLength(80);
  expect(
    rows.outlays.find(
      ({ statementDate, line }) =>
        statementDate === "2026-09-30" && line === 20,
    ),
  ).toMatchObject({
    name: "Commerce and Housing Credit",
    isTotal: false,
    fiscalYearToDateAmount: "-15465292145.92",
  });
});

test("a day from before Treasury gave the parts is stored without them", async () => {
  const source = createTreasury({
    firstDebtDay: "2005-03-28",
    firstStatement: "2026-08-31",
  });
  const { status } = await run(
    { debt: fixture("debt.first-parts.json") },
    now,
    source,
  );
  expect(status).toBe("succeeded");
  expect((await stored()).debt).toMatchObject([
    { heldByPublic: null, intragovernmental: null },
    { heldByPublic: null, intragovernmental: null },
    { heldByPublic: null, intragovernmental: null },
    { recordDate: "2005-03-31", heldByPublic: "4572715640119.20" },
  ]);
});

test("a statement that comes out later replaces the months it restates", async () => {
  await run({
    table1: through(table1, "2026-09-30"),
    table9: through(table9, "2026-09-30"),
  });
  const september = async () =>
    (await stored()).months.find(({ monthEnd }) => monthEnd === "2026-09-30");
  expect(await september()).toMatchObject({
    outlays: "584774866340.26",
    statementDate: "2026-09-30",
  });
  const { summary } = await run({}, later);
  expect(summary).toMatchObject({ read: "window", statements: 4 });
  expect(await september()).toMatchObject({
    outlays: "580628560692.96",
    statementDate: "2026-11-30",
    fetchedAt: later,
  });
  // The statement of November no longer has the year before the last.
  expect((await stored()).months[0]).toMatchObject({
    monthEnd: "2024-10-31",
    statementDate: "2026-09-30",
  });
});

test("the order of the statements in an answer does not matter", async () => {
  await run();
  const before = await stored();
  const reversed = (from: Answer) =>
    answer(
      from.data.toSorted((a, b) =>
        (b.record_date ?? "").localeCompare(a.record_date ?? ""),
      ),
    );
  const { summary } = await run(
    {
      debt: reversed(debt),
      table1: reversed(table1),
      table9: reversed(table9),
    },
    nextDay,
  );
  expect(summary).toMatchObject({
    read: "full",
    debtStored: 0,
    monthsStored: 0,
    linesStored: 0,
  });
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

test("a run soon after reads only a window before the newest records", async () => {
  await run();
  // Outside the window, so the run must neither ask for them nor miss them.
  const { status, requests, summary } = await run({}, later);
  expect(status).toBe("succeeded");
  expect(requests.map((url) => /gte:([\d-]+)/.exec(url)?.[1])).toEqual([
    "2026-10-31",
    "2026-09-01",
    "2026-09-01",
  ]);
  expect(summary).toMatchObject({
    read: "window",
    debtListed: 40,
    statements: 3,
    debtStored: 0,
    monthsStored: 0,
    linesStored: 0,
  });
  expect(await stored()).toMatchObject({
    debt: { length: 49 },
    outlays: { length: 80 },
  });
});

test("the full history is read again when that was last done more than a day ago", async () => {
  await run();
  const read = async (at: string) =>
    (await run({}, new Date(at))).summary?.read;
  expect(await read("2027-01-01T11:30:00Z")).toBe("window");
  expect(await read("2027-01-01T12:00:00Z")).toBe("window");
  expect(await read("2027-01-01T12:00:01Z")).toBe("full");
  // From here the day counts from the second full read.
  expect(await read("2027-01-02T12:00:00Z")).toBe("window");
});

test("when a full read is due and fails, the run reads the window", async () => {
  await run({
    debt: through(debt, "2026-12-29"),
    table1: through(table1, "2026-10-31"),
    table9: through(table9, "2026-10-31"),
  });
  const full = () => new Response("Please come back later", { status: 503 });
  const { status, summary, requests } = await run({ full }, nextDay);
  expect(status).toBe("succeeded");
  expect(requests.map((url) => url.includes("filter"))).toEqual([
    false,
    true,
    true,
    true,
  ]);
  expect(summary).toMatchObject({
    read: "window",
    fullReadTriedAt: nextDay.toISOString(),
    fullReadProblem: "status 503",
    debtStored: 1,
    linesStored: 20,
    requests: 4,
  });
  const rows = await stored();
  expect(rows.debt.at(-1)?.recordDate).toBe("2026-12-30");
  expect(rows.months.at(-1)?.statementDate).toBe("2026-11-30");

  // The next one is due a day after this one was tried, also if it would fail again.
  const within = await run({ full }, new Date("2027-01-02T12:30:00Z"));
  expect(within.requests).toHaveLength(3);
  expect(within.summary).toMatchObject({ read: "window" });
  expect(within.summary).not.toHaveProperty("fullReadProblem");
  const after = await run({}, new Date("2027-01-02T12:30:01Z"));
  expect(after.summary).toMatchObject({ read: "full" });
  expect(after.summary).not.toHaveProperty("fullReadProblem");
});

test.each<[string, Answers, string]>([
  [
    "gets no response",
    {
      full: () => {
        throw new TypeError("fetch failed");
      },
    },
    "no response",
  ],
  [
    "gets an answer that is no JSON",
    { full: () => new Response("<p>Maintenance</p>") },
    "an answer that cannot be used",
  ],
  [
    "gets an answer that breaks off",
    {
      full: () =>
        new Response(
          new ReadableStream({
            start: (controller) => controller.error(new Error("reset")),
          }),
        ),
    },
    "an answer that did not arrive",
  ],
  [
    "finds an old day that is no longer listed",
    { debt: withoutDay(debt, "2026-10-22") },
    "a stored record is no longer listed",
  ],
  [
    "finds an old month that does not add up",
    {
      table1: altered(table1, named("2026-08-31", "May"), () => ({
        current_month_dfct_sur_amt: "1.00",
      })),
    },
    "the records failed a check",
  ],
])(
  "a full read that %s leaves what is stored and says why",
  async (_, answers, problem) => {
    await run();
    const before = await stored();
    const { status, summary } = await run(answers, nextDay);
    expect(status).toBe("succeeded");
    expect(summary).toMatchObject({ read: "window", fullReadProblem: problem });
    expect(await stored()).toEqual(before);
  },
);

test("a run fails when the window cannot be read either", async () => {
  await run();
  const before = await stored();
  const { status, error, requests } = await run({ table9: null }, nextDay);
  expect(status).toBe("failed");
  expect(error).toContain("mts_table_9: 404");
  expect(requests).toHaveLength(6);
  expect(await stored()).toEqual(before);
  // It has no summary to say that the full read was tried, so the next run tries again.
  const { summary } = await run({}, new Date("2027-01-01T13:00:00Z"));
  expect(summary).toMatchObject({ read: "full" });
});

test.each([
  ["the debt", treasuryDebt],
  ["the months", treasuryMonths],
  ["the purposes", treasuryOutlaysByFunction],
])(
  "a full read that fails while the table of %s is empty fails the run",
  async (_, table) => {
    await run();
    await db.delete(table);
    const before = await stored();
    const full = () => new Response(null, { status: 503 });
    const { status, error, requests } = await run({ full }, later);
    expect(status).toBe("failed");
    expect(error).toContain("debt_to_penny: 503");
    expect(requests).toHaveLength(1);
    expect(await stored()).toEqual(before);
  },
);

test("an error of the database during a full read is not taken for one of Treasury", async () => {
  await run();
  const broken: typeof db = Object.create(db, {
    selectDistinct: {
      value: () => {
        throw new Error("connection lost");
      },
    },
  });
  const { status, error, requests } = await run(
    {},
    nextDay,
    shortHistory,
    broken,
  );
  expect(status).toBe("failed");
  expect(error).toContain("connection lost");
  expect(requests).toHaveLength(3);
});

test("a correction from before the window arrives with the next full read", async () => {
  await run();
  const corrected = {
    debt: altered(
      debt,
      (row) => row.record_date === "2026-10-20",
      (row) => ({
        tot_pub_debt_out_amt: add(row.tot_pub_debt_out_amt, 100n),
        debt_held_public_amt: add(row.debt_held_public_amt, 100n),
      }),
    ),
    // Moves a dollar between two purposes, which keeps the sum.
    table9: altered(
      altered(table9, named("2026-08-31", "Medicare"), (row) => ({
        current_fytd_rcpt_outly_amt: add(row.current_fytd_rcpt_outly_amt, 100n),
      })),
      named("2026-08-31", "Health"),
      (row) => ({
        current_fytd_rcpt_outly_amt: add(
          row.current_fytd_rcpt_outly_amt,
          -100n,
        ),
      }),
    ),
  };
  expect((await run(corrected, later)).summary).toMatchObject({
    debtStored: 0,
    linesStored: 0,
  });
  expect((await run(corrected, nextDay)).summary).toMatchObject({
    debtStored: 1,
    linesStored: 2,
  });
});

test.each([
  ["the debt", treasuryDebt],
  ["the months", treasuryMonths],
  ["the purposes", treasuryOutlaysByFunction],
])(
  "everything is read in full while the table of %s is empty",
  async (_, table) => {
    await run();
    const before = await stored();
    await db.delete(table);
    const { requests } = await run({}, later);
    expect(requests.join()).not.toContain("filter");
    const after = await stored();
    expect(after.debt).toHaveLength(before.debt.length);
    expect(after.months).toHaveLength(before.months.length);
    expect(after.outlays).toHaveLength(before.outlays.length);
  },
);

test("a later run writes only what changed, also in a statement it has", async () => {
  await run();
  const { status, summary } = await run(
    {
      debt: altered(
        debt,
        (row) => row.record_date === "2026-12-29",
        (row) => ({ tot_pub_debt_out_amt: add(row.tot_pub_debt_out_amt, 1n) }),
      ),
      // Moves a dollar of receipts and outlays from June to July, which keeps the sums.
      table1: altered(table1, named("2026-11-30", "June", "July"), (row) => {
        const change = row.classification_desc === "June" ? -100n : 100n;
        return {
          current_month_gross_rcpt_amt: add(
            row.current_month_gross_rcpt_amt,
            change,
          ),
          current_month_gross_outly_amt: add(
            row.current_month_gross_outly_amt,
            change,
          ),
        };
      }),
    },
    later,
  );
  expect(status).toBe("succeeded");
  expect(summary).toMatchObject({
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

test("a statement whose lines got other numbers replaces the one stored", async () => {
  await run();
  const before = await stored();
  const renumbered = altered(
    table9,
    (row) => row.record_date === "2026-11-30",
    (row) => ({ src_line_nbr: String(Number(row.src_line_nbr) + 1) }),
  );
  const { status, summary } = await run({ table9: renumbered }, later);
  expect(status).toBe("succeeded");
  // Line 14 is gone, 15 to 33 have the name before, and 34 is new.
  expect(summary).toMatchObject({ linesStored: 20, linesRemoved: 1 });
  const { outlays } = await stored();
  const numbersOf = (day: string) =>
    outlays
      .filter(({ statementDate }) => statementDate === day)
      .map(({ line }) => line);
  expect(numbersOf("2026-11-30")).toEqual(
    Array.from({ length: 20 }, (_, index) => 15 + index),
  );
  const names = (rows: typeof outlays) => rows.map(({ name }) => name);
  expect(names(outlays)).toEqual(names(before.outlays));
  // The statement before it is as it was, and so is that outside the window.
  expect(outlays.slice(0, 60)).toEqual(before.outlays.slice(0, 60));
});

const withoutRow = (from: Answer, day: string, name: string) => {
  const isNamed = named(day, name);
  return answer(from.data.filter((row) => !isNamed(row)));
};

/** Table 9 of November with a dollar more in Medicare and in the total, so that it adds up. */
const medicareUp = (field: string) =>
  altered(table9, named("2026-11-30", "Medicare", "Total"), (row) =>
    // The receipts have a total too, which stays.
    row.classification_desc === "Total" && row.src_line_nbr !== "33"
      ? {}
      : { [field]: add(row[field], 100n) },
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
    { debt: answer(debt.data, 50) },
    "the list of the debt by day has 49 different rows, and the API counts 50",
  ],
  [
    "a row twice in place of another",
    { debt: answer([...debt.data.slice(1), ...debt.data.slice(-1)]) },
    "the list of the debt by day has 48 different rows, and the API counts 49",
  ],
  [
    "more rows than the API counts",
    { debt: answer([...debt.data, ...debt.data.slice(-1)], 49) },
    "the list of the debt by day has 50 rows, and the API counts 49",
  ],
  [
    "a history of the debt without its first day",
    { debt: answer(debt.data.slice(1)) },
    "the list of the debt by day starts on 2026-10-21 and not on 2026-10-20",
  ],
  [
    "a history of the debt with days missing",
    {
      debt: answer(
        debt.data.filter(
          ({ record_date: day = "" }) =>
            day <= "2026-11-13" || day >= "2026-11-23",
        ),
      ),
    },
    "the list of the debt by day has nothing between 2026-11-13 and 2026-11-23",
  ],
  [
    "a history without the first statement",
    {
      table1: withoutDay(table1, "2026-08-31"),
      table9: withoutDay(table9, "2026-08-31"),
    },
    "the list of statements starts on 2026-09-30 and not on 2026-08-31",
  ],
  [
    "a statement missing between two others",
    {
      table1: withoutDay(table1, "2026-10-31"),
      table9: withoutDay(table9, "2026-10-31"),
    },
    "the list of statements has none of 2026-10-31",
  ],
  [
    "a value that is no amount",
    {
      debt: altered(
        debt,
        (row) => row.record_date === "2026-12-30",
        () => ({ tot_pub_debt_out_amt: "" }),
      ),
    },
    "does not match the schema at data.48.tot_pub_debt_out_amt",
  ],
  [
    "a day without its parts",
    {
      debt: altered(
        debt,
        (row) => row.record_date === "2026-12-30",
        () => ({ debt_held_public_amt: "null", intragov_hold_amt: "null" }),
      ),
    },
    "the debt of 2026-12-30 has no parts",
  ],
  [
    "a month that is missing",
    { table1: withoutRow(table1, "2026-11-30", "May") },
    "table 1 of 2026-11-30 is unusable: fiscal year 2026 does not have the months it should",
  ],
  [
    "a deficit that is not outlays less receipts",
    {
      table1: altered(table1, named("2026-11-30", "May"), () => ({
        current_month_dfct_sur_amt: "1.00",
      })),
    },
    "the deficit of the month to 2026-05-31 is not its outlays less its receipts",
  ],
  [
    "purposes that do not add up",
    { table9: withoutRow(table9, "2026-11-30", "Medicare") },
    "table 9 of 2026-11-30 is unusable: the purposes do not add up to the total",
  ],
  [
    "a statement that only table 1 has",
    { table9: through(table9, "2026-10-31") },
    "table 9 of 2026-11-30 does not have the outlays of table 1",
  ],
  [
    "a statement that only table 9 has",
    { table1: through(table1, "2026-10-31") },
    "table 9 of 2026-11-30 does not have the outlays of table 1",
  ],
  [
    "purposes that add up to other outlays for the year",
    { table9: medicareUp("current_fytd_rcpt_outly_amt") },
    "table 9 of 2026-11-30 does not have the outlays of table 1 for the year so far",
  ],
  [
    "purposes that add up to other outlays for the month",
    { table9: medicareUp("current_month_rcpt_outly_amt") },
    "table 9 of 2026-11-30 does not have the outlays of table 1 for its month",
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

test("the longest gap Treasury has had between two days is no fault", async () => {
  // Five days, as from December 31, 1997 to January 5, 1998.
  const { status } = await run({
    debt: answer(
      debt.data.filter(
        ({ record_date: day = "" }) =>
          day <= "2026-11-18" || day >= "2026-11-23",
      ),
    ),
  });
  expect(status).toBe("succeeded");
});

test("the real source wants the history from its first day and first statement", async () => {
  expect((await run({}, now, treasury)).error).toContain(
    "starts on 2026-10-20 and not on 1993-04-01",
  );
  const source = createTreasury({
    firstDebtDay: "2026-10-20",
  });
  expect((await run({}, now, source)).error).toContain(
    "starts on 2026-08-31 and not on 2015-03-31",
  );
});

test.each<[string, Answers, Date, string]>([
  [
    "the newest day of the debt",
    { debt: through(debt, "2026-12-29") },
    later,
    "the debt by day no longer has 2026-12-30, which is stored",
  ],
  [
    "a day of the debt in between",
    { debt: withoutDay(debt, "2026-12-16") },
    later,
    "the debt by day no longer has 2026-12-16, which is stored",
  ],
  [
    "the newest statement",
    {
      table1: through(table1, "2026-10-31"),
      table9: through(table9, "2026-10-31"),
    },
    later,
    "the statement of 2026-11-30, which is stored, is no longer listed",
  ],
])(
  "an answer that has lost %s fails the run and changes nothing",
  async (_, answers, at, problem) => {
    await run();
    const before = await stored();
    const { status, error } = await run(answers, at);
    expect(status).toBe("failed");
    expect(error).toContain(problem);
    expect(await stored()).toEqual(before);
  },
);
