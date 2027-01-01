import { type VoteKind, voteKinds } from "../db/schema";
import type { VoteTally } from "../queries/party-votes";
import type { VoteFilters, VoteKindCount } from "../queries/votes";
import { formatCount, ordinal } from "./format";
import type { Fact } from "./home-facts";
import { monthLabel } from "./party-votes";

// What the list of votes shows besides its rows. The rules are in docs/wiki/votes-pages.md.

/**
 * Whether the parts about the whole Congress belong beside a list: on its first page, and with no
 * filter but the chamber. Each of them counts every vote of a chamber, so beside the votes of one
 * kind or one member it would be read as being about those.
 */
export function coversCongress({
  kind,
  outcome,
  bill,
  member,
  window,
  page,
}: VoteFilters & { page: number }): boolean {
  return page <= 1 && !kind && !outcome && !bill && !member && !window;
}

/** The smallest share of the votes, in percent, whose name still fits on its part of the band. */
const NAMED_SHARE = 10;

/** The kinds from the most votes to the fewest, and those too small for a name on the band. */
export function kindBand(counts: VoteKindCount[]): {
  named: VoteKindCount[];
  rest: VoteKindCount[];
  /** How many votes the rest have together. */
  restCount: number;
} {
  const total = counts.reduce((sum, { count }) => sum + count, 0);
  const sorted = counts
    .filter(({ count }) => count > 0)
    .toSorted(
      (a, b) =>
        b.count - a.count ||
        voteKinds.indexOf(a.kind) - voteKinds.indexOf(b.kind),
    );
  const isNamed = ({ count }: VoteKindCount) =>
    100 * count >= NAMED_SHARE * total;
  const rest = sorted.filter((each) => !isNamed(each));
  return {
    named: sorted.filter(isNamed),
    rest,
    restCount: rest.reduce((sum, { count }) => sum + count, 0),
  };
}

/** The rows before the first callout, those between the two, and the rest. */
export function rowStretches<Row>(rows: Row[]): [Row[], Row[], Row[]] {
  return [rows.slice(0, 5), rows.slice(5, 12), rows.slice(12)];
}

/** How many votes each chamber held, by kind, whatever the month. */
export function heldByKind(
  tallies: VoteTally[],
): { chamber: VoteTally["chamber"]; kind: VoteKind; count: number }[] {
  return tallies.map(({ chamber, kind, votes }) => ({
    chamber,
    kind,
    count: votes,
  }));
}

/** The month with the most roll-call votes, or null if two have as many or none has two. */
export function busiestMonthFact(
  congress: number,
  tallies: VoteTally[],
): Fact | null {
  const months = new Map<string, number>();
  for (const { month, votes } of tallies) {
    months.set(month, (months.get(month) ?? 0) + votes);
  }
  const [first, second] = [...months].toSorted(([, a], [, b]) => b - a);
  if (!first || first[1] < 2 || first[1] === second?.[1]) return null;
  return {
    figure: formatCount(first[1]),
    text: `roll-call votes were held in ${monthLabel(first[0])}. No other month of the ${ordinal(congress)} Congress has as many.`,
  };
}

/**
 * The months of a Congress in rows of a year, as "2025-01". The days of January at its end stand
 * as a thirteenth month in the second row, because a row of their own would be nearly empty.
 */
export function monthRows(months: string[]): string[][] {
  return [months.slice(0, 12), months.slice(12)].filter(
    (row) => row.length > 0,
  );
}
