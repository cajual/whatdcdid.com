import { expect, test } from "vitest";
import { partyFacts } from "./vote-page";
import { castGroups } from "./votes";

const cast = { yes: "yea", no: "nay", absent: "not-voting" } as const;

/** Groups as the page has them, from counts such as `D: { yes: 2 }`. */
const groupsOf = (
  counts: Record<string, Partial<Record<keyof typeof cast, number>>>,
) =>
  castGroups(
    "passage",
    Object.entries(counts).flatMap(([party, casts]) =>
      Object.entries(casts).flatMap(([name, count]) =>
        Array.from({ length: count }, () => ({
          party,
          cast: cast[name as keyof typeof cast],
          castText: name,
        })),
      ),
    ),
  );

test("a party-line vote says which way each party went, and counts those who did not", () => {
  expect(
    partyFacts(
      groupsOf({
        D: { yes: 3, no: 1200, absent: 5 },
        R: { yes: 210, no: 2 },
        I: { yes: 1 },
      }),
    ),
  ).toEqual({
    sentence:
      "This was a party-line vote: more than half of the Democrats who voted yes or no voted no, and more than half of the Republicans who voted yes or no voted yes.",
    crossed: {
      figure: "5",
      text: "of the 1,415 Democrats and Republicans who voted yes or no voted differently from more than half of those in their party.",
    },
  });
});

test("a vote in which most of both parties agreed is not one", () => {
  expect(partyFacts(groupsOf({ D: { yes: 2 }, R: { yes: 3 } }))).toEqual({
    sentence:
      "This was not a party-line vote: more than half of the Democrats who voted yes or no voted yes, and so did more than half of the Republicans who voted yes or no.",
    crossed: null,
  });
});

test.each([
  ["a party split in half", { D: { yes: 2, no: 2 }, R: { yes: 3 } }],
  ["a party that did not vote", { D: { absent: 2 }, R: { yes: 3 } }],
  ["a party that is not in the record", { R: { yes: 3 } }],
])("nothing is said with %s", (_, counts) => {
  expect(partyFacts(groupsOf(counts))).toBeNull();
});

test("nothing is said of an election", () => {
  const positions = ["D", "R"].map((party) => ({
    party,
    cast: "other" as const,
    castText: party,
  }));
  expect(partyFacts(castGroups("election", positions))).toBeNull();
});
