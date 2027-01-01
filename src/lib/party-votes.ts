import { congressEnded, congressStartYear } from "../congress/congresses";
import { type Chamber, chambers, type VoteKind, voteKinds } from "../db/schema";
import type { DayWindow } from "../queries/bills";
import type { VoteTally } from "../queries/party-votes";
import { chamberNames, formatCount } from "./format";
import { voteKindLabels } from "./votes";

// The figures and words of the page on how the parties voted. The definitions
// are in docs/wiki/party-votes.md.

/** The kinds in which nobody votes yes or no. */
export const uncountedKinds: VoteKind[] = ["quorum", "election"];

export type VoteSum = Pick<VoteTally, "votes" | "counted" | "partyLine">;

type Filters = { chamber?: Chamber | undefined; kind?: VoteKind | undefined };

/** The rows that the filters allow. */
export function tallied<Row extends { chamber: Chamber; kind: VoteKind }>(
  rows: Row[],
  { chamber, kind }: Filters,
): Row[] {
  return rows.filter(
    (row) =>
      (!chamber || row.chamber === chamber) && (!kind || row.kind === kind),
  );
}

export function sumOf(tallies: VoteSum[]): VoteSum {
  const sum = { votes: 0, counted: 0, partyLine: 0 };
  for (const { votes, counted, partyLine } of tallies) {
    sum.votes += votes;
    sum.counted += counted;
    sum.partyLine += partyLine;
  }
  return sum;
}

/**
 * The whole percentage of the possible votes that were cast, with a half rounded up, or null
 * when there were none. In whole numbers, so that a half is exact.
 */
export function shareOf({
  cast,
  possible,
}: {
  cast: number;
  possible: number;
}): number | null {
  if (possible === 0) return null;
  return Math.floor((200 * cast + possible) / (2 * possible));
}

const shareOfSum = ({ counted, partyLine }: VoteSum) =>
  shareOf({ cast: partyLine, possible: counted });

export function partyLineFigure(sum: VoteSum): string {
  const { counted, partyLine } = sum;
  if (counted === 0) return "No votes counted";
  return `${formatCount(partyLine)} of ${formatCount(counted)} ${counted === 1 ? "vote" : "votes"} (${shareOfSum(sum)}%)`;
}

export function leftOutSentence({ votes, counted }: VoteSum): string | null {
  const leftOut = votes - counted;
  if (leftOut === 0) return null;
  return `${formatCount(leftOut)} more ${leftOut === 1 ? "vote is" : "votes are"} left out.`;
}

/** The same for the grid, which gives no number for them in the boxes. */
export function leftOutOfBoxesSentence({
  votes,
  counted,
}: VoteSum): string | null {
  const leftOut = votes - counted;
  if (leftOut === 0) return null;
  return `${formatCount(leftOut)} ${leftOut === 1 ? "vote is" : "votes are"} left out of the boxes.`;
}

/**
 * The months of a Congress up to the present one, as "2025-01". The two or three days in January
 * at its end are only there if a vote was held on one.
 */
export function monthsShown(
  congress: number,
  now: Date,
  tallies: Pick<VoteTally, "month">[],
): string[] {
  const start = congressStartYear(congress);
  const all = [start, start + 1, start + 2].flatMap((year) =>
    Array.from(
      { length: year === start + 2 ? 1 : 12 },
      (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`,
    ),
  );
  const last = congressEnded(congress, now)
    ? `${start + 1}-12`
    : now.toISOString().slice(0, 7);
  return all.filter(
    (month) => month <= last || tallies.some((tally) => tally.month === month),
  );
}

const monthFormats = {
  long: new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }),
  short: new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }),
};

/** "2025-02" as "February 2025" or "Feb 2025". */
export function monthLabel(
  month: string,
  length: keyof typeof monthFormats = "long",
): string {
  return monthFormats[length].format(new Date(`${month}-01`));
}

/** The first and the last day of a month. */
export function monthWindow(month: string): DayWindow {
  const [year = 0, number = 0] = month.split("-").map(Number);
  // Day 0 of the next month, which counts from 0.
  const last = new Date(Date.UTC(year, number, 0));
  return { from: `${month}-01`, to: last.toISOString().slice(0, 10) };
}

/** The share of party-line votes in each month, or null for a month in which none is counted. */
export function sharesByMonth(
  months: string[],
  tallies: VoteTally[],
): (number | null)[] {
  const byMonth = Map.groupBy(tallies, ({ month }) => month);
  return months.map((month) => shareOfSum(sumOf(byMonth.get(month) ?? [])));
}

export interface GridColumn extends Filters {
  label: string;
}

export interface GridCell {
  column: GridColumn;
  /** All of them, as in the list that the box leads to. */
  votes: number;
  /** Those that the share is of. */
  counted: number;
  /** Null when no vote is counted. */
  share: number | null;
}

/** Months by kind of vote, or by chamber once a kind is chosen. A column without votes is left out. */
export function gridOf(
  months: string[],
  tallies: VoteTally[],
  filters: Filters,
): {
  columns: GridColumn[];
  rows: { month: string; cells: GridCell[] }[];
} {
  const shown = tallied(tallies, filters).filter(
    ({ kind }) => !uncountedKinds.includes(kind),
  );
  const { chamber, kind } = filters;
  const all: GridColumn[] = kind
    ? chambers.map((each) => ({
        label: chamberNames[each],
        chamber: each,
        kind,
      }))
    : voteKinds.map((each) => ({
        label: voteKindLabels[each],
        chamber,
        kind: each,
      }));
  const columns = all.filter((column) => tallied(shown, column).length > 0);
  const byMonth = Map.groupBy(shown, ({ month }) => month);
  return {
    columns,
    rows: months.map((month) => ({
      month,
      cells: columns.map((column) => {
        const sum = sumOf(tallied(byMonth.get(month) ?? [], column));
        const { votes, counted } = sum;
        return { column, votes, counted, share: shareOfSum(sum) };
      }),
    })),
  };
}

/** What each shade of the grid stands for, from the lightest to the darkest. */
export const shadeLabels = ["0–19%", "20–39%", "40–59%", "60–79%", "80–100%"];

export function shadeOf(share: number): number {
  return Math.min(4, Math.floor(share / 20));
}

/**
 * The share of votes with the own party has a decimal, because most are close together. Only all
 * of them are 100.0%, and only none are 0.0%.
 */
export function shareText(
  share: { part: number; whole: number } | null,
): string {
  if (share === null) return "";
  const { part, whole } = share;
  const percent = (100 * part) / whole;
  if (part === 0 || part === whole) return `${percent.toFixed(1)}%`;
  return `${Math.min(99.9, Math.max(0.1, percent)).toFixed(1)}%`;
}
