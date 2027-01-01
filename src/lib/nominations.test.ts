import { expect, test } from "vitest";
import {
  civilianHeading,
  nominationNotes,
  nominationsPath,
  parseNominationParams,
  peopleOf,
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
      updatesWaiting: count,
      unknownActions: count,
      withoutOrganization: count,
      gaps: {
        rejected: count,
        unlisted: count,
        malformedOrganizations: count,
      },
    },
    organization,
  );

test("says nothing when nothing is in doubt", () => {
  expect(notesWith(0, "Peace Corps")).toEqual([]);
});

test("says every way in which the numbers may be off", () => {
  expect(notesWith(1, "Peace Corps")).toEqual([
    "1 nomination still waits for its details, so the number of any outcome, or of lists, may be up to 1 too low.",
    "1 nomination has an update on Congress.gov that is not loaded yet, so it may now have another outcome.",
    "1 of those without a final action has an entry in the record of a kind this site does not know, so the number without a final action may be up to 1 too high.",
    "1 entry in Congress.gov's list could not be read, so the numbers on this page may be up to 1 too low.",
    "Congress.gov no longer lists 1 nomination stored here, so the numbers on this page may be up to 1 too high.",
    "1 civilian nomination has no organization here and is in no organization's list.",
    "The organization of 1 nomination could not be read, so the numbers for an organization may be off by up to 1.",
  ]);
  const several = notesWith(1200);
  // The two on organizations are only for a list limited to one.
  expect(several).toHaveLength(5);
  expect(several[0]).toBe(
    "1,200 nominations still wait for their details, so the number of any outcome, or of lists, may be up to 1,200 too low.",
  );
  expect(several[3]).toContain("1,200 entries in Congress.gov's list");
});
