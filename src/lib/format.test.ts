import { expect, test } from "vitest";
import { ordinal } from "./format";

test.each([
  [111, "111th"],
  [119, "119th"],
  [120, "120th"],
  [121, "121st"],
  [122, "122nd"],
  [123, "123rd"],
])("the ordinal of %i is %s", (number, expected) => {
  expect(ordinal(number)).toBe(expected);
});
