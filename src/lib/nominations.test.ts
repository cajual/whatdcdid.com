import { expect, test } from "vitest";
import {
  barParts,
  civilianHeading,
  confirmationTimes,
  daysBetween,
  nominationNotes,
  nominationsPath,
  parseNominationParams,
  peopleOf,
  thinPartsSentence,
  titlesOf,
} from "./nominations";

test("reads the filters back from the address of a list", () => {
  const filters = {
    congress: 119,
    state: "no-final-action",
    organization: "Farm & Home / A+B",
  } as const;
  const { searchParams } = new URL(
    nominationsPath({ ...filters, page: 2 }),
    "https://example.com",
  );
  expect(parseNominationParams(searchParams)).toEqual({
    state: filters.state,
    organization: filters.organization,
    page: 2,
  });
  expect(nominationsPath({ congress: 119 })).toBe("/nominations?congress=119");
});

test.each(["outcome=vacant&organization=&page=0", "organization=a%00b", ""])(
  "drops a value that cannot be a filter: %s",
  (query) => {
    expect(parseNominationParams(new URLSearchParams(query))).toEqual({
      state: undefined,
      organization: undefined,
      page: 1,
    });
  },
);

test("uses the singular for one", () => {
  expect([0, 1, 1007].map(civilianHeading)).toEqual([
    "0 civilian nominations",
    "1 civilian nomination",
    "1,007 civilian nominations",
  ]);
  expect([null, 1, 139].map(peopleOf)).toEqual([
    null,
    "1 person",
    "139 people",
  ]);
});

test("names each title once", () => {
  const post = { introText: null, nomineeCount: 1 };
  expect(
    titlesOf([
      { ...post, positionTitle: "Governor" },
      { ...post, positionTitle: null },
      { ...post, positionTitle: "Governor" },
      { ...post, positionTitle: "Director" },
    ]),
  ).toEqual(["Governor", "Director"]);
});

const notesWith = (count: number, organization?: string) =>
  nominationNotes(
    {
      stateCounts: [{ state: "waiting", count }],
      unknownActions: count,
      withoutOrganization: count,
      gaps: {
        rejected: count,
        unlisted: count,
        unlistedIds: count === 1 ? ["PN7"] : ["PN7", "PN8", "PN9"],
        malformedOrganizations: count,
        lagging: count,
        unknownAfterOutcome: count,
        outcomeOnlyInText: count,
      },
    },
    organization,
  );

test("says nothing when nothing is in doubt", () => {
  expect(notesWith(0, "Peace Corps")).toEqual([]);
});

test("says every way in which the numbers may be off", () => {
  expect(notesWith(1, "Peace Corps")).toEqual([
    "1 nomination waits for an update, so the number of any outcome, or of lists, may be up to 1 too low.",
    "For 1 nomination, Congress.gov's details were behind its own list when this site last looked. A nomination waits until they have caught up.",
    "1 of those without a final action has an entry in the record of a kind this site does not know, so the number without a final action may be up to 1 too high.",
    "The latest action of up to 1 of those without a final action reads like an outcome that the record does not mark as one.",
    "Up to 1 nomination with an outcome has a later entry in the record of a kind this site does not know, so that outcome may no longer hold.",
    "1 entry in Congress.gov's list could not be read, so the numbers on this page may be up to 1 too low.",
    "Congress.gov no longer lists 1 nomination that this site still counts (PN7), so the numbers on this page may be up to 1 too high.",
    "1 civilian nomination has no organization here and is in no organization's list.",
    "The organization of 1 nomination could not be read, so the numbers for an organization may be off by up to 1.",
  ]);
  const several = notesWith(1200);
  // The two on organizations are only for a list limited to one.
  expect(several).toHaveLength(7);
  expect(several[0]).toBe(
    "1,200 nominations wait for an update, so the number of any outcome, or of lists, may be up to 1,200 too low.",
  );
  expect(several[5]).toContain("1,200 entries in Congress.gov's list");
  expect(several[6]).toContain(
    "1,200 nominations that this site still counts (among them PN7, PN8, PN9)",
  );
});

test("says nothing of lagging details when nothing on the page waits", () => {
  const notes = nominationNotes(
    {
      stateCounts: [],
      unknownActions: 0,
      withoutOrganization: 0,
      gaps: {
        rejected: 0,
        unlisted: 0,
        unlistedIds: [],
        malformedOrganizations: 0,
        lagging: 3,
        unknownAfterOutcome: 0,
        outcomeOnlyInText: 0,
      },
    },
    undefined,
  );
  expect(notes).toEqual([]);
});

test("groups the days to a confirmation, with empty groups between", () => {
  const times = confirmationTimes([
    { days: 0, count: 1 },
    { days: 29, count: 1 },
    { days: 30, count: 2 },
    { days: 95, count: 3 },
  ]);
  expect(times).toEqual({
    total: 7,
    median: 30,
    longest: 95,
    groups: [
      { from: 0, to: 29, count: 2 },
      { from: 30, to: 59, count: 2 },
      { from: 60, to: 89, count: 0 },
      { from: 90, to: 119, count: 3 },
    ],
  });
  expect(confirmationTimes([])).toBeNull();
});

test("takes the lower of the two in the middle, so half took at most that long", () => {
  const median = (...days: number[]) =>
    confirmationTimes(days.map((day) => ({ days: day, count: 1 })))?.median;
  expect(median(5)).toBe(5);
  expect(median(5, 9)).toBe(5);
  expect(median(5, 9, 11)).toBe(9);
});

test("the parts of the bar fill it, each as wide as its share", () => {
  const parts = barParts([
    { state: "confirmed", count: 3 },
    { state: "returned", count: 1 },
  ]);
  expect(parts).toEqual([
    { state: "confirmed", count: 3, x: 0, width: 75, isWidened: false },
    { state: "returned", count: 1, x: 75, width: 25, isWidened: false },
  ]);
  expect(thinPartsSentence(parts)).toBeNull();
});

test("a part too thin to see is drawn wider, and the page says so", () => {
  const parts = barParts([
    { state: "confirmed", count: 9800 },
    { state: "rejected", count: 20 },
    { state: "returned", count: 61 },
    { state: "list", count: 119 },
  ]);
  const thin = parts.filter(({ isWidened }) => isWidened);
  expect(thin.map(({ state }) => state)).toEqual([
    "rejected",
    "returned",
    "list",
  ]);
  // Wider than the share of each, also of the one just below the limit.
  for (const { width } of thin) expect(width).toBe(1.2);
  // On a phone, more than the gap of 2 pixels around it.
  expect((360 * 1.2) / 100).toBeGreaterThan(4);
  const last = parts.at(-1);
  expect((last?.x ?? 0) + (last?.width ?? 0)).toBeCloseTo(100);
  expect(thinPartsSentence(parts)).toBe(
    "In the bar, “Rejected” (0.2%), “Returned” (0.6%), and “Lists of people” (1.2%) are drawn wider than their shares so that they can be seen, and the other parts are a little narrower.",
  );
  expect(
    thinPartsSentence(
      barParts([
        { state: "confirmed", count: 998 },
        { state: "rejected", count: 2 },
      ]),
    ),
  ).toBe(
    "In the bar, “Rejected” (0.2%) is drawn wider than its share so that it can be seen, and the other parts are a little narrower.",
  );
});

test("counts the days between two dates", () => {
  expect(daysBetween("2026-06-01", "2026-12-10")).toBe(192);
  expect(daysBetween("2026-03-07", "2026-03-09")).toBe(2);
});
