import { expect, test } from "vitest";
import { axisTicks, linePath } from "./chart";

test.each([
  [0, [0, 1]],
  [1, [0, 1]],
  [3, [0, 1, 2, 3]],
  [5, [0, 2, 4, 6]],
  [80, [0, 20, 40, 60, 80]],
  [81, [0, 50, 100]],
  [1198, [0, 500, 1000, 1500]],
])("an axis up to %i has the values %j", (largest, ticks) => {
  expect(axisTicks(largest)).toEqual(ticks);
});

test("a line has a point for every value, with zero at the bottom", () => {
  expect(linePath([0, 5, 10], 10)).toBe("M0 100L50 50L100 0");
  expect(linePath([0, 0, 0], 1)).toBe("M0 100L50 100L100 100");
});
