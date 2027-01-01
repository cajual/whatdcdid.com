import { expect, test } from "vitest";
import type { FiscalYear } from "./money";
import {
  debtGrowthFact,
  debtPaceFact,
  deficitNorm,
  largestDeficitFact,
  lastSurplusFact,
} from "./money-facts";

const point = (recordDate: string, total: string) => ({ recordDate, total });
const billion = 100_000_000_000n;
/** Years from 2020 on with these deficits in billions. */
const yearsOf = (...deficits: number[]): FiscalYear[] =>
  deficits.map((deficit, index) => ({
    fiscalYear: 2020 + index,
    receipts: 0n,
    outlays: BigInt(deficit) * billion,
    deficit: BigInt(deficit) * billion,
    statementDate: "",
  }));

test("the change of the debt is given for each day between its two newest records", () => {
  const before = point("2026-12-11", "40000000000000.00");
  expect(
    debtPaceFact(point("2026-12-14", "40006000000000.00"), before),
  ).toEqual({
    figure: "$2.00 billion",
    text: "a day is how much the debt rose on average from December 11, 2026 to December 14, 2026, the two newest records. Amounts are not adjusted for inflation.",
  });
  expect(
    debtPaceFact(point("2026-12-12", "39999000000000.00"), before),
  ).toEqual({
    figure: "$1.00 billion",
    text: "is how much the debt fell in one day, from December 11, 2026 to December 12, 2026, the two newest records. Amounts are not adjusted for inflation.",
  });
  expect(debtPaceFact(point("2026-12-14", before.total), before)).toBeNull();
  expect(debtPaceFact(before, null)).toBeNull();
});

test("the debt is so many times its first point only if it is clearly larger", () => {
  const first = point("1993-12-31", "4535687000000.00");
  expect(
    debtGrowthFact([first, point("2026-12-30", "40900000000000.00")]),
  ).toEqual({
    figure: "9.0 times",
    text: "as large: the debt was $4.54 trillion on December 31, 1993 and $40.90 trillion on December 30, 2026. Amounts are not adjusted for inflation.",
  });
  expect(debtGrowthFact([first])).toBeNull();
  expect(debtGrowthFact([])).toBeNull();
});

test("one year has the largest deficit, or none is named", () => {
  expect(largestDeficitFact(yearsOf(1, 3, 2))?.figure).toBe("2021");
  expect(largestDeficitFact(yearsOf(3, 3))).toBeNull();
  expect(largestDeficitFact(yearsOf(3))).toBeNull();
  expect(largestDeficitFact(yearsOf(-3, -1))).toBeNull();
});

test("the last surplus is named only if a stored year has one", () => {
  expect(lastSurplusFact(yearsOf(-5, -3, 1))).toEqual({
    figure: "2021",
    text: "is the last fiscal year with a surplus of the 3 complete ones this site has loaded, 2020 to 2022: $3.00 billion. Amounts are not adjusted for inflation.",
  });
  expect(lastSurplusFact(yearsOf(5, 0))).toBeNull();
});

test("the newest deficit is far from the median from a quarter of it on", () => {
  expect(deficitNorm(yearsOf(100, 90, 125))).toMatchObject({
    year: { fiscalYear: 2022 },
    value: Number(125n * billion),
    median: Number(100n * billion),
    isFar: true,
  });
  expect(deficitNorm(yearsOf(100, 90, 124))?.isFar).toBe(false);
  // The scale starts at zero, and two years have no middle one.
  expect(deficitNorm(yearsOf(100, 90, -5))).toBeNull();
  expect(deficitNorm(yearsOf(-100, -90, 5))).toBeNull();
  expect(deficitNorm(yearsOf(1, 2))).toBeNull();
});
