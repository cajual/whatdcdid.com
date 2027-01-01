import { expect, test } from "vitest";
import { axisTicks, isolatedPoints, linePath } from "./chart";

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

test.each([
  [4, [0, 1, 2, 3, 4]],
  [41, [0, 10, 20, 30, 40, 50]],
  [50, [0, 10, 20, 30, 40, 50]],
  [51, [0, 20, 40, 60]],
])(
  "with up to five steps an axis up to %i has the values %j",
  (largest, ticks) => {
    expect(axisTicks(largest, 5)).toEqual(ticks);
  },
);

test("a line has a point for every value, with zero at the bottom", () => {
  expect(linePath([0, 5, 10], 10)).toBe("M0 100L50 50L100 0");
  expect(linePath([0, 0, 0], 1)).toBe("M0 100L50 100L100 100");
});

test("a line breaks where a value is missing, and does not drop to zero", () => {
  expect(linePath([100, 50, null, 0, 100], 100)).toBe(
    "M0 0L25 50M75 100L100 0",
  );
  expect(linePath([null, 50, 50], 100)).toBe("M50 50L100 50");
  expect(linePath([null, null], 100)).toBe("");
});

test("a point with none beside it is isolated, because no line shows it", () => {
  expect(isolatedPoints([5, null, 6, 7, null, 0])).toEqual([0, 5]);
  expect(isolatedPoints([null, 3, null])).toEqual([1]);
  expect(isolatedPoints([1, 2, 3])).toEqual([]);
  expect(isolatedPoints([null, null])).toEqual([]);
});
