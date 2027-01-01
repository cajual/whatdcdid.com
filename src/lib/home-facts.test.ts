import { expect, test } from "vitest";
import type { HomePage } from "../queries/home";
import { allOf } from "./congress-param";
import {
  nominationVotesFact,
  opinionsMonthFact,
  ordersMonthFact,
  stripFacts,
  topicLawsFact,
} from "./home-facts";
import { topics } from "./topics";

const [first, second] = topics;
if (!first || !second) throw new Error("the site has fewer than two topics");

const topicCounts = (...laws: [number, number]) =>
  [first, second].map((topic, index) => ({
    topic,
    count: 100,
    laws: laws[index] ?? 0,
    awaitingUpdate: 0,
  }));

test("the topic with the most laws, unless two have as many", () => {
  expect(topicLawsFact(119, topicCounts(9, 4))).toEqual({
    figure: "9",
    text: `new laws of the 119th Congress have the topic “${first.label}”. No other topic has as many.`,
  });
  expect(topicLawsFact(119, topicCounts(9, 9))).toBeNull();
  expect(topicLawsFact(119, topicCounts(0, 0))).toBeNull();
  expect(topicLawsFact(119, [])).toBeNull();
});

test("the votes on nominations are a part of all votes", () => {
  const held = [
    { chamber: "house", kind: "passage", count: 1493 },
    { chamber: "senate", kind: "nomination", count: 251 },
  ] as const;
  expect(nominationVotesFact(119, [...held])).toEqual({
    figure: "251",
    text: "of the 1,744 roll-call votes in the 119th Congress were on nominations.",
  });
  expect(nominationVotesFact(119, [held[0]])).toBeNull();
});

test("the month with the most executive orders, whatever else was signed in others", () => {
  const order = (month: string, count: number) =>
    ({ month, kind: "executive-order", count }) as const;
  const months = [
    order("2025-01", 46),
    order("2025-02", 30),
    { month: "2025-03", kind: "proclamation", count: 90 } as const,
  ];
  expect(ordersMonthFact(months)).toEqual({
    figure: "46",
    text: "executive orders were signed in January 2025. No other month of this term has as many.",
  });
  expect(ordersMonthFact([...months, order("2025-04", 46)])).toBeNull();
});

test("the month with the most opinions of the last complete term", () => {
  const opinion = (decidedOn: string) => ({
    decidedOn,
    docketNumber: "25-1",
    judgment: null,
  });
  const last = {
    term: 2025,
    counts: null,
    opinions: ["2026-01-14", "2026-06-26", "2026-06-30"].map(opinion),
  };
  expect(opinionsMonthFact(last)).toEqual({
    figure: "2",
    text: "of the 3 opinions in October Term 2025 came in June 2026.",
  });
  expect(opinionsMonthFact({ ...last, opinions: [] })).toBeNull();
});

const empty = {
  congresses: allOf(119),
  normsCongress: 119,
  counts: [],
  held: [],
  orders: null,
  months: [],
  courts: {
    term: 2026,
    opinions: null,
    counts: null,
    missing: [],
    last: { term: 2025, opinions: [], counts: null },
    updated: null,
  },
  money: { debt: null, byYear: [], year: null },
} as unknown as HomePage;

test("the strip leaves out what the site does not have, so it never has a zero", () => {
  expect(stripFacts(empty)).toEqual([]);
  const facts = stripFacts({
    ...empty,
    held: [{ chamber: "house", kind: "passage", count: 1 }],
    money: {
      ...empty.money,
      year: { fiscalYear: 2026, deficit: "1988325772072.35" },
    },
  });
  expect(facts).toEqual([
    {
      text: "1 roll-call vote in the 119th Congress",
      href: "/votes?congress=119",
    },
    {
      text: "Deficit in fiscal year 2026: $1.99 trillion",
      href: "/money#year",
    },
  ]);
});
