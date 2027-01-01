import { expect, test } from "vitest";
import { resultScale } from "./result-bar";

const groups = (yea: number, nay: number, absent = 0) => [
  { key: "yea", total: yea },
  { key: "nay", total: nay },
  { key: "present", total: 0 },
  { key: "not-voting", total: absent },
];

test("a share of those voting leaves out who did not vote", () => {
  expect(resultScale(groups(50, 50, 10), "1/2")).toEqual({
    yes: 50,
    no: 50,
    needed: 50,
  });
  expect(resultScale(groups(3, 1, 6), "2/3")?.needed).toBeCloseTo(66.67);
});

test("a share of all senators puts everyone on the bar", () => {
  expect(resultScale(groups(55, 40, 5), "3/5")).toEqual({
    yes: 55,
    no: 40,
    needed: 60,
  });
});

test("the bar has no line for a requirement that is missing or not known", () => {
  expect(resultScale(groups(1, 1), null)?.needed).toBeNull();
  expect(resultScale(groups(1, 1), "3/4")?.needed).toBeNull();
});

test("there is no bar when nobody voted yes or no", () => {
  expect(resultScale(groups(0, 0, 9), "1/2")).toBeNull();
});
