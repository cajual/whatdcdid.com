import {
  type PresidentialDocumentKind,
  presidentialDocumentKinds,
} from "../db/schema";
import type { MonthCount, TermFacts } from "../queries/president";
import { formatCount, formatDate } from "./format";
import type { Fact } from "./home-facts";
import { medianOf } from "./norms";
import { type ChartMonth, countOf, formatMonth } from "./president";

// What the president's page shows of the whole term besides its rows. The rules are in
// docs/wiki/president-page.md.

/**
 * Whether the parts about the whole term belong beside a list: on its first page, and without a
 * filter. Beside the documents of one kind they would be read as being about those.
 */
export function coversTerm({
  kind,
  page,
}: {
  kind?: PresidentialDocumentKind | undefined;
  page: number;
}): boolean {
  return page <= 1 && !kind;
}

/** The month with the most documents, or null if two have as many or none has two. */
export function busiestMonthFact(months: ChartMonth[]): Fact | null {
  const [first, second] = months.toSorted((a, b) => b.total - a.total);
  if (!first || first.total < 2 || first.total === second?.total) return null;
  return {
    figure: formatCount(first.total),
    text: `documents are from ${formatMonth(first.month)}. No other month on this page has as many.`,
  };
}

export function busiestDayFact({ busiestDay }: TermFacts): Fact | null {
  if (!busiestDay || busiestDay.count < 2) return null;
  return {
    figure: formatCount(busiestDay.count),
    text: `documents were signed on ${formatDate(busiestDay.day)}. No other day on this page has as many.`,
  };
}

export function emergencyFact(
  { emergencyNotices }: TermFacts,
  months: MonthCount[],
): Fact | null {
  return emergencyNotices < 2
    ? null
    : {
        figure: formatCount(emergencyNotices),
        text: `of the ${formatCount(countOf(months, "notice"))} notices continue a national emergency declared earlier.`,
      };
}

export function revokingFact(
  { revokingOrders }: TermFacts,
  months: MonthCount[],
): Fact | null {
  return revokingOrders < 2
    ? null
    : {
        figure: formatCount(revokingOrders),
        text: `of the ${formatCount(countOf(months, "executive-order"))} executive orders revoke an earlier document or part of one, by the Federal Register's notes.`,
      };
}

export interface KindShare {
  kind: PresidentialDocumentKind;
  count: number;
  /** "43%", or "under 1%". */
  share: string;
}

/** Every kind that has a document, the largest first. */
export function kindShares(months: MonthCount[]): KindShare[] {
  const total = countOf(months);
  return presidentialDocumentKinds
    .map((kind) => ({ kind, count: countOf(months, kind) }))
    .filter(({ count }) => count > 0)
    .toSorted((a, b) => b.count - a.count)
    .map(({ kind, count }) => ({ kind, count, share: percent(count, total) }));
}

/** Only all of them are 100%. */
function percent(part: number, whole: number): string {
  const share = (100 * part) / whole;
  if (share < 1) return "under 1%";
  return `${part === whole ? 100 : Math.min(99, Math.round(share))}%`;
}

export interface MonthNorm {
  /** Of the finished months. */
  median: number;
  /** The month furthest from the median, the newest finished one, and the one that is not over. */
  rows: { name: string; month: string; total: number }[];
  /** How many more months are as far from the median as the first row. */
  others: number;
}

/** Fewer finished months than this have no usual number. */
const FEWEST_MONTHS = 3;

/**
 * The documents of a few months beside those of the median month. A month that is not over has no
 * full number yet, so it counts for neither the median nor the distance. It is left out while it
 * has no document, because that can mean that none is published yet.
 */
export function monthNorm(months: ChartMonth[], now: Date): MonthNorm | null {
  const thisMonth = now.toISOString().slice(0, 7);
  const finished = months.filter(({ month }) => month < thisMonth);
  const median = medianOf(finished.map(({ total }) => total));
  const newest = finished.at(-1);
  if (median === null || !newest || finished.length < FEWEST_MONTHS) {
    return null;
  }
  const distance = ({ total }: ChartMonth) => Math.abs(total - median);
  const most = Math.max(...finished.map(distance));
  if (most === 0) return null;
  const furthest = finished.filter((month) => distance(month) === most);
  const [first = newest] = furthest;
  const current = months.find(({ month }) => month === thisMonth);
  return {
    median,
    rows: [
      { name: "Furthest from the median", ...first },
      ...(newest === first
        ? []
        : [{ name: "The newest finished month", ...newest }]),
      ...(current && current.total > 0
        ? [{ name: "This month so far", ...current }]
        : []),
    ].map(({ name, month, total }) => ({ name, month, total })),
    others: furthest.length - 1,
  };
}
