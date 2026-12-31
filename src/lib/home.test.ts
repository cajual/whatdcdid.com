import { expect, test } from "vitest";
import {
  cardListPath,
  chartDescription,
  congressEdgeSentence,
  headline,
  milestoneSentences,
  parseShow,
  showPath,
  trackers,
  windowLabel,
} from "./home";

const inThe119th = new Date("2026-12-15T12:00:00Z");
const inThe120th = new Date("2027-01-10T12:00:00Z");
const window = { from: "2026-11-16", to: "2026-12-15" };

test.each(["moved", "introduced", "passed", "law", "failed"])(
  "?show=%s shows that card",
  (key) => {
    expect(parseShow(key)).toBe(key);
  },
);

test.each([undefined, "", "nonsense", "LAW", "votes", "constructor"])(
  "?show=%s shows the first card",
  (value) => {
    expect(parseShow(value)).toBe("moved");
  },
);

test("a card's link names the Congress only when the page's address did", () => {
  expect(showPath("law")).toBe("/?show=law#activity");
  expect(showPath("law", 119)).toBe("/?show=law&congress=119#activity");
});

test("a card's list has the card's dates", () => {
  expect(cardListPath(119, "law", window)).toBe(
    "/bills?congress=119&event=law&from=2026-11-16&to=2026-12-15#list",
  );
});

test("the heading has the number of its count", () => {
  expect(headline("moved", 1198)).toBe("bills moved");
  expect(headline("passed", 1)).toBe("bill passed a chamber");
  expect(headline("law", 0)).toBe("bills became law");
});

test("the label names the Congress once there are two to choose from", () => {
  expect(windowLabel(119, inThe119th)).toBe("Last 30 days in Congress");
  expect(windowLabel(120, inThe120th)).toBe(
    "Last 30 days in the 120th Congress",
  );
});

test("a window that reaches outside the Congress says when it ended or began", () => {
  const late = { from: "2026-12-12", to: "2027-01-10" };
  expect(congressEdgeSentence(119, inThe119th, window)).toBeNull();
  expect(congressEdgeSentence(119, inThe120th, late)).toBe(
    "The 119th Congress ended on January 3, 2027.",
  );
  expect(congressEdgeSentence(120, inThe120th, late)).toBe(
    "The 120th Congress began on January 3, 2027.",
  );
  expect(
    congressEdgeSentence(120, new Date("2027-03-01T00:00:00Z"), {
      from: "2027-01-31",
      to: "2027-03-01",
    }),
  ).toBeNull();
});

const days = [
  { date: "2026-12-13", house: 1, senate: 0 },
  { date: "2026-12-14", house: 0, senate: 3 },
  { date: "2026-12-15", house: 1, senate: 1 },
];
const lines =
  "Line chart of “Introduced” by day, from November 16 to December 15, 2026, with one line for “House bills” and one for “Senate bills”.";

test("the chart's description gives the busiest day with both counts", () => {
  expect(chartDescription({ key: "introduced", days }, window)).toBe(
    `${lines} The busiest day was December 14, 2026: House bills 0, Senate bills 3.`,
  );
});

test("when several days are the busiest, it does not call one the only one", () => {
  const tied = [...days, { date: "2026-12-16", house: 3, senate: 0 }];
  expect(chartDescription({ key: "introduced", days: tied }, window)).toBe(
    `${lines} One of the busiest days was December 16, 2026: House bills 3, Senate bills 0.`,
  );
});

test("a window with nothing in it is described as zero", () => {
  const empty = days.map(({ date }) => ({ date, house: 0, senate: 0 }));
  expect(chartDescription({ key: "introduced", days: empty }, window)).toBe(
    `${lines} Both lines are at zero on every day.`,
  );
});

test.each([
  [0, 0, []],
  [
    1,
    0,
    [
      "“Passed a chamber”, “Became law”, and “Failed a vote” leave out 1 bill still loading.",
    ],
  ],
  [
    18149,
    2,
    [
      "“Passed a chamber”, “Became law”, and “Failed a vote” leave out 18,149 bills still loading.",
      "They go by the last full load for 2 bills with an update waiting.",
    ],
  ],
  [
    0,
    1,
    [
      "“Passed a chamber”, “Became law”, and “Failed a vote” go by the last full load for 1 bill with an update waiting.",
    ],
  ],
])(
  "with %i bills missing and %i waiting it says so",
  (missing, awaitingUpdate, expected) => {
    expect(milestoneSentences({ missing, awaitingUpdate })).toEqual(expected);
  },
);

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
