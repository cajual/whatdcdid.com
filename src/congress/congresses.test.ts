import { expect, test } from "vitest";
import { congressEnded, congressStarted } from "./congresses";

// Noon in Washington is 17:00 UTC in January.
const secondBeforeNoon = new Date("2027-01-03T16:59:59Z");
const noon = new Date("2027-01-03T17:00:00Z");

test("the 119th Congress ends at noon on 3 January 2027", () => {
  expect(congressEnded(119, secondBeforeNoon)).toBe(false);
  expect(congressEnded(119, noon)).toBe(true);
});

test("the 120th Congress starts at the instant the 119th ends", () => {
  expect(congressStarted(120, secondBeforeNoon)).toBe(false);
  expect(congressStarted(120, noon)).toBe(true);
});

test("a sitting Congress has started and has not ended", () => {
  const now = new Date("2026-12-30T12:00:00Z");
  expect(congressStarted(119, now)).toBe(true);
  expect(congressEnded(119, now)).toBe(false);
});
