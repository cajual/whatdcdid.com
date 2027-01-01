import { toCents } from "../treasury/cents";
import { formatDate } from "./format";
import type { Fact } from "./home-facts";
import { type DebtPoint, type FiscalYear, formatMoney } from "./money";
import { medianOf } from "./norms";

// The callouts of the page on money. Each is arithmetic on stored amounts, says which dates or
// years it compares, and is left out when the records cannot settle it. What the page must not say
// is in docs/wiki/money-page.md.

const notAdjusted = "Amounts are not adjusted for inflation.";

const sizeOf = (cents: bigint) => (cents < 0n ? -cents : cents);

/** How much the debt changed between the two newest records, for each day between them. */
export function debtPaceFact(
  newest: DebtPoint,
  previous: DebtPoint | null,
): Fact | null {
  if (!previous) return null;
  const change = toCents(newest.total) - toCents(previous.total);
  const days =
    (Date.parse(newest.recordDate) - Date.parse(previous.recordDate)) /
    86_400_000;
  if (change === 0n) return null;
  const did = change > 0n ? "rose" : "fell";
  const between = `from ${formatDate(previous.recordDate)} to ${formatDate(newest.recordDate)}, the two newest records`;
  return {
    figure: formatMoney(sizeOf(change) / BigInt(days)),
    text:
      days === 1
        ? `is how much the debt ${did} in one day, ${between}. ${notAdjusted}`
        : `a day is how much the debt ${did} on average ${between}. ${notAdjusted}`,
  };
}

/** How many times the first point of the chart the newest one is, if it is clearly more. */
export function debtGrowthFact(points: DebtPoint[]): Fact | null {
  const [first, last] = [points[0], points.at(-1)];
  if (!first || !last) return null;
  const [before, after] = [toCents(first.total), toCents(last.total)];
  if (before <= 0n) return null;
  const tenths = (after * 10n + before / 2n) / before;
  if (tenths < 11n) return null;
  return {
    figure: `${tenths / 10n}.${tenths % 10n} times`,
    text: `as large: the debt was ${formatMoney(before)} on ${formatDate(first.recordDate)} and ${formatMoney(after)} on ${formatDate(last.recordDate)}. ${notAdjusted}`,
  };
}

/** "of the 13 complete ones this site has loaded, 2014 to 2026" */
const ofYears = (years: FiscalYear[]) =>
  `of the ${years.length} complete ones this site has loaded, ${years[0]?.fiscalYear} to ${years.at(-1)?.fiscalYear}`;

/** The year with the largest deficit, unless two are equal or there is nothing to compare. */
export function largestDeficitFact(years: FiscalYear[]): Fact | null {
  const [first, second] = years.toSorted((a, b) =>
    a.deficit === b.deficit ? 0 : a.deficit < b.deficit ? 1 : -1,
  );
  if (!first || !second || first.deficit <= 0n) return null;
  if (first.deficit === second.deficit) return null;
  return {
    figure: String(first.fiscalYear),
    text: `is the fiscal year with the largest deficit ${ofYears(years)}: ${formatMoney(first.deficit)}. ${notAdjusted}`,
  };
}

/** The last year in which more came in than went out, if one is stored. */
export function lastSurplusFact(years: FiscalYear[]): Fact | null {
  const last = years.findLast(({ deficit }) => deficit < 0n);
  if (!last || years.length < 2) return null;
  return {
    figure: String(last.fiscalYear),
    text: `is the last fiscal year with a surplus ${ofYears(years)}: ${formatMoney(-last.deficit)}. ${notAdjusted}`,
  };
}

export interface DeficitNorm {
  year: FiscalYear;
  /** In cents. Both are exact as numbers up to 90 trillion dollars. */
  value: number;
  median: number;
  /** Whether they are at least a quarter of the median apart. */
  isFar: boolean;
}

/**
 * The deficit of the newest year beside the median of all complete years. The scale starts at zero,
 * so there is none if either is a surplus, and two years have no middle one.
 */
export function deficitNorm(years: FiscalYear[]): DeficitNorm | null {
  const year = years.at(-1);
  if (!year || years.length < 3) return null;
  const value = Number(year.deficit);
  const median = medianOf(years.map(({ deficit }) => Number(deficit)));
  if (median === null || median <= 0 || value < 0) return null;
  return {
    year,
    value,
    median,
    isFar: Math.abs(value - median) >= median / 4,
  };
}
