import { expect, test } from "vitest";
import { slotsOf, stepTo } from "./chart-tips";

test("the keys of a slider move through the points and stop at the ends", () => {
  expect(stepTo("ArrowLeft", 5, 30)).toBe(4);
  expect(stepTo("ArrowUp", 5, 30)).toBe(6);
  expect(stepTo("Home", 5, 30)).toBe(0);
  expect(stepTo("End", 5, 30)).toBe(29);
  expect(stepTo("ArrowLeft", 0, 30)).toBe(0);
  expect(stepTo("ArrowRight", 29, 30)).toBe(29);
  expect(stepTo("Tab", 5, 30)).toBeNull();
});

test("a slot reaches half way to the points beside its own, and is never too small to point at", () => {
  const slots = slotsOf([0, 40, 90, 100]).map(({ width, at }) => ({
    width: Math.round(width),
    at: Math.round(at),
  }));
  expect(slots).toEqual([
    { width: 20, at: 0 },
    { width: 45, at: 44 },
    { width: 23, at: 111 },
    { width: 13, at: 100 },
  ]);
});

test("one point, or two in one place, have a slot too", () => {
  expect(slotsOf([50])).toEqual([{ width: 100, at: 50 }]);
  const widths = slotsOf([0, 100, 100]).map(({ width }) => width);
  expect(Math.min(...widths)).toBeCloseTo(100 / 6);
  expect(widths.reduce((sum, width) => sum + width)).toBeCloseTo(100);
});
