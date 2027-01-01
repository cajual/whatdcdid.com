import { expect, test } from "vitest";
import type { MonthCount } from "../queries/president";
import { chartMonths } from "./president";
import {
  busiestDayFact,
  busiestMonthFact,
  coversTerm,
  emergencyFact,
  kindShares,
  monthNorm,
  revokingFact,
} from "./president-overview";

const counted = (totals: Record<string, number>): MonthCount[] =>
  Object.entries(totals).map(([month, count]) => ({
    month,
    kind: "executive-order",
    count,
  }));
const inMay = new Date("2025-05-15T12:00:00Z");
const normOf = (totals: Record<string, number>, now = inMay) =>
  monthNorm(chartMonths(counted(totals), now), now);

test("the parts about the term are for its whole first page", () => {
  expect(coversTerm({ page: 1 })).toBe(true);
  expect(coversTerm({ page: 2 })).toBe(false);
  expect(coversTerm({ kind: "notice", page: 1 })).toBe(false);
});

test("the median is that of the finished months, and the month that is not over stands beside it", () => {
  expect(
    normOf({
      "2025-01": 60,
      "2025-02": 20,
      "2025-03": 30,
      "2025-04": 25,
      "2025-05": 3,
    }),
  ).toEqual({
    median: 27.5,
    rows: [
      { name: "Furthest from the median", month: "2025-01", total: 60 },
      { name: "The newest finished month", month: "2025-04", total: 25 },
      { name: "This month so far", month: "2025-05", total: 3 },
    ],
    others: 0,
  });
});

test("a month without a document so far is left out, and one month is not named twice", () => {
  expect(
    normOf({ "2025-01": 10, "2025-02": 10, "2025-03": 10, "2025-04": 40 })
      ?.rows,
  ).toEqual([
    { name: "Furthest from the median", month: "2025-04", total: 40 },
  ]);
});

test("months equally far from the median are counted", () => {
  const norm = normOf({
    "2025-01": 5,
    "2025-02": 10,
    "2025-03": 10,
    "2025-04": 15,
  });
  expect(norm?.rows[0]?.month).toBe("2025-01");
  expect(norm?.others).toBe(1);
});

test("without a difference, or with too few finished months, there is no norm", () => {
  expect(
    normOf({ "2025-01": 9, "2025-02": 9, "2025-03": 9, "2025-04": 9 }),
  ).toBeNull();
  expect(
    normOf({ "2025-01": 1, "2025-02": 9 }, new Date("2025-03-01T00:00:00Z")),
  ).toBeNull();
});

test("the busiest month and day are left out in a tie, or with a single document", () => {
  const factOf = (totals: Record<string, number>) =>
    busiestMonthFact(chartMonths(counted(totals), inMay));
  expect(factOf({ "2025-01": 68, "2025-02": 44 })).toEqual({
    figure: "68",
    text: "documents are from January 2025. No other month of this term has as many.",
  });
  expect(factOf({ "2025-01": 4, "2025-02": 4 })).toBeNull();
  expect(factOf({ "2025-01": 1 })).toBeNull();
  const none = { busiestDay: null, emergencyNotices: 0, revokingOrders: 0 };
  expect(busiestDayFact(none)).toBeNull();
  const dayOf = (count: number) =>
    busiestDayFact({ ...none, busiestDay: { day: "2025-01-20", count } });
  expect(dayOf(1)).toBeNull();
  expect(dayOf(41)?.text).toBe(
    "documents were signed on January 20, 2025. No other day of this term has as many.",
  );
});

test("a count of one makes no fact", () => {
  const facts = { busiestDay: null, emergencyNotices: 1, revokingOrders: 1 };
  const months = counted({ "2025-01": 9 });
  expect(emergencyFact(facts, months)).toBeNull();
  expect(revokingFact(facts, months)).toBeNull();
});

test("the shares are in order of size, and only all of them are 100%", () => {
  const month = "2025-01";
  expect(
    kindShares([
      { month, kind: "notice", count: 1 },
      { month, kind: "proclamation", count: 999 },
    ]),
  ).toEqual([
    { kind: "proclamation", count: 999, share: "99%" },
    { kind: "notice", count: 1, share: "under 1%" },
  ]);
  expect(kindShares([{ month, kind: "other", count: 3 }])[0]?.share).toBe(
    "100%",
  );
  expect(kindShares([])).toEqual([]);
});
