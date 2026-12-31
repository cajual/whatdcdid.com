import { expect, test } from "vitest";
import { clampPage, isStorable, MAX_PAGE } from "./bounds";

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
