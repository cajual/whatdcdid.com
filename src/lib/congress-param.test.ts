import { expect, test } from "vitest";
import {
  congressFromParam,
  congressQuery,
  emptyListSentence,
} from "./congress-param";

// The 120th Congress starts at noon in Washington, which is 17:00 UTC in January.
const before = new Date("2027-01-03T16:59:59Z");
const after = new Date("2027-01-03T17:00:00Z");

test("a covered Congress that has started is used", () => {
  expect(congressFromParam("119", before)).toBe(119);
  expect(congressFromParam("119", after)).toBe(119);
  expect(congressFromParam("120", after)).toBe(120);
});

test("the 120th Congress is not used before it starts", () => {
  expect(congressFromParam("120", before)).toBe(119);
});

test.each(["7", "121", "abc", "", "119.0", " 119", "0x77", null])(
  "%j falls back to the current Congress",
  (value) => {
    expect(congressFromParam(value, before)).toBe(119);
    expect(congressFromParam(value, after)).toBe(120);
  },
);

test("an empty list in a sitting Congress says when that Congress began", () => {
  expect(emptyListSentence(120, after)).toBe(
    "The 120th Congress began on January 3, 2027, and this site has no records from it yet.",
  );
});

test("an empty list in an ended Congress says when that Congress ended", () => {
  expect(emptyListSentence(119, after)).toBe(
    "This site has no records from the 119th Congress, which ended on January 3, 2027.",
  );
});

test.each([
  ["", "?congress=120"],
  ["stage=law&type=hr", "?stage=law&type=hr&congress=120"],
  ["stage=law&page=3", "?stage=law&congress=120"],
  ["congress=119&stage=law", "?congress=120&stage=law"],
  ["congress=119&congress=7", "?congress=120"],
  // A bill is of one Congress, so the votes on it are not in another.
  ["congress=119&bill=119-hr-1&chamber=house", "?congress=120&chamber=house"],
  ["state=%26page%3D2%22%3E", "?state=%26page%3D2%22%3E&congress=120"],
])("switching Congress on ?%s gives %s", (query, expected) => {
  const params = new URLSearchParams(query);
  expect(congressQuery(params, 120)).toBe(expected);
  // The caller's own parameters are left alone.
  expect(params.toString()).toBe(query);
});
