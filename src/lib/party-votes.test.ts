import { describe, expect, test } from "vitest";
import type { VoteTally } from "../queries/party-votes";
import {
  gridOf,
  leftOutOfBoxesSentence,
  leftOutSentence,
  monthLabel,
  monthsShown,
  monthWindow,
  partyLineFigure,
  shadeOf,
  shareOf,
  sharesByMonth,
  shareText,
  sumOf,
  tallied,
} from "./party-votes";

const tally = (fields: Partial<VoteTally> = {}): VoteTally => ({
  month: "2025-02",
  chamber: "house",
  kind: "passage",
  votes: 1,
  counted: 1,
  partyLine: 0,
  ...fields,
});

const tallies = [
  tally({ votes: 5, counted: 4, partyLine: 1 }),
  tally({ month: "2025-04", kind: "amendment", votes: 2, counted: 2 }),
  tally({
    chamber: "senate",
    kind: "cloture",
    votes: 3,
    counted: 3,
    partyLine: 3,
  }),
  tally({ kind: "quorum", votes: 1, counted: 0 }),
];

test("the filters choose what is added up", () => {
  expect(sumOf(tallied(tallies, {}))).toEqual({
    votes: 11,
    counted: 9,
    partyLine: 4,
  });
  expect(sumOf(tallied(tallies, { chamber: "house" }))).toEqual({
    votes: 8,
    counted: 6,
    partyLine: 1,
  });
  expect(
    sumOf(tallied(tallies, { chamber: "senate", kind: "passage" })),
  ).toEqual({ votes: 0, counted: 0, partyLine: 0 });
});

test.each([
  [{ votes: 9, counted: 8, partyLine: 1 }, "1 of 8 votes (13%)"],
  [{ votes: 1, counted: 1, partyLine: 1 }, "1 of 1 vote (100%)"],
  [
    { votes: 2500, counted: 2000, partyLine: 1000 },
    "1,000 of 2,000 votes (50%)",
  ],
  [{ votes: 3, counted: 0, partyLine: 0 }, "No votes counted"],
])("%j is given as %s", (sum, text) => {
  expect(partyLineFigure(sum)).toBe(text);
});

test("the votes left out are named, if there are any", () => {
  expect(leftOutSentence({ votes: 9, counted: 8, partyLine: 1 })).toBe(
    "1 more vote is left out.",
  );
  expect(leftOutSentence({ votes: 1010, counted: 8, partyLine: 1 })).toBe(
    "1,002 more votes are left out.",
  );
  expect(leftOutSentence({ votes: 8, counted: 8, partyLine: 1 })).toBeNull();
  expect(leftOutOfBoxesSentence({ votes: 9, counted: 8, partyLine: 1 })).toBe(
    "1 vote is left out of the boxes.",
  );
  expect(
    leftOutOfBoxesSentence({ votes: 1010, counted: 8, partyLine: 1 }),
  ).toBe("1,002 votes are left out of the boxes.");
  expect(
    leftOutOfBoxesSentence({ votes: 8, counted: 8, partyLine: 1 }),
  ).toBeNull();
});

describe("the months", () => {
  const at = (day: string) => new Date(`${day}T12:00:00Z`);

  test("go from the first of the Congress to the present one", () => {
    expect(monthsShown(119, at("2025-03-10"), [])).toEqual([
      "2025-01",
      "2025-02",
      "2025-03",
    ]);
  });

  test("end with the second year, unless a vote was held after it", () => {
    const months = monthsShown(119, at("2028-05-01"), tallies);
    expect(months).toHaveLength(24);
    expect(months.at(-1)).toBe("2026-12");
    expect(
      monthsShown(119, at("2028-05-01"), [tally({ month: "2027-01" })]).at(-1),
    ).toBe("2027-01");
  });

  test("have a name and a first and last day", () => {
    expect(monthLabel("2025-02")).toBe("February 2025");
    expect(monthLabel("2025-02", "short")).toBe("Feb 2025");
    expect(monthWindow("2025-02")).toEqual({
      from: "2025-02-01",
      to: "2025-02-28",
    });
    expect(monthWindow("2025-12")).toEqual({
      from: "2025-12-01",
      to: "2025-12-31",
    });
  });

  test("a month in which no vote is counted has no share", () => {
    expect(
      sharesByMonth(
        ["2025-01", "2025-02", "2025-04"],
        tallied(tallies, { chamber: "house" }),
      ),
    ).toEqual([null, 25, 0]);
  });
});

describe("the grid", () => {
  const months = ["2025-02", "2025-03"];

  test("has a column for each kind that was voted on, but for those left out", () => {
    const { columns, rows } = gridOf(months, tallies, {});
    expect(columns.map(({ label }) => label)).toEqual([
      "Vote to pass",
      "Amendment",
      "Ending debate",
    ]);
    expect(rows.map(({ month }) => month)).toEqual(months);
    expect(
      rows[0]?.cells.map(({ votes, counted, share }) => [
        votes,
        counted,
        share,
      ]),
    ).toEqual([
      [5, 4, 25],
      [0, 0, null],
      [3, 3, 100],
    ]);
    expect(rows[1]?.cells.map(({ votes }) => votes)).toEqual([0, 0, 0]);
  });

  test("has a column for each chamber once a kind is chosen", () => {
    const both = [...tallies, tally({ chamber: "senate" })];
    expect(gridOf(months, both, { kind: "passage" }).columns).toEqual([
      { label: "House", chamber: "house", kind: "passage" },
      { label: "Senate", chamber: "senate", kind: "passage" },
    ]);
    expect(
      gridOf(months, both, { kind: "passage", chamber: "senate" }).columns,
    ).toHaveLength(1);
    expect(gridOf(months, both, { kind: "quorum" }).columns).toEqual([]);
  });
});

test.each([
  [0, 0],
  [19, 0],
  [20, 1],
  [59, 2],
  [60, 3],
  [80, 4],
  [100, 4],
])("a share of %i%% has shade %i", (share, shade) => {
  expect(shadeOf(share)).toBe(shade);
});

test("a share of the votes with the own party has one decimal, and none below 10 votes", () => {
  expect(shareText({ part: 999, whole: 1000 })).toBe("99.9%");
  expect(shareText({ part: 10, whole: 10 })).toBe("100.0%");
  expect(shareText(null)).toBe("");
  // Not all, and not none.
  expect(shareText({ part: 12_799, whole: 12_800 })).toBe("99.9%");
  expect(shareText({ part: 1, whole: 12_800 })).toBe("0.1%");
  expect(shareText({ part: 0, whole: 12_800 })).toBe("0.0%");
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
