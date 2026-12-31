import { expect, test } from "vitest";
import { parseBillParams } from "./bill-params";

test("a bill's address gives its key", () => {
  expect(parseBillParams({ congress: "119", type: "hr", number: "1" })).toEqual(
    { congress: 119, type: "hr", number: 1 },
  );
  expect(
    parseBillParams({ congress: "120", type: "sconres", number: "99999" }),
  ).toEqual({ congress: 120, type: "sconres", number: 99_999 });
});

test.each([
  ["7", "hr", "1"],
  ["0119", "hr", "1"],
  ["99999999999", "hr", "1"],
  ["119", "xx", "1"],
  ["119", "HR", "1"],
  ["119", "hr", "0"],
  ["119", "hr", "01"],
  ["119", "hr", "-1"],
  ["119", "hr", "1.5"],
  ["119", "hr", "1e3"],
  ["119", "hr", "1\n"],
  ["119", "hr", "abc"],
  ["119", "hr", "100000"],
  [undefined, undefined, undefined],
])("/bills/%s/%s/%s is not a bill's address", (congress, type, number) => {
  expect(parseBillParams({ congress, type, number })).toBeNull();
});
