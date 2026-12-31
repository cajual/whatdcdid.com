import { describe, expect, test } from "vitest";
import {
  cardFigure,
  cardListPath,
  cardLists,
  chartDescription,
  congressEdgeSentence,
  headline,
  homeWindow,
  milestoneSentences,
  parseShow,
  shareOf,
  showPath,
  spanSentence,
  trackers,
  windowCongresses,
  windowLabel,
} from "./home";

const inThe119th = new Date("2026-12-15T12:00:00Z");
const inThe120th = new Date("2027-01-10T12:00:00Z");
const window = { from: "2026-11-16", to: "2026-12-15" };

test.each([
  "moved",
  "introduced",
  "passed",
  "law",
  "failed",
  "votes",
  "voting",
])("?show=%s shows that card", (key) => {
  expect(parseShow(key)).toBe(key);
});

test.each([undefined, "", "nonsense", "LAW", "vote", "constructor"])(
  "?show=%s shows the first card",
  (value) => {
    expect(parseShow(value)).toBe("moved");
  },
);

test("a card's link names the Congress only when the page's address did", () => {
  expect(showPath("law")).toBe("/?show=law#activity");
  expect(showPath("law", 119)).toBe("/?show=law&congress=119#activity");
});

test("only the share of votes cast has a percent sign, and none is not 0%", () => {
  expect(cardFigure("votes", 1198)).toBe("1,198");
  expect(cardFigure("voting", 95)).toBe("95%");
  expect(cardFigure("voting", 0)).toBe("0%");
  expect(cardFigure("voting", null)).toBe("No votes");
});

test.each([
  [48, 50, 96],
  // Half rounds up, also where the quotient has no exact binary form.
  [1, 200, 1],
  [201, 40000, 1],
  [199, 40000, 0],
  [29, 200, 15],
  [0, 4, 0],
  [0, 0, null],
])("%i of %i is the share %s", (cast, possible, share) => {
  expect(shareOf({ cast, possible })).toBe(share);
});

test("a card's list has the card's dates", () => {
  expect(cardListPath(119, "law", window)).toBe(
    "/bills?congress=119&event=law&from=2026-11-16&to=2026-12-15#list",
  );
  for (const key of ["votes", "voting"] as const) {
    expect(cardListPath(119, key, window)).toBe(
      "/votes?congress=119&from=2026-11-16&to=2026-12-15#list",
    );
  }
});

test("the heading has the number of its count", () => {
  expect(headline("moved", 1198)).toBe("bills moved");
  expect(headline("passed", 1)).toBe("bill passed a chamber");
  expect(headline("law", 0)).toBe("bills became law");
  expect(headline("votes", 108)).toBe("roll-call votes");
  expect(headline("votes", 1)).toBe("roll-call vote");
  expect(headline("voting", 95)).toBe("of possible votes cast");
  expect(headline("voting", null)).toBe("in these 30 days");
});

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
  // The 30 days are now the first 30 of the 120th, and the 30 before them are of the 119th.
  ["2027-02-01T12:00:00Z", [119, 120]],
  ["2027-02-02T12:00:00Z", [119, 120]],
  // The 30 days before start on January 3, on which the 119th ended, and then on January 4.
  ["2027-03-03T23:59:59Z", [119, 120]],
  ["2027-03-04T00:00:00Z", [120]],
  // The 120th has ended, and the site does not cover the next one.
  ["2029-06-01T00:00:00Z", [120]],
])("at %s the two windows touch the Congresses %j", (at, congresses) => {
  expect(windowCongresses(new Date(at))).toEqual(congresses);
});

test("the sentence on two Congresses names both and the day one followed the other", () => {
  expect(spanSentence([119])).toBeNull();
  expect(spanSentence([119, 120])).toBe(
    "The cards count bills and votes from two Congresses: the 119th ended and the 120th began on January 3, 2027.",
  );
});

describe("the lists of a card", () => {
  const listsOf = (...totals: [number, number][]) =>
    cardLists(
      {
        key: "law",
        byCongress: totals.map(([congress, total]) => ({ congress, total })),
      },
      window,
    );
  const href = (congress: number) => cardListPath(congress, "law", window);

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

  // The share leaves out some of the votes in its list, so its link does not say "this chart".
  test.each([
    [
      "votes",
      ["List the votes in this chart"],
      [
        "List 61 votes from the 119th Congress",
        "List 1 vote from the 120th Congress",
      ],
    ],
    [
      "voting",
      ["List all roll-call votes in these days"],
      [
        "List all roll-call votes from the 119th Congress in these days",
        "List all roll-call votes from the 120th Congress in these days",
      ],
    ],
  ] as const)(
    "the card %s says which votes its links open",
    (key, ofOne, ofTwo) => {
      const textsOf = (...totals: [number, number][]) =>
        cardLists(
          {
            key,
            byCongress: totals.map(([congress, total]) => ({
              congress,
              total,
            })),
          },
          window,
        ).map(({ text }) => text);
      expect(textsOf([119, 61])).toEqual(ofOne);
      expect(textsOf([119, 61], [120, 1])).toEqual(ofTwo);
    },
  );

  test("of two Congresses, one without a bill has its link too", () => {
    expect(listsOf([119, 48], [120, 0])).toEqual([
      { text: "List 48 bills from the 119th Congress", href: href(119) },
      { text: "List 0 bills from the 120th Congress", href: href(120) },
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

// January 3, on which the 120th Congress begins, is day 1.
test.each([
  [1, "2027-01-03", "none"],
  [29, "2027-01-31", "none"],
  // The window is now the first 30 days of the Congress, and the one before has none of it.
  [30, "2027-02-01", "none"],
  [31, "2027-02-02", "1"],
  [39, "2027-02-10", "9"],
  [59, "2027-03-02", "29"],
  [60, "2027-03-03", null],
  [61, "2027-03-04", null],
])(
  "on day %i of a Congress the note gives how much of the 30 days before it covers",
  (_, today, existed) => {
    const now = new Date(`${today}T18:00:00Z`);
    expect(congressEdgeSentence(120, now, homeWindow(now).window)).toBe(
      existed &&
        `The 120th Congress began on January 3, 2027. The cards compare these 30 days with the 30 days before them, and the Congress existed on ${existed} of those.`,
    );
  },
);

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

test("the description of the share gives each chamber's days and range, and no zero", () => {
  const share = (
    ...values: [number | null, number | null][]
  ): { date: string; house: number | null; senate: number | null }[] =>
    values.map(([house, senate], index) => ({
      date: `2026-12-0${index + 1}`,
      house,
      senate,
    }));
  const start =
    "Line chart of “Members voting” by day, from November 16 to December 15, 2026, with one line for “House” and one for “Senate”.";
  const describe = (...values: Parameters<typeof share>) =>
    chartDescription({ key: "voting", days: share(...values) }, window);
  expect(describe([96, 75], [null, null], [77, null], [98, null])).toBe(
    `${start} The lines have gaps on days without votes. House: 3 days with votes, from 77% to 98%. Senate: 1 day with votes, 75%.`,
  );
  expect(describe([97, null], [97, null])).toBe(
    `${start} The lines have gaps on days without votes. House: 2 days with votes, 97% on each. Senate: no votes.`,
  );
  expect(describe([null, null])).toBe(`${start} There were no votes.`);
});

const dated = "“Passed a chamber”, “Became law”, and “Failed a vote”";
const loaded =
  "“Bills with an action”, “Passed a chamber”, “Became law”, and “Failed a vote”";

test.each([
  [0, 0, 0, []],
  [1, 0, 0, [`${loaded} leave out 1 bill still loading.`]],
  // Their actions are stored, so only three cards leave them out.
  [
    0,
    1,
    0,
    [`${dated} leave out 1 loaded bill whose dates are not filled in yet.`],
  ],
  [
    18149,
    2911,
    2,
    [
      `${loaded} leave out 18,149 bills still loading.`,
      `${dated} leave out 2,911 loaded bills whose dates are not filled in yet.`,
      "For 2 bills with an update waiting, these four cards go by the last full load.",
    ],
  ],
  [
    0,
    0,
    1,
    [`For 1 bill with an update waiting, ${loaded} go by the last full load.`],
  ],
])(
  "with %i bills not loaded, %i without dates, and %i waiting it says so",
  (notLoaded, undated, awaitingUpdate, expected) => {
    expect(milestoneSentences({ notLoaded, undated, awaitingUpdate })).toEqual(
      expected,
    );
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
