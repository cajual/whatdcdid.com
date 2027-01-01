import { describe, expect, test } from "vitest";
import {
  activityLists,
  activitySentences,
  chartDescription,
  congressEdgeSentence,
  heatOf,
  homeWindow,
  ordersDescription,
  spanSentence,
  splitDots,
  splitsDescription,
  trackers,
  windowCongresses,
  windowLabel,
} from "./home";

const inThe119th = new Date("2026-12-15T12:00:00Z");
const inThe120th = new Date("2027-01-10T12:00:00Z");
const window = { from: "2026-11-16", to: "2026-12-15" };

test("the label names the Congress once there are two to choose from", () => {
  expect(windowLabel([119], inThe119th)).toBe("Last 30 days in Congress");
  expect(windowLabel([120], inThe120th)).toBe(
    "Last 30 days in the 120th Congress",
  );
  // The bills of both are those of Congress as a whole.
  expect(windowLabel([119, 120], inThe120th)).toBe("Last 30 days in Congress");
});

test.each([
  // Before the site covers any Congress, and on the first days of the 119th.
  ["2024-06-01T00:00:00Z", [119]],
  ["2025-01-10T12:00:00Z", [119]],
  ["2026-12-15T12:00:00Z", [119]],
  // The 120th begins at noon in Washington.
  ["2027-01-03T16:59:59Z", [119]],
  ["2027-01-03T17:00:00Z", [119, 120]],
  ["2027-01-10T12:00:00Z", [119, 120]],
  // The 30 days start on January 3, on which the 119th ended.
  ["2027-02-01T12:00:00Z", [119, 120]],
  ["2027-02-01T23:59:59Z", [119, 120]],
  // The 30 days start on January 4, the day after the 119th ended.
  ["2027-02-02T00:00:00Z", [120]],
  // The 120th has ended, and the site does not cover the next one.
  ["2029-06-01T00:00:00Z", [120]],
])("at %s the 30 days touch the Congresses %j", (at, congresses) => {
  expect(windowCongresses(new Date(at))).toEqual(congresses);
});

test("the sentence on two Congresses names both and the day one followed the other", () => {
  expect(spanSentence([119])).toBeNull();
  expect(spanSentence([119, 120])).toBe(
    "The chart counts bills from two Congresses: the 119th ended and the 120th began on January 3, 2027.",
  );
});

describe("the lists of the chart", () => {
  const listsOf = (...totals: [number, number][]) =>
    activityLists(
      totals.map(([congress, total]) => ({ congress, total })),
      window,
    );
  const href = (congress: number) =>
    `/bills?congress=${congress}&event=moved&from=2026-11-16&to=2026-12-15#list`;

  test("one Congress has one link without a number, also when it has no bill", () => {
    const text = "List the bills in this chart";
    expect(listsOf([119, 7])).toEqual([{ text, href: href(119) }]);
    expect(listsOf([119, 0])).toEqual([{ text, href: href(119) }]);
  });

  test("each of two Congresses has its own, with its number", () => {
    expect(listsOf([119, 1150], [120, 1])).toEqual([
      { text: "List 1,150 bills from the 119th Congress", href: href(119) },
      { text: "List 1 bill from the 120th Congress", href: href(120) },
    ]);
  });
});

test("a Congress that has ended says when, and one in its midst says nothing", () => {
  const late = { from: "2026-12-12", to: "2027-01-10" };
  expect(congressEdgeSentence(119, inThe119th, window)).toBeNull();
  expect(congressEdgeSentence(119, inThe120th, late)).toBe(
    "The 119th Congress ended on January 3, 2027.",
  );
});

test.each([
  ["2027-01-03", true],
  ["2027-01-31", true],
  // The 30 days start on January 3, and then on January 4.
  ["2027-02-01", true],
  ["2027-02-02", false],
])("on %s the page says when the Congress began: %s", (today, says) => {
  const now = new Date(`${today}T18:00:00Z`);
  expect(congressEdgeSentence(120, now, homeWindow(now))).toBe(
    says ? "The 120th Congress began on January 3, 2027." : null,
  );
});

const days = [
  { date: "2026-12-13", house: 1, senate: 0 },
  { date: "2026-12-14", house: 0, senate: 3 },
  { date: "2026-12-15", house: 1, senate: 1 },
];
const lines =
  "Bar chart of “Bills with an action” by day, from November 16 to December 15, 2026, with the bars for “House bills” above the dates and those for “Senate bills” below them.";

test("the chart's description gives the busiest day with both counts", () => {
  expect(chartDescription(days, window)).toBe(
    `${lines} The busiest day was December 14, 2026: House bills 0, Senate bills 3.`,
  );
});

test("when several days are the busiest, it does not call one the only one", () => {
  const tied = [...days, { date: "2026-12-16", house: 3, senate: 0 }];
  expect(chartDescription(tied, window)).toBe(
    `${lines} One of the busiest days was December 16, 2026: House bills 3, Senate bills 0.`,
  );
});

test("a window with nothing in it is described as zero", () => {
  const empty = days.map(({ date }) => ({ date, house: 0, senate: 0 }));
  expect(chartDescription(empty, window)).toBe(
    `${lines} There is no bar on any day.`,
  );
});

test("it says what is still loading", () => {
  expect(activitySentences({ notLoaded: 0, awaitingUpdate: 0 })).toEqual([]);
  expect(activitySentences({ notLoaded: 18149, awaitingUpdate: 1 })).toEqual([
    "“Bills with an action” leaves out 18,149 bills still loading.",
    "For 1 bill with an update waiting, “Bills with an action” goes by the last full load.",
  ]);
});

test("the chart of orders names the month with the most, or one of them", () => {
  const towers = [
    { month: "2025-01", orders: 46 },
    { month: "2025-02", orders: 30 },
  ];
  const start =
    "Bar chart of the executive orders signed in each month from January 2025 to";
  expect(ordersDescription(towers)).toBe(
    `${start} February 2025. The month with the most was January 2025, with 46.`,
  );
  expect(ordersDescription([...towers, { month: "2025-03", orders: 46 }])).toBe(
    `${start} March 2025. One of the months with the most was March 2025, with 46.`,
  );
});

describe("the dots of the justices' splits", () => {
  const rows = [
    { forJudgment: 9, against: 0, count: 21 },
    { forJudgment: 8, against: 1, count: 2 },
    { forJudgment: 5, against: 4, count: 30 },
  ];

  test("have a description with every split", () => {
    expect(splitsDescription(rows)).toBe(
      "Opinions by how the justices split: 21 at 9 to 0, 2 at 8 to 1, 30 at 5 to 4.",
    );
  });

  test("stand in one line without a limit, and in several within one", () => {
    const wide = splitDots(rows, Number.POSITIVE_INFINITY);
    expect(wide.lines).toHaveLength(1);
    const narrow = splitDots(rows, 22);
    expect(narrow.lines.map(({ groups }) => groups.length)).toEqual([2, 1]);
    // No group is cut in two, so the drawing is as wide as the widest.
    expect(narrow.width).toBe(30);
    for (const { width, lines } of [wide, narrow]) {
      for (const { groups } of lines) {
        for (const [index, { x, span }] of groups.entries()) {
          expect(x + span).toBeLessThanOrEqual(width);
          const next = groups[index + 1];
          if (next) expect(next.x).toBeGreaterThan(x + span);
        }
      }
    }
  });
});

test.each([
  [0, 1],
  [1, 1],
  [20, 1],
  [21, 2],
  [100, 5],
])("a topic with %i of at most 100 bills has shade %i", (count, shade) => {
  expect(heatOf(count, 100)).toBe(shade);
});

test("both ways of becoming law count, and both chambers count as halfway", () => {
  const counts = [
    { stage: "in-committee", count: 9 },
    { stage: "law", count: 4 },
    { stage: "veto-overridden", count: 1 },
    { stage: "passed-house", count: 2 },
    { stage: "passed-senate", count: 3 },
  ] as const;
  expect(
    trackers(119, [...counts]).map(({ label, count, href }) => [
      label,
      count,
      href,
    ]),
  ).toEqual([
    ["New laws", 5, "/bills?congress=119&stage=became-law#list"],
    ["Halfway there", 5, "/bills?congress=119&stage=passed-one-chamber#list"],
  ]);
});
