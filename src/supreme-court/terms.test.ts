import { expect, test } from "vitest";
import { currentTerm, isInTerm, termEnd, termStart } from "./terms";

test.each([
  [2025, "2025-10-06"],
  [2026, "2026-10-05"],
  [2027, "2027-10-04"],
  [2028, "2028-10-02"],
  // The first of the month is itself a Monday, and a Tuesday the year after.
  [2029, "2029-10-01"],
  [2030, "2030-10-07"],
])("October Term %i begins on %s", (term, day) => {
  expect(termStart(term)).toBe(day);
});

test.each([
  ["2026-01-01T12:00:00Z", 2025],
  ["2026-10-04T12:00:00Z", 2025],
  // Midnight in Washington is 04:00 UTC in October.
  ["2026-10-05T03:59:59Z", 2025],
  ["2026-10-05T04:00:00Z", 2026],
  ["2026-12-31T23:59:59Z", 2026],
  ["2027-10-04T03:59:59Z", 2026],
  ["2027-10-04T04:00:00Z", 2027],
])("at %s the term is that of %i", (time, term) => {
  expect(currentTerm(new Date(time))).toBe(term);
});

test("a term ends the day before the next begins", () => {
  expect(termEnd(2025)).toBe("2026-10-04");
  // The next term begins on October 1.
  expect(termEnd(2028)).toBe("2029-09-30");
  expect(isInTerm("2026-10-04", 2026)).toBe(false);
  expect(isInTerm("2026-10-05", 2026)).toBe(true);
  expect(isInTerm("2027-10-03", 2026)).toBe(true);
  expect(isInTerm("2027-10-04", 2026)).toBe(false);
});
