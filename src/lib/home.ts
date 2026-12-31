import {
  congressEnded,
  congressStartYear,
  currentCongress,
  startedCongresses,
} from "../congress/congresses";
import {
  type BillEvent,
  billEvents,
  type DayWindow,
  type StageCount,
  type StageFilter,
  stagesOf,
} from "../queries/bills";
import type { HomeCard, HomeDay, MilestoneLoading } from "../queries/home";
import { billsPath, stageFilterLabel } from "./bills-list";
import { formatCount, formatDate, formatDateRange, ordinal } from "./format";

// The addresses and the words of the home page. See docs/wiki/home-page.md.

export const WINDOW_DAYS = 30;

/** The day that lies `days` after the UTC day of `now`, as YYYY-MM-DD. */
export function dayAfter(now: Date, days: number): string {
  return new Date(now.getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

/** The 30 days that end on the UTC day of `now`, and the 30 before them. */
export function homeWindow(now: Date): {
  window: DayWindow;
  before: DayWindow;
} {
  return {
    window: { from: dayAfter(now, 1 - WINDOW_DAYS), to: dayAfter(now, 0) },
    before: {
      from: dayAfter(now, 1 - 2 * WINDOW_DAYS),
      to: dayAfter(now, -WINDOW_DAYS),
    },
  };
}

/**
 * The covered Congresses that the two windows touch, oldest first: those that have begun by `now`
 * and had not ended when the first day of the earlier window began, in UTC. The day on which a
 * Congress ends is therefore the last one that it is counted for. When there is none, it is the
 * one a page shows by default.
 */
export function windowCongresses(now: Date): number[] {
  const firstDay = new Date(homeWindow(now).before.from);
  const touched = startedCongresses(now).filter(
    (congress) => !congressEnded(congress, firstDay),
  );
  return touched.length > 0 ? touched : [currentCongress(now)];
}

export type CardKey = BillEvent;

/** The card that `?show=` names, or the first one for a value that names none. */
export function parseShow(value: string | undefined): CardKey {
  return billEvents.find((key) => key === value) ?? "moved";
}

/** Shows a card, and keeps the reader at the cards. `congress` only when the address had one. */
export function showPath(show: CardKey, congress?: number): string {
  const params = new URLSearchParams({ show });
  if (congress !== undefined) params.set("congress", String(congress));
  return `/?${params}#activity`;
}

/** The bills list with exactly the bills that a card counts. */
export function cardListPath(
  congress: number,
  key: CardKey,
  window: DayWindow,
): string {
  return `${billsPath({ congress, window: { event: key, ...window } })}#list`;
}

/**
 * The lists with exactly the bills that a card counts, one for each Congress, because a list is
 * of one Congress. When there are several, one without a bill in the window is left out.
 */
export function cardLists(
  { key, byCongress }: Pick<HomeCard, "key" | "byCongress">,
  window: DayWindow,
): { text: string; href: string }[] {
  const several = byCongress.length > 1;
  return byCongress
    .filter(({ total }) => !several || total > 0)
    .map(({ congress, total }) => ({
      text: several
        ? `List ${formatCount(total)} ${total === 1 ? "bill" : "bills"} from the ${ordinal(congress)} Congress`
        : "List the bills in this chart",
      href: cardListPath(congress, key, window),
    }));
}

type CardWords = {
  label: string;
  /** What follows the count in the page's heading. */
  headline: string;
  house: string;
  senate: string;
  /** What one bill counts as. */
  rule: string;
};

const byOrigin = { house: "House bills", senate: "Senate bills" };

export const cardWords: Record<CardKey, CardWords> = {
  moved: {
    label: "Bills with an action",
    headline: "moved",
    ...byOrigin,
    rule: "A bill or resolution counts once in the total, and in the chart on each day it had an action.",
  },
  introduced: {
    label: "Introduced",
    headline: "introduced",
    ...byOrigin,
    rule: "Each bill or resolution counts once, on the day it was introduced.",
  },
  passed: {
    label: "Passed a chamber",
    headline: "passed a chamber",
    house: "Passed the House",
    senate: "Passed the Senate",
    rule: "A bill or resolution that passed both chambers counts once in the total and is in both lines.",
  },
  law: {
    label: "Became law",
    headline: "became law",
    ...byOrigin,
    rule: "Each bill counts once, on the day it became law.",
  },
  failed: {
    label: "Failed a vote",
    headline: "failed a vote",
    house: "Failed a House vote",
    senate: "Failed a Senate vote",
    rule: "A bill or resolution that failed in both chambers counts once in the total and is in both lines.",
  },
};

/** The cards that need roll-call votes, which the site does not have. */
export const cardsNotBuilt = [
  "Roll-call votes",
  "Members voting",
  "Days in session",
];

/** What follows the count in the page's heading, such as "bills moved". */
export function headline(key: CardKey, total: number): string {
  return `${total === 1 ? "bill" : "bills"} ${cardWords[key].headline}`;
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

/** Which two Congresses the cards count, or null when they count one. */
export function spanSentence([ended, began]: number[]): string | null {
  if (ended === undefined || began === undefined) return null;
  return `The cards count bills from two Congresses: the ${ordinal(ended)} ended and the ${ordinal(began)} began on January 3, ${congressStartYear(began)}.`;
}

/**
 * When the Congress ended, or when it began if it did not exist on all of the 30 days before the
 * window, with which the cards compare. Null for a Congress between the two.
 */
export function congressEdgeSentence(
  congress: number,
  now: Date,
  { from }: DayWindow,
): string | null {
  const name = `The ${ordinal(congress)} Congress`;
  if (congressEnded(congress, now)) {
    return `${name} ended on January 3, ${congressStartYear(congress + 1)}.`;
  }
  const year = congressStartYear(congress);
  // The days of the Congress before the window, and with them how many of the 30 it existed on.
  const existed = (Date.parse(from) - Date.UTC(year, 0, 3)) / 86_400_000;
  if (existed >= 30) return null;
  return `${name} began on January 3, ${year}. The cards compare these 30 days with the 30 days before them, and the Congress existed on ${existed > 0 ? existed : "none"} of those.`;
}

const sumOf = ({ house, senate }: HomeDay) => house + senate;

/** The large chart in words. */
export function chartDescription(
  { key, days }: Pick<HomeCard, "key" | "days">,
  { from, to }: DayWindow,
): string {
  const { label, house, senate } = cardWords[key];
  const start = `Line chart of “${label}” by day, from ${formatDateRange(from, to)}, with one line for “${house}” and one for “${senate}”.`;
  const most = Math.max(...days.map(sumOf));
  if (most === 0) return `${start} Both lines are at zero on every day.`;
  const busiest = days.filter((day) => sumOf(day) === most);
  // The newest of several, which the sentence then does not call the only one.
  const day = busiest.at(-1);
  if (!day) throw new Error("no day has the largest count");
  return `${start} ${busiest.length === 1 ? "The busiest day was" : "One of the busiest days was"} ${formatDate(day.date)}: ${house} ${formatCount(day.house)}, ${senate} ${formatCount(day.senate)}.`;
}

/** What the cards that need a bill's detail leave out, and what they may have out of date. */
export function milestoneSentences({
  notLoaded,
  undated,
  awaitingUpdate,
}: MilestoneLoading): string[] {
  const dated = "“Passed a chamber”, “Became law”, and “Failed a vote”";
  const cards = `“${cardWords.moved.label}”, ${dated}`;
  const bills = (count: number, kind = "") =>
    `${formatCount(count)} ${kind}${count === 1 ? "bill" : "bills"}`;
  const sentences = [];
  if (notLoaded > 0) {
    sentences.push(`${cards} leave out ${bills(notLoaded)} still loading.`);
  }
  // Their actions are stored, so the first card counts them.
  if (undated > 0) {
    sentences.push(
      `${dated} leave out ${bills(undated, "loaded ")} whose dates are not filled in yet.`,
    );
  }
  if (awaitingUpdate > 0) {
    sentences.push(
      `For ${bills(awaitingUpdate)} with an update waiting, ${notLoaded > 0 ? "these four cards" : cards} go by the last full load.`,
    );
  }
  return sentences;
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

/** The trackers that count what the site does not have. */
export const trackersNotBuilt = [
  {
    kind: "president",
    label: "Executive orders",
    counts: "Orders signed this term",
  },
  {
    kind: "courts",
    label: "Supreme Court rulings",
    counts: "Cases decided this term",
  },
  {
    kind: "agencies",
    label: "Top jobs unfilled",
    counts: "Posts vacant or held by an acting official",
  },
];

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
