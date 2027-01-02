import { expect, test } from "vitest";
import type { OpinionRow } from "../queries/courts";
import { resultCounts, splitCounts } from "./court-results";
import type { Position } from "./courts";
import {
  agreementCounts,
  busiestMonthFact,
  commonSplitFact,
  majorityNorm,
  opinionStretches,
  resultBand,
} from "./courts-overview";

const opinionOn = (decidedOn: string) =>
  ({ decidedOn, docketNumber: "25-1", judgment: null }) as OpinionRow;

/** So many opinions of each split. */
const splitsOf = (counts: [number, number, number][]) =>
  splitCounts(
    counts.flatMap(([majorityCount, dissentCount, count]) =>
      Array.from({ length: count }, () => ({
        docketNumber: "25-1",
        judgment: {
          result: null,
          isRemanded: null,
          majorityCount,
          dissentCount,
        },
      })),
    ),
  );

test("counts those nobody voted against, whoever took part, and the two narrow splits", () => {
  const splits = splitsOf([
    [9, 0, 5],
    [8, 0, 1],
    [7, 2, 2],
    [6, 3, 3],
    [5, 4, 4],
    [5, 3, 1],
  ]);
  expect(agreementCounts(splits)).toEqual({ noneAgainst: 6, narrow: 7 });
});

test("names the most common split only if there is one, and enough opinions", () => {
  expect(
    commonSplitFact(
      splitsOf([
        [9, 0, 4],
        [6, 3, 6],
      ]),
    ),
  ).toEqual({
    figure: "6 to 3",
    text: "was the most common split, in 6 of the 10 opinions with a count of the votes on this site.",
  });
  expect(
    commonSplitFact(
      splitsOf([
        [9, 0, 5],
        [6, 3, 5],
      ]),
    ),
  ).toBeNull();
  expect(commonSplitFact(splitsOf([[9, 0, 9]]))).toBeNull();
  expect(commonSplitFact(splitsOf([]))).toBeNull();
});

test("names the month with the most opinions only once there are enough", () => {
  const june = Array.from({ length: 9 }, () => opinionOn("2026-06-30"));
  expect(busiestMonthFact(2025, june, true)).toBeNull();
  const ten = [...june, opinionOn("2026-05-01")];
  expect(busiestMonthFact(2025, ten, true)).toEqual({
    figure: "9",
    text: "of the 10 opinions in October Term 2025 came in June 2026.",
  });
  // The Court can have more than the site does.
  expect(busiestMonthFact(2025, ten, false)?.text).toBe(
    "of the 10 opinions this site has so far from October Term 2025 came in June 2026.",
  );
});

test("the band has the results there are, and names those with a tenth or more", () => {
  const of = (result: "reversed" | "affirmed" | "mixed", count: number) =>
    Array.from({ length: count }, () => ({
      docketNumber: "25-1",
      judgment: {
        result,
        isRemanded: false,
        majorityCount: null,
        dissentCount: null,
      },
    }));
  expect(
    resultBand(
      resultCounts([
        ...of("affirmed", 2),
        ...of("reversed", 17),
        ...of("mixed", 1),
      ]),
    ),
  ).toEqual([
    { result: "reversed", count: 17, isNamed: true },
    { result: "affirmed", count: 2, isNamed: true },
    { result: "mixed", count: 1, isNamed: false },
  ]);
});

/** Opinions on which these justices stood so. */
const stood = (
  count: number,
  positions: Record<string, Position>,
): Pick<OpinionRow, "positions">[] =>
  Array.from({ length: count }, () => ({
    positions: Object.entries(positions).map(([justiceCode, position]) => ({
      justiceCode,
      position,
    })),
  }));

test("a justice's share is of the opinions they took part in, and only the majority counts", () => {
  const norm = majorityNorm([
    ...stood(10, { R: "majority", T: "majority", KJ: "majority" }),
    ...stood(4, { R: "majority", T: "dissented", KJ: "in-part" }),
    ...stood(6, {
      R: "majority",
      T: "did-not-take-part",
      KJ: "concurred-in-judgment",
    }),
    // Without positions it is not counted.
    ...stood(3, {}),
  ]);
  expect(norm?.read).toBe(20);
  expect(norm?.median).toBeCloseTo(10 / 14);
  expect(
    norm?.shares.map(({ name, part, whole }) => [name, part, whole]),
  ).toEqual([
    ["Roberts", 20, 20],
    ["Jackson", 10, 20],
    ["Thomas", 10, 14],
  ]);
  expect(norm?.furthest?.fullName).toBe("Chief Justice Roberts");
});

test("a justice with too few opinions is left out and counted as left out", () => {
  const norm = majorityNorm([
    ...stood(12, { R: "majority", T: "dissented", KJ: "did-not-take-part" }),
  ]);
  expect(norm?.shares.map(({ name }) => name).toSorted()).toEqual([
    "Roberts",
    "Thomas",
  ]);
  expect(norm?.leftOut).toBe(1);
  // Two are left, so the median is halfway between them.
  expect(norm?.median).toBe(0.5);
  expect(
    majorityNorm(stood(12, { R: "majority", T: "dissented" }))?.leftOut,
  ).toBe(0);
});

test("there is no norm with few opinions or when nobody differs, and no furthest in a tie", () => {
  expect(majorityNorm(stood(9, { R: "majority", T: "dissented" }))).toBeNull();
  expect(majorityNorm(stood(10, { R: "majority", T: "majority" }))).toBeNull();
  expect(majorityNorm([])).toBeNull();
  const tie = majorityNorm(stood(10, { R: "majority", T: "dissented" }));
  expect(tie?.shares).toHaveLength(2);
  expect(tie?.furthest).toBeNull();
});

/** One opinion for each index, in which each justice was in the majority so many times of 20. */
const inMajority = (counts: Record<string, number>) =>
  Array.from({ length: 20 }, (_, index) => ({
    positions: Object.entries(counts).map(([justiceCode, count]) => ({
      justiceCode,
      position: index < count ? ("majority" as const) : ("dissented" as const),
    })),
  }));

test("justices equally far on either side of the median are a tie, which names nobody", () => {
  // As floating-point numbers, 0.9 - 0.8 and 0.8 - 0.7 differ.
  const odd = majorityNorm(inMajority({ R: 18, T: 16, KJ: 14 }));
  expect(odd?.median).toBe(0.8);
  expect(odd?.furthest).toBeNull();
  // The median is halfway between 15 and 17 of 20.
  const even = majorityNorm(inMajority({ R: 18, T: 17, KJ: 15, EK: 14 }));
  expect(even?.median).toBe(0.8);
  expect(even?.furthest).toBeNull();
  // One opinion more is further, on either side.
  expect(
    majorityNorm(inMajority({ R: 19, T: 16, KJ: 14 }))?.furthest?.name,
  ).toBe("Roberts");
  expect(
    majorityNorm(inMajority({ R: 18, T: 16, KJ: 13 }))?.furthest?.name,
  ).toBe("Jackson");
});

test("the callout stands after whole months with at least five opinions", () => {
  const months = (opinions: OpinionRow[]) =>
    opinionStretches(opinions).map((stretch) =>
      stretch.map(([month, ofMonth]) => [month, ofMonth.length]),
    );
  const opinions = [
    ...Array.from({ length: 3 }, () => opinionOn("2026-06-30")),
    ...Array.from({ length: 4 }, () => opinionOn("2026-05-30")),
    opinionOn("2026-04-30"),
  ];
  expect(months(opinions)).toEqual([
    [
      ["2026-06", 3],
      ["2026-05", 4],
    ],
    [["2026-04", 1]],
  ]);
  expect(months(opinions.slice(0, 3))).toEqual([[["2026-06", 3]], []]);
  expect(months([])).toEqual([[], []]);
});
