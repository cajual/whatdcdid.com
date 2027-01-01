import {
  congressEnded,
  congressStarted,
  congressStartYear,
  currentCongress,
  startedCongresses,
} from "../congress/congresses";
import {
  type DayWindow,
  type StageCount,
  type StageFilter,
  stagesOf,
} from "../queries/bills";
import type { Activity, HomeDay } from "../queries/home";
import { billsPath, stageFilterLabel } from "./bills-list";
import type { splitCounts } from "./court-results";
import { formatCount, formatDate, formatDateRange, ordinal } from "./format";
import { formatMonth } from "./president";

// The addresses and the words of the home page. See docs/wiki/home-page.md.

export const WINDOW_DAYS = 30;

/** The day that lies `days` after the UTC day of `now`, as YYYY-MM-DD. */
export function dayAfter(now: Date, days: number): string {
  return new Date(now.getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

/** The 30 days that end on the UTC day of `now`. */
export function homeWindow(now: Date): DayWindow {
  return { from: dayAfter(now, 1 - WINDOW_DAYS), to: dayAfter(now, 0) };
}

/**
 * The covered Congresses that the window touches, oldest first: those that have begun by `now` and
 * had not ended when its first day began, in UTC. The day on which a Congress ends is therefore
 * the last one that it is counted for. When there is none, it is the one a page shows by default.
 */
export function windowCongresses(now: Date): number[] {
  const firstDay = new Date(homeWindow(now).from);
  const touched = startedCongresses(now).filter(
    (congress) => !congressEnded(congress, firstDay),
  );
  return touched.length > 0 ? touched : [currentCongress(now)];
}

/** What the chart of the 30 days counts. */
export const activityWords = {
  label: "Bills with an action",
  house: "House bills",
  senate: "Senate bills",
  rule: "A bill or resolution counts once in the total, and in the chart on each day it had an action.",
  empty: "This site has no bill to count here on any of these 30 days.",
};

/**
 * The lists with exactly the bills that the chart counts, one for each Congress, because a list is
 * of one Congress. When there are several, each link names its Congress and the number.
 */
export function activityLists(
  byCongress: Activity["byCongress"],
  window: DayWindow,
): { text: string; href: string }[] {
  const several = byCongress.length > 1;
  return byCongress.map(({ congress, total }) => ({
    text: several
      ? `List ${formatCount(total)} ${total === 1 ? "bill" : "bills"} from the ${ordinal(congress)} Congress`
      : "List the bills in this chart",
    href: `${billsPath({ congress, window: { event: "moved", ...window } })}#list`,
  }));
}

/**
 * What the window is called. It names the Congress when only one is counted and a reader can
 * choose between two.
 */
export function windowLabel(counted: number[], now: Date): string {
  const [congress, another] = counted;
  return congress !== undefined &&
    another === undefined &&
    startedCongresses(now).length > 1
    ? `Last 30 days in the ${ordinal(congress)} Congress`
    : "Last 30 days in Congress";
}

/** Which two Congresses the chart counts, or null when it counts one. */
export function spanSentence([ended, began]: number[]): string | null {
  if (ended === undefined || began === undefined) return null;
  return `The chart counts bills from two Congresses: the ${ordinal(ended)} ended and the ${ordinal(began)} began on January 3, ${congressStartYear(began)}.`;
}

/** When the Congress ended, or when it began if that is in the window. Null for one in its midst. */
export function congressEdgeSentence(
  congress: number,
  now: Date,
  { from }: DayWindow,
): string | null {
  const name = `The ${ordinal(congress)} Congress`;
  if (congressEnded(congress, now)) {
    return `${name} ended on January 3, ${congressStartYear(congress + 1)}.`;
  }
  return congressStarted(congress, new Date(from))
    ? null
    : `${name} began on January 3, ${congressStartYear(congress)}.`;
}

const sumOf = ({ house, senate }: HomeDay) => house + senate;

/** The chart in words. */
export function chartDescription(
  days: HomeDay[],
  { from, to }: DayWindow,
): string {
  const { label, house, senate } = activityWords;
  const start = `Bar chart of “${label}” by day, from ${formatDateRange(from, to)}, with the bars for “${house}” above the dates and those for “${senate}” below them.`;
  const most = Math.max(...days.map(sumOf));
  if (most === 0) return `${start} There is no bar on any day.`;
  const busiest = days.filter((day) => sumOf(day) === most);
  // The newest of several, which the sentence then does not call the only one.
  const day = busiest.at(-1);
  if (!day) throw new Error("no day has the largest count");
  return `${start} ${busiest.length === 1 ? "The busiest day was" : "One of the busiest days was"} ${formatDate(day.date)}: ${house} ${formatCount(day.house)}, ${senate} ${formatCount(day.senate)}.`;
}

/** What the chart leaves out, and what it may have out of date. */
export function activitySentences({
  notLoaded,
  awaitingUpdate,
}: Pick<Activity, "notLoaded" | "awaitingUpdate">): string[] {
  const label = `“${activityWords.label}”`;
  const bills = (count: number) =>
    `${formatCount(count)} ${count === 1 ? "bill" : "bills"}`;
  return [
    ...(notLoaded > 0
      ? [`${label} leaves out ${bills(notLoaded)} still loading.`]
      : []),
    ...(awaitingUpdate > 0
      ? [
          `For ${bills(awaitingUpdate)} with an update waiting, ${label} goes by the last full load.`,
        ]
      : []),
  ];
}

type Counts = Pick<StageCount, "stage" | "count">[];

/**
 * Whether the ingest has closed the Congress. It does so in its first run after the end, and
 * until then no bill is unfinished. Afterwards a bill that one chamber had passed is, so
 * "Halfway there" would count nearly none.
 */
export function isClosed(counts: Counts): boolean {
  return counts.some(({ stage, count }) => stage === "died" && count > 0);
}

const sum = (counts: Counts) =>
  counts.reduce((total, { count }) => total + count, 0);

export interface Tracker {
  kind: "law" | "half" | "unfinished";
  label: string;
  detail: string;
  /** Which bills it counts. */
  stage: StageFilter;
  count: number;
  href: string;
}

/** Each count is the total of the list at its `href`, which filters by the same stages. */
export function trackers(congress: number, counts: Counts): Tracker[] {
  const tracker = (
    kind: Tracker["kind"],
    label: string,
    detail: string,
    stage: StageFilter,
  ) => ({
    kind,
    label,
    detail,
    stage,
    count: sum(
      counts.filter((counted) => stagesOf(stage).includes(counted.stage)),
    ),
    href: `${billsPath({ congress, stage })}#list`,
  });
  return [
    tracker(
      "law",
      "New laws",
      "Became law, including over a veto",
      "became-law",
    ),
    isClosed(counts)
      ? tracker(
          "unfinished",
          "Unfinished when it ended",
          `Left when the ${ordinal(congress)} Congress ended`,
          "died",
        )
      : tracker(
          "half",
          "Halfway there",
          "Passed one chamber, waiting on the other",
          "passed-one-chamber",
        ),
  ];
}

/**
 * The bills of a closed Congress that are still at a "Passed" stage. The ingest passes over a
 * bill with an update waiting when it closes a Congress, so these all have one.
 */
export function stillPassed(
  congress: number,
  counts: Counts,
): { text: string; href: string }[] {
  if (!isClosed(counts)) return [];
  return (["passed-house", "passed-senate"] as const).flatMap((stage) => {
    const count = sum(counts.filter((counted) => counted.stage === stage));
    if (count === 0) return [];
    return {
      text: `${formatCount(count)} ${count === 1 ? "is" : "are"} still listed as “${stageFilterLabel(stage)}”`,
      href: `${billsPath({ congress, stage })}#list`,
    };
  });
}

/** How many bills the trackers leave out because they are not loaded, or null when none is. */
export function trackersLoading(
  congress: number,
  counts: Counts,
): { text: string; href: string } | null {
  const waiting = sum(counts.filter(({ stage }) => stage === "not-loaded"));
  if (waiting === 0) return null;
  return {
    text: `${formatCount(waiting)} ${waiting === 1 ? "bill" : "bills"} still loading`,
    href: `${billsPath({ congress, stage: "not-loaded" })}#list`,
  };
}

/** The chart of executive orders in words. */
export function ordersDescription(
  towers: { month: string; orders: number }[],
): string {
  const [first] = towers;
  const last = towers.at(-1);
  if (!first || !last) throw new Error("the chart has no month");
  const most = Math.max(...towers.map(({ orders }) => orders));
  const highest = towers.filter(({ orders }) => orders === most);
  return `Bar chart of the executive orders signed in each month from ${formatMonth(first.month)} to ${formatMonth(last.month)}. ${highest.length === 1 ? "The month with the most was" : "One of the months with the most was"} ${formatMonth((highest.at(-1) ?? last).month)}, with ${formatCount(most)}.`;
}

type Split = ReturnType<typeof splitCounts>["rows"][number];

/** The dots of the justices' splits in words. */
export function splitsDescription(rows: Split[]): string {
  return `Opinions by how the justices split: ${rows
    .map(
      ({ forJudgment, against, count }) =>
        `${formatCount(count)} at ${forJudgment} to ${against}`,
    )
    .join(", ")}.`;
}

/** As wide as the name of a split above a single column of dots, where a dot is one wide. */
const narrowestGroup = 3.6;
const groupGap = 1;
/** With few opinions the drawing would otherwise have huge dots. */
const narrowestDrawing = 30;

/**
 * Where the dots of each split stand, in lines of at most `columns`. Every dot has a square of one
 * by one. `ground` is the line between the two sides.
 */
export function splitDots(rows: Split[], columns: number) {
  const spanOf = ({ count }: Split) => Math.max(count, narrowestGroup);
  const most = Math.max(columns, ...rows.map(spanOf));
  const lines: { x: number; span: number; row: Split }[][] = [];
  let x = 0;
  for (const row of rows) {
    const span = spanOf(row);
    const line = lines.at(-1);
    if (!line || x + span > most) {
      lines.push([{ x: 0, span, row }]);
      x = span + groupGap;
    } else {
      line.push({ x, span, row });
      x += span + groupGap;
    }
  }
  const ends = lines.map((line) => {
    const end = line.at(-1);
    return end ? end.x + end.span : 0;
  });
  const width = Math.max(Math.min(columns, narrowestDrawing), ...ends);
  let y = 0;
  const placed = lines.map((groups) => {
    const ground =
      y + Math.max(...groups.map(({ row }) => row.forJudgment)) + 2.5;
    y = ground + Math.max(...groups.map(({ row }) => row.against)) + 0.8;
    return { ground, groups };
  });
  return { width, height: y, lines: placed };
}

/** How dark the tile of a topic is, from 1 to 5, by equal steps up to the largest count. */
export function heatOf(count: number, largest: number): number {
  return count === 0 ? 1 : Math.ceil((5 * count) / largest);
}
