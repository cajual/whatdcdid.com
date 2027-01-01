import type {
  treasuryDebt,
  treasuryMonths,
  treasuryOutlaysByFunction,
} from "../db/schema";
import { sumOf, toCents } from "../treasury/cents";
import { fiscalMonths } from "../treasury/schemas";
import { axisTicks } from "./chart";

// The words and figures of the page on money. See docs/wiki/money-page.md. Amounts are whole
// cents, so that every sum is exact; only the places in a drawing are JavaScript numbers.

const minus = "\u2212";
const compare = (a: bigint, b: bigint) => (a < b ? -1 : Number(a > b));
const sizeOf = (cents: bigint) => (cents < 0n ? -cents : cents);

const million = 100_000_000n;
const scales = [
  { name: "million", cents: million },
  { name: "billion", cents: 1000n * million },
  { name: "trillion", cents: 1_000_000n * million },
];

/** "$40.90 trillion", with two digits at every size. An amount below a million is given exactly. */
export function formatMoney(cents: bigint): string {
  if (sizeOf(cents) < million) return formatExactMoney(cents);
  let text = "";
  for (const scale of scales) {
    // In hundredths of the scale. Half is rounded up, away from zero.
    const unit = scale.cents / 100n;
    const hundredths = (sizeOf(cents) + unit / 2n) / unit;
    text = `${formatExactMoney(cents < 0n ? -hundredths : hundredths)} ${scale.name}`;
    // Checked after rounding, so that 999.995 billion is 1.00 trillion.
    if (hundredths < 100_000n) break;
  }
  return text;
}

/** "$40.90 tn", for a label in a drawing. The note beside the drawing explains it. */
export const shortMoney = (cents: bigint): string =>
  formatMoney(cents).replace(" trillion", " tn").replace(" billion", " bn");

/** "$40,902,130,961,921.10" */
export function formatExactMoney(cents: bigint): string {
  const size = sizeOf(cents);
  const rest = String(size % 100n).padStart(2, "0");
  return `${cents < 0n ? minus : ""}$${(size / 100n).toLocaleString("en-US")}.${rest}`;
}

/** How an amount compares with one before it, to be followed by what that one is. */
export function changeWords(amount: bigint, before: bigint): string {
  if (amount === before) return "the same as";
  return `${formatMoney(sizeOf(amount - before))} ${amount > before ? "more" : "less"} than`;
}

/** What to call outlays less receipts, which is below zero for a surplus. */
export function balanceLabel(deficits: bigint[]): string {
  if (deficits.every((deficit) => deficit >= 0n)) return "Deficit";
  return deficits.every((deficit) => deficit < 0n)
    ? "Surplus"
    : "Deficit or surplus";
}

/** "a deficit of $1.99 trillion" */
export function balanceWords(deficit: bigint): string {
  return `a ${deficit < 0n ? "surplus" : "deficit"} of ${formatMoney(sizeOf(deficit))}`;
}

const monthFormat = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** The month of a day, as "November 2026". */
export function formatMonth(day: string): string {
  return monthFormat.format(new Date(day));
}

/** "October to November 2026", naming a year twice only if it changes. */
export function formatMonths(from: string, to: string): string {
  const [first, last] = [formatMonth(from), formatMonth(to)];
  if (first === last) return first;
  return from.slice(0, 4) === to.slice(0, 4)
    ? `${first.replace(/ \d+$/, "")} to ${last}`
    : `${first} to ${last}`;
}

export type MoneyMonth = Omit<typeof treasuryMonths.$inferSelect, "fetchedAt">;

export interface Totals {
  receipts: bigint;
  outlays: bigint;
  deficit: bigint;
  /** The newest statement that a month comes from. */
  statementDate: string;
}

/** The first `count` months of a fiscal year added up, or null if one of them is not stored. */
function totalsOf(
  months: MoneyMonth[],
  fiscalYear: number,
  count: number,
): Totals | null {
  const ends = fiscalMonths(fiscalYear)
    .slice(0, count)
    .map(({ end }) => end);
  const counted = months.filter(({ monthEnd }) => ends.includes(monthEnd));
  if (counted.length !== count) return null;
  const sum = (key: "receipts" | "outlays" | "deficit") =>
    sumOf(counted.map((month) => toCents(month[key])));
  return {
    receipts: sum("receipts"),
    outlays: sum("outlays"),
    deficit: sum("deficit"),
    statementDate:
      counted
        .map(({ statementDate }) => statementDate)
        .toSorted()
        .at(-1) ?? "",
  };
}

export type FiscalYear = Totals & { fiscalYear: number };

/** The fiscal years of which all twelve months are stored, oldest first. */
export function completeYears(months: MoneyMonth[]): FiscalYear[] {
  const years = new Set(months.map(({ fiscalYear }) => fiscalYear));
  return [...years]
    .toSorted((a, b) => a - b)
    .flatMap((fiscalYear) => {
      const totals = totalsOf(months, fiscalYear, 12);
      return totals ? { fiscalYear, ...totals } : [];
    });
}

/** A fiscal year between two complete ones of which not every month is stored. */
export interface LeftOutYear {
  fiscalYear: number;
  monthsLoaded: number;
}

export function leftOutYears(months: MoneyMonth[]): LeftOutYear[] {
  const complete = completeYears(months).map(({ fiscalYear }) => fiscalYear);
  const [first, last] = [complete[0], complete.at(-1)];
  if (first === undefined || last === undefined) return [];
  return Array.from({ length: last - first + 1 }, (_, index) => first + index)
    .filter((fiscalYear) => !complete.includes(fiscalYear))
    .map((fiscalYear) => ({
      fiscalYear,
      monthsLoaded: months.filter((month) => month.fiscalYear === fiscalYear)
        .length,
    }));
}

/** "3 months loaded", for a year that is not complete. */
export const loadedWords = (monthsLoaded: number) =>
  monthsLoaded === 0
    ? "no month loaded"
    : `${monthsLoaded} ${monthsLoaded === 1 ? "month" : "months"} loaded`;

/** The newest of them. */
export const completeYear = (months: MoneyMonth[]): FiscalYear | null =>
  completeYears(months).at(-1) ?? null;

export interface YearSoFar {
  fiscalYear: number;
  /** How many months are in it, from October on. */
  count: number;
  from: string;
  to: string;
  now: Totals;
  /** The same months of the year before, if they are all stored. */
  before: (Totals & { from: string; to: string }) | null;
}

/** The fiscal year of the newest month, unless that month ends it or one before it is missing. */
export function yearSoFar(months: MoneyMonth[]): YearSoFar | null {
  const newest = months.toSorted((a, b) =>
    b.monthEnd.localeCompare(a.monthEnd),
  )[0];
  if (!newest) return null;
  const { fiscalYear, monthEnd } = newest;
  const count =
    fiscalMonths(fiscalYear).findIndex(({ end }) => end === monthEnd) + 1;
  const now = totalsOf(months, fiscalYear, count);
  if (!now || count === 12) return null;
  const rangeOf = (year: number) => {
    const ends = fiscalMonths(year).map(({ end }) => end);
    return { from: ends[0] ?? "", to: ends[count - 1] ?? "" };
  };
  const before = totalsOf(months, fiscalYear - 1, count);
  return {
    fiscalYear,
    count,
    ...rangeOf(fiscalYear),
    now,
    before: before && { ...rangeOf(fiscalYear - 1), ...before },
  };
}

/** "first 2 months". Not "so far": the year can be over before its last statement is loaded. */
export const firstMonthsWords = (count: number) =>
  count === 1 ? "first month" : `first ${count} months`;

/** `part` of `whole` from 0 to 100, for a place in a drawing. */
export const percent = (part: bigint, whole: bigint) =>
  Number((part * 10_000n) / whole) / 100;

type Amounts = Pick<Totals, "receipts" | "outlays" | "deficit">;

/**
 * Money in and money out on one scale from 0 to 100. The gap between them, the deficit or the
 * surplus, starts where the shorter bar ends.
 */
export function budgetBars({ receipts, outlays, deficit }: Amounts) {
  const longest = (receipts > outlays ? receipts : outlays) || 1n;
  const shorter = receipts < outlays ? receipts : outlays;
  return {
    receipts: percent(receipts, longest),
    outlays: percent(outlays, longest),
    gap: {
      x: percent(shorter, longest),
      width: percent(sizeOf(deficit), longest),
    },
  };
}

/** The widths of the bars of two periods, all six on one scale from 0 to 100. */
export function comparisonBars(now: Amounts, before: Amounts) {
  const longest =
    [now, before]
      .flatMap((each) => [each.receipts, each.outlays, sizeOf(each.deficit)])
      .toSorted(compare)
      .at(-1) || 1n;
  const pair = (key: keyof Amounts) => ({
    now: percent(sizeOf(now[key]), longest),
    before: percent(sizeOf(before[key]), longest),
  });
  return {
    receipts: pair("receipts"),
    outlays: pair("outlays"),
    deficit: pair("deficit"),
  };
}

/** How much larger a deficit or a surplus is than the one before. Null if one is each. */
export function balanceChange(now: bigint, before: bigint): bigint | null {
  return now < 0n === before < 0n ? sizeOf(now) - sizeOf(before) : null;
}

export type DebtPoint = Pick<
  typeof treasuryDebt.$inferSelect,
  "recordDate" | "total"
>;

const dayLength = 86_400_000;

/**
 * The line of the debt in a box of 100 by 100. `all` has the last record of each calendar year, in
 * the order of their dates, and so the newest record last. Until that is 60 days past the one
 * before, the one before has no point, because the two would stand on top of each other.
 */
export function debtChart(all: DebtPoint[]) {
  const [before, newest] = all.slice(-2);
  const isNear =
    before !== undefined &&
    newest !== undefined &&
    Date.parse(newest.recordDate) - Date.parse(before.recordDate) <=
      60 * dayLength;
  const records = isNear ? [...all.slice(0, -2), newest] : all;
  const trillion = 1_000_000n * million;
  const amounts = records.map(({ total }) => toCents(total));
  const largest = amounts.toSorted(compare).at(-1) ?? 0n;
  // Rounded up, so that the line never leaves the chart.
  const ticks = axisTicks(Number((largest + trillion - 1n) / trillion), 5);
  const top = BigInt(ticks.at(-1) ?? 1) * trillion;
  const start = Date.parse(records[0]?.recordDate ?? "");
  const length = Date.parse(records.at(-1)?.recordDate ?? "") - start;
  const xOf = (day: string) =>
    length > 0
      ? Math.round((10_000 * (Date.parse(day) - start)) / length) / 100
      : 50;
  const points = records.map(({ recordDate }, index) => ({
    recordDate,
    amount: amounts[index] ?? 0n,
    x: xOf(recordDate),
    y: percent(top - (amounts[index] ?? 0n), top),
  }));
  const [first, last] = [records[0], records.at(-1)].map((record) =>
    Number(record?.recordDate.slice(0, 4)),
  ) as [number, number];
  const step = last - first > 20 ? 10 : last - first > 8 ? 5 : 1;
  return {
    /** The day of the record without a point. */
    leftOut: isNear ? before.recordDate : null,
    /** In trillions of dollars. */
    ticks,
    points,
    path: points
      .map(({ x, y }, index) => `${index === 0 ? "M" : "L"}${x} ${y}`)
      .join(""),
    /** Where the years that the axis names end, which is where their own points stand. */
    years: Array.from({ length: last - first + 1 }, (_, index) => first + index)
      .filter((year) => year % step === 0)
      .map((year) => ({ year, x: xOf(`${year}-12-31`) }))
      .filter(({ x }) => x <= 100),
  };
}

/**
 * The fiscal years as columns in a box of 100 by 100: receipts and outlays above, then a band for
 * the years, and under it a line from which a surplus goes up and a deficit down. All of them are
 * on one scale, so that the gap between the first two bars is as long as the third. A year that is
 * not among them but lies between two of them keeps an empty place.
 */
export function yearsChart(years: FiscalYear[]) {
  // Free above the bars, for the years, and for the amounts at the foot.
  const room = { above: 4, years: 11, foot: 14 };
  const most = (amounts: bigint[]) => [0n, ...amounts].toSorted(compare).at(-1);
  const largest =
    most(years.flatMap(({ receipts, outlays }) => [receipts, outlays])) ?? 0n;
  const surplus = most(years.map(({ deficit }) => -deficit)) ?? 0n;
  const whole =
    largest + surplus + (most(years.map(({ deficit }) => deficit)) ?? 0n) || 1n;
  const scale = (100 - room.above - room.years - room.foot) / 100;
  const heightOf = (amount: bigint) => percent(amount, whole) * scale;
  const base = room.above + heightOf(largest);
  const zero = base + room.years + heightOf(surplus);
  const first = years[0]?.fiscalYear ?? 0;
  const slot = 100 / ((years.at(-1)?.fiscalYear ?? 0) - first + 1);
  const middleOf = (fiscalYear: number) => (fiscalYear - first + 0.5) * slot;
  const trillion = 1_000_000n * million;
  return {
    /** Where receipts and outlays start, and where the deficit and the surplus do. */
    base,
    zero,
    middleOf,
    /** In trillions of dollars. */
    ticks: axisTicks(Number(largest / trillion) + 1, 4)
      .map((tick) => ({ tick, y: base - heightOf(BigInt(tick) * trillion) }))
      .filter(({ y }) => y >= 0),
    columns: years.map((year) => {
      const index = year.fiscalYear - first;
      const size = heightOf(sizeOf(year.deficit));
      return {
        ...year,
        middle: middleOf(year.fiscalYear),
        receiptsBar: {
          x: (index + 0.1) * slot,
          y: base - heightOf(year.receipts),
          width: 0.38 * slot,
          height: heightOf(year.receipts),
        },
        outlaysBar: {
          x: (index + 0.52) * slot,
          y: base - heightOf(year.outlays),
          width: 0.38 * slot,
          height: heightOf(year.outlays),
        },
        balanceBar: {
          x: (index + 0.1) * slot,
          y: year.deficit < 0n ? zero - size : zero,
          width: 0.8 * slot,
          height: size,
        },
      };
    }),
  };
}

export type OutlayRow = Pick<
  typeof treasuryOutlaysByFunction.$inferSelect,
  "line" | "name" | "isTotal" | "fiscalYearToDateAmount"
>;

/** The purposes of one statement by amount, each with the place of its bar from 0 to 100. */
export function purposeBars(rows: OutlayRow[]) {
  const amounts = rows
    .map(({ fiscalYearToDateAmount, ...row }) => ({
      ...row,
      amount: toCents(fiscalYearToDateAmount),
    }))
    .toSorted((a, b) => compare(b.amount, a.amount) || a.line - b.line);
  const purposes = amounts.filter(({ isTotal }) => !isTotal);
  const total = sumOf(
    amounts.filter(({ isTotal }) => isTotal).map(({ amount }) => amount),
  );
  const inOrder = [0n, ...purposes.map(({ amount }) => amount)].toSorted(
    compare,
  );
  const [least = 0n, most = 0n] = [inOrder[0], inOrder.at(-1)];
  const span = most - least || 1n;
  const zero = percent(-least, span);
  return {
    /** Where the bars start. Those below zero end there. */
    zero,
    total,
    purposes: purposes.map(({ name, amount }) => ({
      name,
      amount,
      x: amount < 0n ? percent(amount - least, span) : zero,
      width: percent(sizeOf(amount), span),
    })),
  };
}
