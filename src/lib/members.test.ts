import { expect, test } from "vitest";
import {
  chamberFigure,
  countsLoadedSentence,
  countsStartSentence,
  memberCountSentence,
  membersPath,
  noLongerServingSentence,
  noMembersSentence,
  parseMembersParams,
  termYears,
} from "./members";

test.each([
  ["", undefined, undefined],
  ["chamber=house&state=PA", "house", "PA"],
  ["state=pa", undefined, "PA"],
  ["state=pr", undefined, "PR"],
  ["chamber=&state=", undefined, undefined],
  ["chamber=House&state=ZZ", undefined, undefined],
  ["chamber=nonsense&state=nonsense", undefined, undefined],
  ["chamber=senate%00&state=PA%00", undefined, undefined],
  ["state=toString", undefined, undefined],
])("?%s is read as chamber %s, state %s", (query, chamber, state) => {
  expect(parseMembersParams(new URLSearchParams(query))).toEqual({
    chamber,
    state,
  });
});

test("the address of a list names its Congress and only the filters in force", () => {
  expect(membersPath({ congress: 119 })).toBe("/members?congress=119");
  expect(membersPath({ congress: 119, chamber: "house", state: "PA" })).toBe(
    "/members?congress=119&chamber=house&state=PA",
  );
});

test.each([
  [{ congress: 119 }, 1, "1 member of the 119th Congress."],
  [{ congress: 119 }, 1557, "1,557 members of the 119th Congress."],
  [
    { congress: 119, chamber: "senate" },
    100,
    "100 members of the Senate in the 119th Congress.",
  ],
  [
    { congress: 119, chamber: "house", state: "OH" },
    15,
    "15 members of the House in the 119th Congress representing Ohio.",
  ],
] as const)("%j with %i members is described", (list, total, expected) => {
  expect(memberCountSentence(list, total)).toBe(expected);
});

test("a filter that matches nobody is named", () => {
  expect(noMembersSentence({ congress: 119, state: "GU" })).toBe(
    "This site has no members of the 119th Congress representing Guam.",
  );
});

test.each([
  [0, null],
  [
    1,
    "1 member listed here no longer holds the seat shown and is marked “No longer serving”.",
  ],
  [
    12,
    "12 members listed here no longer hold the seat shown and are marked “No longer serving”.",
  ],
])("%i members who left are explained", (count, expected) => {
  expect(noLongerServingSentence(count)).toBe(expected);
});

const democrat = { letter: "D", name: "Democrat" };
const republican = { letter: "R", name: "Republican" };
const row = { title: "Representative", party: democrat, serving: true };

const house = [
  row,
  { ...row, party: republican },
  { ...row, party: null },
  { ...row, serving: false },
  { ...row, title: null, serving: null },
];

test("in a Congress in session, a chamber's figure counts who serves now", () => {
  expect(chamberFigure("house", 119, house, false)).toMatchObject({
    total: 3,
    count: "3 members",
    parties: [
      { party: "Democrat", count: 1 },
      { party: "Republican", count: 1 },
      { party: null, count: 1 },
    ],
    notes: [
      "People serving in the House now, according to Congress.gov.",
      "The count leaves out 1 member whose current seat the records do not settle.",
    ],
  });
});

test("in a Congress that has ended, it counts everyone who served", () => {
  expect(chamberFigure("house", 119, house, true)).toMatchObject({
    count: "5 members",
    parties: [
      { party: "Democrat", count: 3 },
      { party: "Republican", count: 1 },
      { party: null, count: 1 },
    ],
    notes: [
      "Everyone who served in the House during the 119th Congress, which can be more people than the House has seats.",
    ],
  });
});

test("members of the House with another title are named", () => {
  const delegate = { ...row, title: "Delegate" };
  const commissioner = { ...row, title: "Resident Commissioner" };
  const noteFor = (rows: (typeof row)[]) =>
    chamberFigure("house", 119, rows, false).notes[1];
  expect(noteFor([row, delegate])).toBe(
    "The count includes 1 Delegate, who represents a place that is not a state.",
  );
  expect(noteFor([commissioner, delegate, row, delegate])).toBe(
    "The count includes 2 Delegates and 1 Resident Commissioner, who represent places that are not states.",
  );
  expect(noteFor([row, { ...delegate, serving: false }])).toBeUndefined();
});

test("a chamber without anyone to count says so", () => {
  expect(chamberFigure("senate", 120, [], false)).toMatchObject({
    total: 0,
    empty: "This site has no record of anyone serving in the Senate now.",
  });
  expect(chamberFigure("senate", 119, [], true).empty).toBe(
    "This site has no record of anyone who served in the Senate during the 119th Congress.",
  );
});

test.each([
  [2025, null, "From 2025"],
  [2025, 2026, "2025 to 2026"],
  [2025, 2025, "2025"],
])("a term from %i to %s reads %s", (start, end, expected) => {
  expect(termYears(start, end)).toBe(expected);
});

test("the counts of a member's bills say where they start", () => {
  expect(countsStartSentence()).toBe(
    "Both counts start with the 119th Congress, which began on January 3, 2025.",
  );
});

test.each([
  [0, 0, null],
  [
    1,
    0,
    "This site has not yet loaded the details of 1 of 21,060 bills and resolutions, so the counts leave it out.",
  ],
  [
    18149,
    0,
    "This site has not yet loaded the details of 18,149 of 21,060 bills and resolutions, so the counts leave them out.",
  ],
  [
    0,
    1,
    "1 of 21,060 bills and resolutions has an update waiting and is counted as of its last full load.",
  ],
  [
    0,
    1200,
    "1,200 of 21,060 bills and resolutions have an update waiting and are counted as of their last full load.",
  ],
  [
    2,
    1,
    "This site has not yet loaded the details of 2 of 21,060 bills and resolutions, so the counts leave them out. 1 other has an update waiting and is counted as of its last full load.",
  ],
  [
    1,
    2,
    "This site has not yet loaded the details of 1 of 21,060 bills and resolutions, so the counts leave it out. 2 others have an update waiting and are counted as of their last full load.",
  ],
])(
  "with %i bills not loaded and %i awaiting an update, the counts say so",
  (notLoaded, awaitingUpdate, expected) => {
    expect(
      countsLoadedSentence({ total: 21060, notLoaded, awaitingUpdate }),
    ).toBe(expected);
  },
);
