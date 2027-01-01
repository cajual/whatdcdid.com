import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  debtAnswer,
  debtUrl,
  fiscalMonths,
  fiscalYearOf,
  monthsOf,
  outlaysOf,
  table1Answer,
  table1Url,
  table9Answer,
  table9Url,
} from "./schemas";

type Row = Record<string, string>;
const fixture = (name: string): { data: Row[]; meta: object } =>
  JSON.parse(
    readFileSync(
      new URL(`../../test/fixtures/treasury/${name}`, import.meta.url),
      "utf8",
    ),
  );
const debt = fixture("debt.json");
const table1 = fixture("table-1.json");
const table9 = fixture("table-9.json");

/** The rows with `changes` in each one that `isChanged` picks, which has to be one or more. */
function withChanges(
  rows: Row[],
  isChanged: (row: Row) => boolean,
  changes: Row,
): Row[] {
  expect(rows.some(isChanged)).toBe(true);
  return rows.map((row) => (isChanged(row) ? { ...row, ...changes } : row));
}

const months = (rows: Row[]) =>
  monthsOf(table1Answer.parse({ ...table1, data: rows }).rows);
const outlays = (rows: Row[]) =>
  outlaysOf(table9Answer.parse({ ...table9, data: rows }).rows);

test("the addresses ask for everything, or for the records from a day on, in one page", () => {
  const root =
    "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/";
  expect(debtUrl(null)).toBe(
    `${root}v2/accounting/od/debt_to_penny?sort=record_date&page[size]=10000`,
  );
  expect(debtUrl("2026-10-31")).toBe(
    `${root}v2/accounting/od/debt_to_penny?filter=record_date:gte:2026-10-31&sort=record_date&page[size]=10000`,
  );
  expect(table1Url(null)).toBe(
    `${root}v1/accounting/mts/mts_table_1?sort=record_date,src_line_nbr&page[size]=10000`,
  );
  expect(table9Url("2026-09-01")).toBe(
    `${root}v1/accounting/mts/mts_table_9?filter=record_date:gte:2026-09-01&sort=record_date,src_line_nbr&page[size]=10000`,
  );
});

test("the debt is read to the cent, with the text “null” as no value", () => {
  const { rows, total } = debtAnswer.parse(debt);
  expect(total).toBe(8);
  expect(rows[0]).toEqual({
    recordDate: "1993-04-01",
    total: 422587398784344n,
    heldByPublic: null,
    intragovernmental: null,
  });
  expect(rows.at(-1)).toEqual({
    recordDate: "2026-12-30",
    total: 4090213096192110n,
    heldByPublic: 3307867965577972n,
    intragovernmental: 782345130614138n,
  });
  expect(debtAnswer.parse(fixture("debt.none.json"))).toEqual({
    rows: [],
    total: 0,
  });
});

test.each([
  ["an amount that is no decimal", { tot_pub_debt_out_amt: "40.9 trillion" }],
  ["an empty amount", { intragov_hold_amt: "" }],
  ["a JSON null", { intragov_hold_amt: null }],
  ["a JSON number", { tot_pub_debt_out_amt: 40902130961921.1 }],
  ["no total", { tot_pub_debt_out_amt: "null" }],
  ["one part without the other", { intragov_hold_amt: "null" }],
  ["neither part", { debt_held_public_amt: "null", intragov_hold_amt: "null" }],
  [
    "both parts zero",
    { debt_held_public_amt: "0.00", intragov_hold_amt: "0.00" },
  ],
  ["a total of zero", { tot_pub_debt_out_amt: "0.00" }],
  [
    "another total than its parts",
    { tot_pub_debt_out_amt: "4090213096192.10" },
  ],
  [
    "a total 11 cents over its parts",
    { tot_pub_debt_out_amt: "40902130961921.21" },
  ],
  [
    "a total 11 cents under its parts",
    { tot_pub_debt_out_amt: "40902130961920.99" },
  ],
  ["a day that does not exist", { record_date: "2026-02-30" }],
])("a debt record with %s is refused", (_, changes) => {
  const data = [{ ...debt.data.at(-1), ...changes }];
  expect(debtAnswer.safeParse({ ...debt, data }).success).toBe(false);
});

test("the parts may be a few cents off the total, as on February 1, 2011", () => {
  const row = debtAnswer
    .parse(debt)
    .rows.find(({ recordDate }) => recordDate === "2011-02-01");
  expect(
    (row?.heldByPublic ?? 0n) +
      (row?.intragovernmental ?? 0n) -
      (row?.total ?? 0n),
  ).toBe(3n);
});

test("the parts may be missing until March 30, 2005, and not a day longer", () => {
  const recorded = fixture("debt.first-parts.json");
  const { rows } = debtAnswer.parse(recorded);
  expect(
    rows.map(({ recordDate, heldByPublic }) => [
      recordDate,
      heldByPublic !== null,
    ]),
  ).toEqual([
    ["2005-03-28", false],
    ["2005-03-29", false],
    ["2005-03-30", false],
    ["2005-03-31", true],
  ]);
  const data = recorded.data.map((row) => ({
    ...row,
    debt_held_public_amt: "null",
    intragov_hold_amt: "null",
  }));
  const { error } = debtAnswer.safeParse({ ...recorded, data });
  expect(error?.issues.map(({ message }) => message)).toEqual([
    "the debt of 2005-03-31 has no parts",
  ]);
});

test("a total of zero is refused also where the parts may be missing", () => {
  const data = [{ ...debt.data[0], tot_pub_debt_out_amt: "0.00" }];
  expect(debtAnswer.safeParse({ ...debt, data }).success).toBe(false);
});

test("an answer that does not say how many rows there are is refused", () => {
  expect(debtAnswer.safeParse({ data: debt.data, meta: {} }).success).toBe(
    false,
  );
});

test("the fiscal year starts in October and has its months' last days", () => {
  expect(fiscalYearOf("2026-09-30")).toBe(2026);
  expect(fiscalYearOf("2026-10-31")).toBe(2027);
  const year = fiscalMonths(2024);
  expect(year).toHaveLength(12);
  expect(year[0]).toEqual({ name: "October", end: "2023-10-31" });
  expect(year[4]).toEqual({ name: "February", end: "2024-02-29" });
  expect(year[11]).toEqual({ name: "September", end: "2024-09-30" });
});

test("a month belongs to the year of the heading above it", () => {
  const read = months(table1.data);
  // 24 in the statement of September, and 14 in that of November.
  expect(read).toHaveLength(38);
  const october = read.filter(
    ({ statementDate, monthEnd }) =>
      statementDate === "2026-11-30" && monthEnd.slice(5, 7) === "10",
  );
  expect(october).toMatchObject([
    { monthEnd: "2025-10-31", fiscalYear: 2026 },
    { monthEnd: "2026-10-31", fiscalYear: 2027 },
  ]);
  expect(read.at(-1)).toEqual({
    monthEnd: "2026-11-30",
    fiscalYear: 2027,
    receipts: 35709946724591n,
    outlays: 53967716572283n,
    // Positive in this table, although tables 2 and 3 give a deficit as negative.
    deficit: 18257769847692n,
    statementDate: "2026-11-30",
  });
});

const november = (name: string) => (row: Row) =>
  row.record_date === "2026-11-30" && row.classification_desc === name;

test.each<[string, (rows: Row[]) => Row[], string]>([
  [
    "a month that changes the sum",
    (rows) =>
      withChanges(rows, november("May"), {
        current_month_gross_rcpt_amt: "1.00",
        current_month_gross_outly_amt: "3.00",
        current_month_dfct_sur_amt: "2.00",
      }),
    "the months of fiscal year 2026 do not add up to its year to date",
  ],
  [
    "a deficit that is not outlays less receipts",
    (rows) =>
      withChanges(rows, november("May"), { current_month_dfct_sur_amt: "2" }),
    "the deficit of the month to 2026-05-31 is not its outlays less its receipts",
  ],
  [
    "a month without an amount",
    (rows) =>
      withChanges(rows, november("May"), {
        current_month_gross_rcpt_amt: "null",
      }),
    "May has no amount",
  ],
  [
    "a missing month",
    (rows) => rows.filter((row) => !november("May")(row)),
    "fiscal year 2026 does not have the months it should",
  ],
  [
    "no newest month",
    (rows) =>
      rows.filter(
        (row) => !(november("November")(row) && row.src_line_nbr === "17"),
      ),
    "fiscal year 2027 does not have the months it should",
  ],
  [
    "no year to date",
    (rows) => rows.filter((row) => !november("Year-to-Date")(row)),
    "fiscal year 2026 does not have one year to date",
  ],
  [
    "another year in a heading",
    (rows) =>
      withChanges(rows, november("FY 2027"), { classification_desc: "FY 27" }),
    "does not have the headings FY 2026 and FY 2027",
  ],
  [
    "a line under no heading",
    (rows) => [...rows, { ...rows.at(-1), parent_id: "1" } as Row],
    "has a line that belongs to neither year",
  ],
  [
    "a date that is not the end of a month",
    (rows) =>
      withChanges(rows, (row) => row.record_date === "2026-11-30", {
        record_date: "2026-11-29",
      }),
    "is not of the last day of a month",
  ],
])("table 1 with %s is refused", (_, change, problem) => {
  expect(() => months(change(table1.data))).toThrow(problem);
});

test("the purposes of outlays are read without the kinds of receipts", () => {
  const read = outlays(table9.data);
  expect(read).toHaveLength(40);
  expect(read[13]).toEqual({
    statementDate: "2026-09-30",
    line: 27,
    name: "Social Security",
    isTotal: false,
    month: expect.any(BigInt),
    yearToDate: 166709726519446n,
    priorYearToDate: expect.any(BigInt),
  });
  expect(read.filter(({ isTotal }) => isTotal)).toMatchObject([
    { statementDate: "2026-09-30", line: 33, yearToDate: 739579998331323n },
    { statementDate: "2026-11-30", line: 33, yearToDate: 131268083220319n },
  ]);
  expect(
    read.find(({ name }) => name === "Undistributed Offsetting Receipts"),
  ).toMatchObject({ yearToDate: -15501877852626n });
});

test.each<[string, (rows: Row[]) => Row[], string]>([
  ...(
    [
      "current_month_rcpt_outly_amt",
      "current_fytd_rcpt_outly_amt",
      "prior_fytd_rcpt_outly_amt",
    ] as const
  ).map((field): [string, (rows: Row[]) => Row[], string] => [
    `a purpose that changes the sum of ${field}`,
    (rows) => withChanges(rows, november("Medicare"), { [field]: "1.00" }),
    "the purposes do not add up to the total",
  ]),
  [
    "a missing purpose",
    (rows) => rows.filter((row) => !november("Medicare")(row)),
    "the purposes do not add up to the total",
  ],
  [
    "a purpose without an amount",
    (rows) =>
      withChanges(rows, november("Medicare"), {
        current_fytd_rcpt_outly_amt: "null",
      }),
    "Medicare has no amount",
  ],
  [
    "a name on two purposes",
    (rows) =>
      withChanges(rows, november("Medicare"), {
        classification_desc: "Health",
      }),
    "two purposes have one name",
  ],
  [
    "a purpose outside the outlays",
    (rows) => withChanges(rows, november("Medicare"), { parent_id: "null" }),
    "has a purpose outside the outlays",
  ],
  [
    "a line that is neither a purpose nor the total",
    (rows) => withChanges(rows, november("Medicare"), { record_type_cd: "X" }),
    "has an outlay that is neither a purpose nor the total",
  ],
  [
    "no heading for the outlays",
    (rows) =>
      withChanges(rows, november("Net Outlays"), {
        classification_desc: "Outlays",
      }),
    "does not have one list of outlays",
  ],
])("table 9 with %s is refused", (_, change, problem) => {
  expect(() => outlays(change(table9.data))).toThrow(problem);
});
