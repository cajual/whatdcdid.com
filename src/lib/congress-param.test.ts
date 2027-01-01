import { expect, test } from "vitest";
import {
  allOf,
  congressQuery,
  earlierCongressesSentence,
  earlierCongressSentence,
  emptyListSentence,
  namedCongress,
} from "./congress-param";

// The 120th Congress starts at noon in Washington, which is 17:00 UTC in January.
const before = new Date("2027-01-03T16:59:59Z");
const after = new Date("2027-01-03T17:00:00Z");

test("a covered Congress that has started is used", () => {
  expect(namedCongress("119", before)).toBe(119);
  expect(namedCongress("119", after)).toBe(119);
  expect(namedCongress("120", after)).toBe(120);
});

test("the 120th Congress is not used before it starts", () => {
  expect(namedCongress("120", before)).toBeUndefined();
});

test.each(["7", "121", "abc", "", "119.0", " 119", "0x77", null])(
  "%j names no Congress",
  (value) => {
    expect(namedCongress(value, before)).toBeUndefined();
    expect(namedCongress(value, after)).toBeUndefined();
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

const stillThe119th = { ...allOf(119), named: false };

test("a page says when it shows an earlier Congress, and why", () => {
  expect(earlierCongressSentence("votes", stillThe119th, after)).toBe(
    "The 120th Congress began on January 3, 2027. This site has no votes from it yet, so these are from the 119th Congress.",
  );
  expect(earlierCongressSentence("bills", stillThe119th, after, true)).toBe(
    "The 120th Congress began on January 3, 2027. This site has no bills from it yet, so this page searches those of the 119th Congress.",
  );
  for (const [shown, now] of [
    // Until the 120th begins, the 119th is the one in session.
    [stillThe119th, before],
    // The reader chose it.
    [allOf(119), after],
    [{ ...allOf(120), named: false }, after],
  ] as const) {
    expect(earlierCongressSentence("votes", shown, now)).toBeNull();
    expect(earlierCongressesSentence(shown, now)).toBeNull();
  }
});

test.each([
  [{}, "bills, votes, members, or civilian nominations"],
  [{ members: 120 }, "bills, votes, or civilian nominations"],
  [
    { bills: 120 },
    "laws, bills with a topic, votes, members, or civilian nominations",
  ],
  [
    { bills: 120, topics: 120, members: 120, nominations: 120 },
    "laws or votes",
  ],
  [
    { bills: 120, topics: 120, members: 120, nominations: 120, votes: 120 },
    "laws",
  ],
])("the home page names what is missing once: %j", (arrived, what) => {
  expect(
    earlierCongressesSentence({ ...stillThe119th, ...arrived }, after),
  ).toBe(
    `The 120th Congress began on January 3, 2027. This site has no ${what} from it yet, so those on this page are from the 119th Congress.`,
  );
});
