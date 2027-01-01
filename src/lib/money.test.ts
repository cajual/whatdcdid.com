import { expect, test } from "vitest";
import { fromCents, sumOf, toCents } from "../treasury/cents";
import { fiscalMonths } from "../treasury/schemas";
import {
  balanceChange,
  balanceLabel,
  balanceWords,
  budgetBars,
  changeWords,
  comparisonBars,
  completeYear,
  completeYears,
  debtChart,
  formatExactMoney,
  formatMoney,
  formatMonth,
  formatMonths,
  leftOutYears,
  type MoneyMonth,
  purposeBars,
  shortMoney,
  yearSoFar,
  yearsChart,
} from "./money";

test.each([
  ["40902130961921.10", "$40.90 trillion"],
  ["1000000000000.00", "$1.00 trillion"],
  // Rounding must not give "$1,000.00 billion".
  ["999994999999.99", "$999.99 billion"],
  ["999995000000.00", "$1.00 trillion"],
  ["586641246354.51", "$586.64 billion"],
  ["999995000.00", "$1.00 billion"],
  ["999994999.99", "$999.99 million"],
  ["1000000.00", "$1.00 million"],
  ["1234567890123456.00", "$1,234.57 trillion"],
  ["999999.99", "$999,999.99"],
  ["12.50", "$12.50"],
  ["0.00", "$0.00"],
  ["-15465292145.92", "−$15.47 billion"],
  ["-155018778526.26", "−$155.02 billion"],
  ["-0.05", "−$0.05"],
])("%s dollars are written as %s", (dollars, text) => {
  expect(formatMoney(toCents(dollars))).toBe(text);
});

test.each([
  ["40902130961921.10", "$40,902,130,961,921.10"],
  ["-15465292145.92", "−$15,465,292,145.92"],
  ["0.05", "$0.05"],
])("the exact figure of %s is %s", (dollars, text) => {
  expect(formatExactMoney(toCents(dollars))).toBe(text);
});

test("a change is more, less, or the same, whatever its size", () => {
  expect(changeWords(300n, 100n)).toBe("$2.00 more than");
  expect(changeWords(100n, 300n)).toBe("$2.00 less than");
  expect(changeWords(300n, 300n)).toBe("the same as");
});

test("months are named with each year once", () => {
  expect(formatMonth("2026-11-30")).toBe("November 2026");
  expect(formatMonths("2026-10-31", "2026-10-31")).toBe("October 2026");
  expect(formatMonths("2026-10-31", "2026-11-30")).toBe(
    "October to November 2026",
  );
  expect(formatMonths("2026-10-31", "2027-03-31")).toBe(
    "October 2026 to March 2027",
  );
});

test("a surplus is called one", () => {
  expect(balanceLabel([5n, 0n])).toBe("Deficit");
  expect(balanceLabel([-5n])).toBe("Surplus");
  expect(balanceLabel([5n, -5n])).toBe("Deficit or surplus");
  expect(balanceWords(-1546529214592n)).toBe("a surplus of $15.47 billion");
  expect(balanceWords(1546529214592n)).toBe("a deficit of $15.47 billion");
});

/** `count` months of a fiscal year, each with outlays of 3 dollars and receipts of 1. */
const yearOf = (fiscalYear: number, count = 12): MoneyMonth[] =>
  fiscalMonths(fiscalYear)
    .slice(0, count)
    .map(({ end }) => ({
      monthEnd: end,
      fiscalYear,
      receipts: "1.00",
      outlays: "3.00",
      deficit: "2.00",
      statementDate: "2026-11-30",
    }));

test("the last complete year has all twelve months", () => {
  const months = [...yearOf(2025), ...yearOf(2026), ...yearOf(2027, 2)];
  expect(completeYear(months)).toEqual({
    fiscalYear: 2026,
    receipts: 1200n,
    outlays: 3600n,
    deficit: 2400n,
    statementDate: "2026-11-30",
  });
  const gap = months.filter(({ monthEnd }) => monthEnd !== "2026-03-31");
  expect(completeYear(gap)?.fiscalYear).toBe(2025);
  expect(completeYear(yearOf(2026, 11))).toBeNull();
  expect(completeYear([])).toBeNull();
});

test("the year so far is compared with the same months of the year before", () => {
  const months = [...yearOf(2026), ...yearOf(2027, 2)];
  expect(yearSoFar(months)).toEqual({
    fiscalYear: 2027,
    count: 2,
    from: "2026-10-31",
    to: "2026-11-30",
    now: {
      receipts: 200n,
      outlays: 600n,
      deficit: 400n,
      statementDate: "2026-11-30",
    },
    before: {
      from: "2025-10-31",
      to: "2025-11-30",
      receipts: 200n,
      outlays: 600n,
      deficit: 400n,
      statementDate: "2026-11-30",
    },
  });
});

test("the same months include a February of another length", () => {
  const months = [...yearOf(2024), ...yearOf(2025, 5)];
  expect(yearSoFar(months)?.before).toMatchObject({
    to: "2024-02-29",
    receipts: 500n,
  });
});

test("there is no year so far after the last month of one, or with a gap in it", () => {
  expect(yearSoFar(yearOf(2026))).toBeNull();
  expect(yearSoFar([])).toBeNull();
  const months = [...yearOf(2026), ...yearOf(2027, 3)];
  const without = (day: string) =>
    yearSoFar(months.filter(({ monthEnd }) => monthEnd !== day));
  expect(without("2026-11-30")).toBeNull();
  // A gap in the year before costs only the comparison.
  expect(without("2025-11-30")).toMatchObject({
    to: "2026-12-31",
    before: null,
  });
  expect(without("2025-02-28")?.before).not.toBeNull();
});

test("the chart places each record by its date, from zero", () => {
  const chart = debtChart([
    { recordDate: "2000-01-01", total: "5000000000000.00" },
    { recordDate: "2025-01-01", total: "20000000000000.00" },
    { recordDate: "2025-12-31", total: "40000000000000.00" },
  ]);
  expect(chart.ticks).toEqual([0, 10, 20, 30, 40]);
  expect(chart.points.map(({ x }) => x)).toEqual([0, 96.17, 100]);
  expect(chart.points.map(({ y }) => y)).toEqual([87.5, 50, 0]);
  expect(chart.path).toBe("M0 87.5L96.17 50L100 0");
  expect(chart.years.map(({ year }) => year)).toEqual([2000, 2010, 2020]);
});

test("a year on the axis stands under its own last day", () => {
  const { points, years } = debtChart(
    ["2018-12-31", "2019-12-31", "2020-12-31", "2021-06-30"].map(
      (recordDate) => ({ recordDate, total: "1.00" }),
    ),
  );
  expect(years).toEqual(
    [2018, 2019, 2020].map((year, index) => ({ year, x: points[index]?.x })),
  );
});

test("the top of the chart is above an amount just over a step", () => {
  const { ticks, points } = debtChart([
    { recordDate: "2025-12-31", total: "38000000000000.00" },
    { recordDate: "2026-12-30", total: "40000000000000.01" },
  ]);
  expect(ticks).toEqual([0, 10, 20, 30, 40, 50]);
  expect(points[1]?.y).toBeCloseTo(20, 1);
});

test("the last record of a year has no point until the newest is 60 days past it", () => {
  const chartOf = (newest: string) =>
    debtChart([
      { recordDate: "2024-12-31", total: "1.00" },
      { recordDate: "2025-12-31", total: "2.00" },
      { recordDate: "2026-12-31", total: "3.00" },
      { recordDate: newest, total: "4.00" },
    ]);
  const daysOf = ({ points }: ReturnType<typeof debtChart>) =>
    points.map(({ recordDate }) => recordDate);
  for (const newest of ["2027-01-04", "2027-03-01"]) {
    const chart = chartOf(newest);
    expect(daysOf(chart)).toEqual(["2024-12-31", "2025-12-31", newest]);
    expect(chart.leftOut).toBe("2026-12-31");
    expect(chart.points.at(-1)).toMatchObject({ amount: 400n, x: 100 });
  }
  const later = chartOf("2027-03-02");
  expect(daysOf(later)).toHaveLength(4);
  expect(later.leftOut).toBeNull();
});

test("one record is a point in the middle", () => {
  expect(
    debtChart([{ recordDate: "2025-12-31", total: "1.00" }]).points,
  ).toMatchObject([{ x: 50 }]);
});

const totals = (receipts: bigint, outlays: bigint) => ({
  receipts,
  outlays,
  deficit: outlays - receipts,
  statementDate: "2026-11-30",
});

test("the deficit is the gap between the money in and the money out", () => {
  expect(budgetBars(totals(300n, 400n))).toEqual({
    receipts: 75,
    outlays: 100,
    gap: { x: 75, width: 25 },
  });
  // A surplus is the same gap after the outlays.
  expect(budgetBars(totals(400n, 100n))).toEqual({
    receipts: 100,
    outlays: 25,
    gap: { x: 25, width: 75 },
  });
  expect(budgetBars(totals(0n, 0n)).gap.width).toBe(0);
});

test("the six bars of two years share one scale", () => {
  const bars = comparisonBars(totals(300n, 400n), totals(100n, 300n));
  expect(bars).toEqual({
    receipts: { now: 75, before: 25 },
    outlays: { now: 100, before: 75 },
    deficit: { now: 25, before: 50 },
  });
  // A surplus has a bar as long as it is large.
  expect(
    comparisonBars(totals(400n, 300n), totals(100n, 300n)).deficit,
  ).toEqual({ now: 25, before: 50 });
});

test("deficits are compared with deficits, and surpluses with surpluses", () => {
  expect(balanceChange(500n, 200n)).toBe(300n);
  expect(balanceChange(-500n, -200n)).toBe(300n);
  expect(balanceChange(-200n, -500n)).toBe(-300n);
  expect(balanceChange(-500n, 200n)).toBeNull();
  expect(balanceChange(200n, -500n)).toBeNull();
});

const line = (number: number, name: string, dollars: string) => ({
  line: number,
  name,
  isTotal: name === "Total",
  fiscalYearToDateAmount: dollars,
});

test("the bars share one scale, with zero where the negative ones end", () => {
  const bars = purposeBars([
    line(1, "A", "300.00"),
    line(2, "B", "-100.00"),
    line(3, "C", "300.00"),
    line(4, "D", "0.00"),
    line(5, "Total", "500.00"),
  ]);
  expect(bars.zero).toBe(25);
  expect(bars.total).toBe(50000n);
  // By amount, and in Treasury's order where two are equal.
  expect(bars.purposes).toEqual([
    { name: "A", amount: 30000n, x: 25, width: 75 },
    { name: "C", amount: 30000n, x: 25, width: 75 },
    { name: "D", amount: 0n, x: 25, width: 0 },
    { name: "B", amount: -10000n, x: 0, width: 25 },
  ]);
  expect(sumOf(bars.purposes.map(({ amount }) => amount))).toBe(bars.total);
  expect(fromCents(bars.total)).toBe("500.00");
});

test("without a negative amount zero is at the left", () => {
  expect(
    purposeBars([line(1, "A", "3.00"), line(2, "Total", "3.00")]).zero,
  ).toBe(0);
});

test("a label in a drawing has the short word", () => {
  expect(shortMoney(toCents("1988325772072.35"))).toBe("$1.99 tn");
  expect(shortMoney(toCents("483356000000.00"))).toBe("$483.36 bn");
  expect(shortMoney(toCents("2000000.00"))).toBe("$2.00 million");
});

test("the complete years are in order, and one with a month missing is left out", () => {
  const months = [...yearOf(2026), ...yearOf(2024), ...yearOf(2025, 11)];
  expect(completeYears(months).map(({ fiscalYear }) => fiscalYear)).toEqual([
    2024, 2026,
  ]);
  expect(completeYears([])).toEqual([]);
});

test("a year between two complete ones is left out with the number of its months", () => {
  // The first and the last are not between two complete ones.
  const months = [
    ...yearOf(2020, 3),
    ...yearOf(2021),
    ...yearOf(2022, 11),
    ...yearOf(2024),
    ...yearOf(2025, 2),
  ];
  expect(leftOutYears(months)).toEqual([
    { fiscalYear: 2022, monthsLoaded: 11 },
    { fiscalYear: 2023, monthsLoaded: 0 },
  ]);
  expect(leftOutYears([...yearOf(2023), ...yearOf(2024)])).toEqual([]);
  expect(leftOutYears([])).toEqual([]);
});

test("a year that is left out keeps its place among the columns", () => {
  const yearWith = (fiscalYear: number) => ({
    fiscalYear,
    receipts: 100n,
    outlays: 200n,
    deficit: 100n,
    statementDate: "",
  });
  const { columns, middleOf } = yearsChart([2020, 2021, 2023].map(yearWith));
  expect(columns.map(({ middle }) => middle)).toEqual([12.5, 37.5, 87.5]);
  expect(middleOf(2022)).toBe(62.5);
  expect(columns[2]?.receiptsBar.x).toBeCloseTo(77.5, 9);
  expect(columns[2]?.balanceBar.width).toBeCloseTo(20, 9);
});

test("the gap between receipts and outlays is as long as the deficit or the surplus", () => {
  const trillion = toCents("1000000000000.00");
  const year = (fiscalYear: number, receipts: bigint, outlays: bigint) => ({
    fiscalYear,
    receipts: receipts * trillion,
    outlays: outlays * trillion,
    deficit: (outlays - receipts) * trillion,
    statementDate: "",
  });
  const { columns, zero, base, ticks } = yearsChart([
    year(2000, 3n, 2n),
    year(2001, 3n, 5n),
  ]);
  const [surplus, deficit] = columns;
  if (!surplus || !deficit) throw new Error("no columns");
  expect(surplus.balanceBar.height).toBeCloseTo(
    surplus.receiptsBar.height - surplus.outlaysBar.height,
    1,
  );
  expect(surplus.balanceBar.y + surplus.balanceBar.height).toBeCloseTo(zero, 9);
  expect(deficit.balanceBar.y).toBe(zero);
  expect(deficit.balanceBar.height).toBeCloseTo(
    deficit.outlaysBar.height - deficit.receiptsBar.height,
    1,
  );
  // The surplus stays below the years, and the deficit above the amounts at the foot.
  expect(surplus.balanceBar.y).toBeGreaterThan(base + 10);
  expect(zero + deficit.balanceBar.height).toBeLessThan(87);
  expect(ticks.map(({ tick }) => tick)).toEqual([0, 2, 4]);
});
