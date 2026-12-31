import { expect, test } from "vitest";
import { clampPage, isDate, isStorable, MAX_PAGE } from "./bounds";

test.each([
  [1, 1],
  [2, 2],
  [1.5, 1],
  [0, 1],
  [0.5, 1],
  [-3, 1],
  [Number.NaN, 1],
  [Number.POSITIVE_INFINITY, 1],
  [Number.NEGATIVE_INFINITY, 1],
  [MAX_PAGE, MAX_PAGE],
  [1e300, MAX_PAGE],
])("page %s is read as %s", (requested, page) => {
  expect(clampPage(requested)).toBe(page);
});

test.each([
  [1, true],
  [2_147_483_647, true],
  [2_147_483_648, false],
  [0, false],
  [-1, false],
  [1.5, false],
  [Number.NaN, false],
  [Number.POSITIVE_INFINITY, false],
])("%s can be a stored Congress or bill number: %s", (value, expected) => {
  expect(isStorable(value)).toBe(expected);
});

test.each([
  ["2026-12-15", true],
  ["2028-02-29", true],
  ["2026-02-29", false],
  ["2026-02-30", false],
  ["2026-13-01", false],
  ["0000-01-01", false],
  ["2026-12-15T00:00:00Z", false],
  ["2026-12-15\u0000", false],
  ["", false],
])("%j as a stored day: %s", (value, expected) => {
  expect(isDate(value)).toBe(expected);
});
