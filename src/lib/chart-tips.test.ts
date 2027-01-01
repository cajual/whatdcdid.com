import { expect, test } from "vitest";
import { stepTo } from "./chart-tips";

test("the keys of a slider move through the points and stop at the ends", () => {
  expect(stepTo("ArrowLeft", 5, 30)).toBe(4);
  expect(stepTo("ArrowUp", 5, 30)).toBe(6);
  expect(stepTo("Home", 5, 30)).toBe(0);
  expect(stepTo("End", 5, 30)).toBe(29);
  expect(stepTo("ArrowLeft", 0, 30)).toBe(0);
  expect(stepTo("ArrowRight", 29, 30)).toBe(29);
  expect(stepTo("Tab", 5, 30)).toBeNull();
});
