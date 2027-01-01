import type { OpinionRow } from "../queries/courts";
import { justices } from "../supreme-court/justices";
import type { resultCounts, splitCounts } from "./court-results";
import { monthOf } from "./courts";
import { formatCount } from "./format";
import { type Fact, opinionsMonthFact } from "./home-facts";
import { medianOf } from "./norms";

// What the page on the Supreme Court works out from the opinions of a term, besides its lists.
// The rules are in docs/wiki/courts-page.md.

/** The fewest opinions that a share or a "most" is given for. With fewer, one opinion decides it. */
export const ENOUGH = 10;

type Splits = ReturnType<typeof splitCounts>;

/** How many of the counted opinions nobody voted against, and how many were 6 to 3 or 5 to 4. */
export function agreementCounts({ rows }: Splits) {
  const sum = (isCounted: (row: Splits["rows"][number]) => boolean) =>
    rows.filter(isCounted).reduce((total, { count }) => total + count, 0);
  return {
    noneAgainst: sum(({ against }) => against === 0),
    narrow: sum(
      ({ forJudgment, against }) =>
        (forJudgment === 6 && against === 3) ||
        (forJudgment === 5 && against === 4),
    ),
  };
}

/** The split that more opinions had than any other. */
export function commonSplitFact({ read, rows }: Splits): Fact | null {
  const [first, second] = rows.toSorted((a, b) => b.count - a.count);
  return read < ENOUGH || !first || first.count === second?.count
    ? null
    : {
        figure: `${first.forJudgment} to ${first.against}`,
        text: `was the most common split, in ${formatCount(first.count)} of the ${formatCount(read)} opinions with a count of the votes.`,
      };
}

/** The month with the most opinions. A term that is not over can still have more. */
export function busiestMonthFact(
  term: number,
  opinions: OpinionRow[],
  isOver: boolean,
): Fact | null {
  if (opinions.length < ENOUGH) return null;
  const fact = opinionsMonthFact({ term, opinions, counts: null });
  return (
    fact && {
      ...fact,
      text: isOver
        ? fact.text
        : fact.text.replace("opinions", "opinions so far"),
    }
  );
}

/** The results that an opinion of the term had, the most frequent first, with room for a name or not. */
export function resultBand({ read, rows }: ReturnType<typeof resultCounts>) {
  return rows
    .filter(({ count }) => count > 0)
    .toSorted((a, b) => b.count - a.count)
    .map((row) => ({ ...row, isNamed: 10 * row.count >= read }));
}

export interface MajorityShare {
  name: string;
  /** As "Chief Justice Roberts". */
  fullName: string;
  /** The opinions whose whole text the justice joined or wrote. */
  part: number;
  /** Those the justice took part in. */
  whole: number;
}

/**
 * How often each justice was in the majority, the furthest from the median first, or null if the
 * site has read too few positions or nobody differs. Only opinions with every position count.
 */
export function majorityNorm(opinions: Pick<OpinionRow, "positions">[]): {
  read: number;
  median: number;
  shares: MajorityShare[];
  /** How many justices took part in too few of those opinions for a share. */
  leftOut: number;
  /** The one furthest from the median, unless several are as far. */
  furthest: MajorityShare | null;
} | null {
  const read = opinions.filter(({ positions }) => positions.length > 0);
  const shares = [...justices].flatMap(([code, { title, name }]) => {
    const own = read.flatMap(({ positions }) =>
      positions.filter(
        ({ justiceCode, position }) =>
          justiceCode === code && position !== "did-not-take-part",
      ),
    );
    return own.length < ENOUGH
      ? []
      : [
          {
            name,
            fullName: `${title} ${name}`,
            part: own.filter(({ position }) => position === "majority").length,
            whole: own.length,
          },
        ];
  });
  const median = medianOf(shares.map(({ part, whole }) => part / whole));
  if (median === null) return null;
  const distance = ({ part, whole }: MajorityShare) =>
    Math.abs(part / whole - median);
  const sorted = shares.toSorted((a, b) => distance(b) - distance(a));
  const [first, second] = sorted;
  if (!first || distance(first) === 0) return null;
  return {
    read: read.length,
    median,
    shares: sorted,
    leftOut:
      new Set(
        read.flatMap(({ positions }) =>
          positions.map(({ justiceCode }) => justiceCode),
        ),
      ).size - shares.length,
    furthest: second && distance(first) === distance(second) ? null : first,
  };
}

/** The fewest opinions before the callout on the justices, which stands between two months. */
const FIRST_STRETCH = 5;

/** The opinions by month, the newest first, before the callout and after it. */
export function opinionStretches(
  opinions: OpinionRow[],
): [string, OpinionRow[]][][] {
  const months = [
    ...Map.groupBy(opinions, ({ decidedOn }) => monthOf(decidedOn)),
  ];
  let before = 0;
  const first = months.findIndex(([, decided]) => {
    before += decided.length;
    return before >= FIRST_STRETCH;
  });
  const end = first === -1 ? months.length : first + 1;
  return [months.slice(0, end), months.slice(end)];
}
