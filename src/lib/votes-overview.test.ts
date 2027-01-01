import { expect, test } from "vitest";
import type { VoteTally } from "../queries/party-votes";
import {
  busiestMonthFact,
  coversCongress,
  kindBand,
  monthRows,
  rowStretches,
} from "./votes-overview";

const tally = (
  month: string,
  votes: number,
  chamber: VoteTally["chamber"] = "house",
): VoteTally => ({
  month,
  chamber,
  kind: "passage",
  votes,
  counted: votes,
  partyLine: 0,
});

test("only the first page of a whole Congress or chamber has the parts about all votes", () => {
  const whole = { congress: 119, page: 1 };
  expect(coversCongress(whole)).toBe(true);
  expect(coversCongress({ ...whole, chamber: "senate" })).toBe(true);
  for (const limit of [
    { page: 2 },
    { kind: "nomination" },
    { outcome: "failed" },
    { member: "A000375" },
    { bill: { congress: 119, type: "hr", number: 1 } },
    { window: { from: "2026-01-01", to: "2026-01-31" } },
  ] as const) {
    expect(coversCongress({ ...whole, ...limit })).toBe(false);
  }
});

test("the band names the kinds with a tenth of the votes or more, the most first", () => {
  expect(
    kindBand([
      { kind: "passage", count: 30 },
      { kind: "amendment", count: 0 },
      { kind: "procedural", count: 54 },
      { kind: "cloture", count: 10 },
      { kind: "other", count: 6 },
    ]),
  ).toEqual({
    named: [
      { kind: "procedural", count: 54 },
      { kind: "passage", count: 30 },
      { kind: "cloture", count: 10 },
    ],
    rest: [{ kind: "other", count: 6 }],
    restCount: 6,
  });
  expect(kindBand([{ kind: "passage", count: 0 }])).toEqual({
    named: [],
    rest: [],
    restCount: 0,
  });
});

test("the busiest month adds up both chambers, and a tie has none", () => {
  const tallies = [
    tally("2025-06", 3),
    tally("2025-06", 4, "senate"),
    tally("2025-07", 6),
  ];
  expect(busiestMonthFact(119, tallies)).toEqual({
    figure: "7",
    text: "roll-call votes were held in June 2025. No other month of the 119th Congress has as many.",
  });
  expect(busiestMonthFact(119, [...tallies, tally("2025-07", 1)])).toBeNull();
  expect(busiestMonthFact(119, [tally("2025-06", 1)])).toBeNull();
  expect(busiestMonthFact(119, [])).toBeNull();
});

test("the rows stand in three stretches, in their order", () => {
  const rows = Array.from({ length: 14 }, (_, index) => index);
  const stretches = rowStretches(rows);
  expect(stretches.map(({ length }) => length)).toEqual([5, 7, 2]);
  expect(stretches.flat()).toEqual(rows);
  expect(rowStretches([1])).toEqual([[1], [], []]);
});

test("the last January of a Congress stands in the row of its second year", () => {
  const months = Array.from({ length: 25 }, (_, index) => `month ${index}`);
  expect(monthRows(months).map(({ length }) => length)).toEqual([12, 13]);
  expect(monthRows(months.slice(0, 3))).toEqual([months.slice(0, 3)]);
  expect(monthRows([])).toEqual([]);
});
