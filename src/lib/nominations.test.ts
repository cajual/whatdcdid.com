import { expect, test } from "vitest";
import type { NominationGaps, NominationsPage } from "../queries/nominations";
import {
  barParts,
  civilianHeading,
  confirmationTimes,
  confirmedSentence,
  daysBetween,
  largestVoteFact,
  longestFact,
  nominationNotes,
  nominationsPath,
  organizationNotes,
  parseNominationParams,
  peopleOf,
  readCounts,
  saysVice,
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

// Every number is another one, so that none can stand in the place of another.
const counted = {
  stateCounts: [
    { state: "confirmed", count: 40 },
    { state: "returned", count: 7 },
    { state: "no-final-action", count: 30 },
    { state: "list", count: 4 },
    { state: "waiting", count: 20 },
  ],
  civilian: 101,
  military: 900,
  unknownActions: 3,
  withoutOrganization: 2,
} satisfies Partial<NominationsPage>;
const gaps: NominationGaps = {
  rejected: 5,
  malformedOrganizations: 6,
  unlisted: 3,
  unlistedIds: ["PN7", "PN8", "PN9"],
  unnamed: 0,
  lagging: 12,
  unknownAfterOutcome: 11,
  outcomeOnlyInText: 13,
};
const noGaps: NominationGaps = {
  rejected: 0,
  malformedOrganizations: 0,
  unlisted: 0,
  unlistedIds: [],
  unnamed: 0,
  lagging: 0,
  unknownAfterOutcome: 0,
  outcomeOnlyInText: 0,
};

test("says nothing when nothing is in doubt", () => {
  const page = {
    ...counted,
    stateCounts: counted.stateCounts.slice(0, 3),
    unknownActions: 0,
    withoutOrganization: 0,
    gaps: noGaps,
  };
  expect(nominationNotes(page)).toEqual([]);
  expect(organizationNotes(page)).toEqual([]);
});

test("says every way in which the numbers may be off", () => {
  expect(nominationNotes({ ...counted, gaps })).toEqual([
    "20 nominations wait for an update, so the number of any outcome, or of lists, may be up to 20 too low.",
    "For up to 12 of those, Congress.gov's details were behind its own list when this site last looked. A nomination waits until they have caught up.",
    "3 of those without a final action have an entry in the record of a kind this site does not know, so the number without a final action may be up to 3 too high.",
    "The latest action of up to 13 of those without a final action reads like an outcome that the record does not mark as one.",
    "Up to 11 nominations with an outcome have a later entry in the record of a kind this site does not know, so that outcome may no longer hold.",
    "Up to 5 entries in Congress.gov's list could not be read, counted over every Congress on this site, so the numbers on this page may be up to 5 too low.",
    "Congress.gov no longer lists up to 3 nominations that this site still counts (PN7, PN8, PN9), so the numbers on this page may be up to 3 too high.",
  ]);
  expect(organizationNotes({ ...counted, gaps })).toEqual([
    "2 civilian nominations have no organization here and are in no organization's list.",
    "The organization of up to 6 nominations could not be read, so the numbers for an organization may be off by up to 6.",
  ]);
});

test("a number of the whole run is never more than the page has", () => {
  const many = {
    ...gaps,
    rejected: 1200,
    unlisted: 1200,
    lagging: 1200,
    unknownAfterOutcome: 1200,
    outcomeOnlyInText: 1200,
    malformedOrganizations: 1200,
  };
  const [, lagging, , inText, afterOutcome, rejected, unlisted] =
    nominationNotes({ ...counted, gaps: many });
  expect(lagging).toContain("For up to 20 of those,");
  expect(inText).toContain("up to 30 of those");
  expect(afterOutcome).toContain("Up to 47 nominations with an outcome");
  // These are not on the page, so the page cannot limit them.
  expect(rejected).toContain("Up to 1,200 entries");
  expect(unlisted).toContain(
    "up to 1,001 nominations that this site still counts (among them PN7, PN8, PN9)",
  );
  expect(organizationNotes({ ...counted, gaps: many })[1]).toContain(
    "up to 101 nominations",
  );
});

test("says that some of those that wait may never be updated, when the run does not name all", () => {
  const notes = (unnamed: number) =>
    nominationNotes({ ...counted, gaps: { ...gaps, unlisted: 30, unnamed } });
  expect(notes(14)[1]).toBe(
    "Up to 14 of these are no longer listed and will not be updated.",
  );
  expect(notes(50)[1]).toContain("Up to 20 of these");
  expect(notes(1)[1]).toBe(
    "Up to 1 of these is no longer listed and will not be updated.",
  );
  expect(notes(0).join()).not.toContain("will not be updated");
});

test("leaves out a number of the run when the page has none it can be about", () => {
  const page = {
    ...counted,
    stateCounts: [{ state: "list" as const, count: 4 }],
    unknownActions: 0,
    gaps: { ...gaps, rejected: 0, unlisted: 0, unlistedIds: [] },
  };
  expect(nominationNotes(page)).toEqual([]);
});

test("the notes use the singular for one", () => {
  const one = {
    stateCounts: [
      { state: "rejected" as const, count: 1 },
      { state: "no-final-action" as const, count: 1 },
      { state: "waiting" as const, count: 1 },
    ],
    civilian: 3,
    military: 0,
    unknownActions: 1,
    withoutOrganization: 1,
    gaps: { ...gaps, rejected: 1, unlisted: 1, unlistedIds: ["PN7"] },
  };
  expect(nominationNotes(one)).toEqual([
    "1 nomination waits for an update, so the number of any outcome, or of lists, may be up to 1 too low.",
    "For up to 1 of those, Congress.gov's details were behind its own list when this site last looked. A nomination waits until they have caught up.",
    "1 of those without a final action has an entry in the record of a kind this site does not know, so the number without a final action may be up to 1 too high.",
    "The latest action of up to 1 of those without a final action reads like an outcome that the record does not mark as one.",
    "Up to 1 nomination with an outcome has a later entry in the record of a kind this site does not know, so that outcome may no longer hold.",
    "Up to 1 entry in Congress.gov's list could not be read, counted over every Congress on this site, so the numbers on this page may be up to 1 too low.",
    "Congress.gov no longer lists up to 1 nomination that this site still counts (PN7), so the numbers on this page may be up to 1 too high.",
  ]);
  expect(organizationNotes(one)[0]).toBe(
    "1 civilian nomination has no organization here and is in no organization's list.",
  );
});

test("counts as read only what has a current outcome or none", () => {
  expect(readCounts(counted.stateCounts)).toEqual({
    total: 77,
    parts: counted.stateCounts.slice(0, 3),
  });
  // A chosen outcome without a nomination is no part of the bar.
  expect(
    readCounts([
      { state: "rejected", count: 0 },
      { state: "list", count: 4 },
      { state: "unlisted", count: 2 },
    ]),
  ).toEqual({ total: 0, parts: [] });
});

test("says whose confirmations are counted, and who is left out", () => {
  const all = { timed: 734, confirmed: 734, waiting: 0, unlisted: 0 };
  expect(confirmedSentence(all)).toBe(
    "Counts the 734 civilian nominations that this site has recorded as confirmed; lists of people are not in it.",
  );
  expect(
    confirmedSentence({ ...all, waiting: 2, organization: "Peace Corps" }),
  ).toBe(
    "Counts the 734 civilian nominations under Peace Corps that this site has recorded as confirmed; lists of people are not in it, nor are 2 waiting for an update.",
  );
  expect(confirmedSentence({ ...all, waiting: 2, unlisted: 1 })).toContain(
    "nor are 2 waiting for an update and 1 no longer listed.",
  );
  expect(confirmedSentence({ ...all, unlisted: 1 })).toContain(
    "nor is 1 no longer listed.",
  );
  expect(
    confirmedSentence({ ...all, timed: 1, confirmed: 1, waiting: 1 }),
  ).toBe(
    "Counts the 1 civilian nomination that this site has recorded as confirmed; lists of people are not in it, nor is 1 waiting for an update.",
  );
  expect(confirmedSentence({ ...all, timed: 8, confirmed: 10 })).toBe(
    "Counts 8 of the 10 civilian nominations that this site has recorded as confirmed; lists of people are not in it. The dates of the other 2 are in the wrong order in the record.",
  );
});

test("explains “vice” only where it stands before a name", () => {
  const explains = (description: string | null) => saysVice([{ description }]);
  expect(explains("A. B., of Ohio, to be a Judge, vice C. D., retired.")).toBe(
    true,
  );
  for (const other of [
    "A. B., of Ohio, to be a Judge, vice a new position created by law.",
    "A. B., of Ohio, to be Under Secretary and vice chair.",
    null,
  ]) {
    expect(explains(other)).toBe(false);
  }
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

test("takes the lower of the two in the middle, and none for fewer than five", () => {
  const median = (...days: number[]) =>
    confirmationTimes(days.map((day) => ({ days: day, count: 1 })))?.median;
  expect(median(5)).toBeNull();
  expect(median(5, 9, 11, 12)).toBeNull();
  expect(median(5, 9, 11, 12, 20)).toBe(11);
  expect(median(5, 9, 11, 12, 20, 30)).toBe(11);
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

test("the longest time stands beside the middle one, and only if it is longer", () => {
  const fact = (days: { days: number; count: number }[]) =>
    longestFact(confirmationTimes(days));
  expect(
    fact([
      { days: 9, count: 3 },
      { days: 350, count: 2 },
    ]),
  ).toEqual({
    figure: "350 days",
    text: "is the longest that a confirmation recorded here took. Half took 9 days or less.",
  });
  // All alike, too few for a middle, and none.
  expect(fact([{ days: 9, count: 5 }])).toBeNull();
  expect(
    fact([
      { days: 9, count: 1 },
      { days: 350, count: 3 },
    ]),
  ).toBeNull();
  expect(fact([])).toBeNull();
});

test("the vote that confirmed the most has its number and its day", () => {
  expect(largestVoteFact(null)).toBeNull();
  expect(
    largestVoteFact({ number: 547, votedOn: "2025-10-07", count: 107 }),
  ).toEqual({
    figure: "107",
    text: "civilian nominations are recorded here as confirmed in one Senate vote, number 547 on October 7, 2025. No other vote here has as many.",
  });
});
