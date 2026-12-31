import { describe, expect, test } from "vitest";
import {
  type VoteKind,
  voteKinds,
  voteOutcomes,
  votePositions,
} from "../db/schema";
import { letterLabel, partyOfLetter } from "./parties";
import {
  billVotesShown,
  castGroups,
  castSentence,
  excerpt,
  kindSentence,
  limitsOf,
  outcomeLabel,
  partiesOfVote,
  requirementLine,
  sourceCast,
  sourceLink,
  tieLine,
  titlesNote,
  voteHeadline,
  voteKindLabels,
  voteShortName,
  votesBehindSentence,
  voteTitle,
} from "./votes";

const vote = {
  chamber: "house",
  question: "On Passage",
  kind: "passage",
  outcome: "passed",
  resultText: "Passed",
  subject: null,
  bill: { congress: 119, type: "hr", number: 1, title: "A title" },
} as const;

test("every kind has its label", () => {
  expect(voteKinds.map((kind) => voteKindLabels[kind])).toEqual([
    "Vote to pass",
    "Amendment",
    "Procedure",
    "Ending debate",
    "Nomination",
    "Veto override",
    "Attendance call",
    "Election",
    "Other",
  ]);
});

test("every kind but other has a sentence", () => {
  const sentence = (kind: VoteKind) =>
    kindSentence({ kind, requirement: null, subject: null });
  expect(voteKinds.map(sentence)).toEqual([
    "A vote on whether the chamber passes or agrees to the measure itself.",
    "A vote on a proposed change to a measure, not on the measure itself.",
    "A vote on how the chamber handles a measure, such as whether to take it up, set it aside, or send it back to a committee.",
    "A vote on whether to end debate on a matter so that the Senate can vote on it.",
    "A vote on whether the Senate confirms a person the president has named to a post.",
    "A vote on whether a bill becomes law although the president rejected it. It needs two thirds of those voting in each chamber.",
    "A call to record which members are present. Nothing is decided.",
    "A vote in which each member names a person for an office, such as Speaker of the House.",
    null,
  ]);
});

test("ending debate is said to need 60 senators only where the record says so", () => {
  // Most of the 119th's cloture votes were on nominations, which needed a majority.
  expect(
    kindSentence({ kind: "cloture", requirement: "3/5", subject: null }),
  ).toBe(
    "A vote on whether to end debate on a matter so that the Senate can vote on it. It usually needs 60 of the 100 senators.",
  );
  expect(
    kindSentence({ kind: "cloture", requirement: "1/2", subject: null }),
  ).toBe(
    "A vote on whether to end debate on a matter so that the Senate can vote on it.",
  );
});

test("a vote on several nominations is said to be on people", () => {
  const sentence = (subject: string) =>
    kindSentence({ kind: "nomination", requirement: "1/2", subject });
  const one =
    "A vote on whether the Senate confirms a person the president has named to a post.";
  expect(sentence("Confirmation: Ann One, of Ohio, to be a Judge")).toBe(one);
  expect(sentence("Confirmation: Executive Calendar Nos: 1, 2, En Bloc")).toBe(
    "A vote on whether the Senate confirms people the president has named to posts.",
  );
});

describe("the line on what a vote was about", () => {
  const senate = { ...vote, chamber: "senate" } as const;
  const unstored = { ...vote.bill, title: null };

  test("has the title of a stored bill for the House, and for a vote to pass", () => {
    const bills = { text: "A title", from: "bill" };
    expect(voteTitle(vote)).toEqual(bills);
    expect(voteTitle({ ...vote, kind: "amendment" })).toEqual(bills);
    expect(voteTitle({ ...senate, subject: "H.R. 1, As Amended" })).toEqual(
      bills,
    );
  });

  test("has the Senate's own title for its other votes, and without a stored bill", () => {
    const own = { text: "Motion to Proceed", from: "senate" };
    const subject = "Motion to Proceed";
    expect(voteTitle({ ...senate, kind: "procedural", subject })).toEqual(own);
    expect(voteTitle({ ...senate, bill: unstored, subject })).toEqual(own);
    expect(voteTitle({ ...vote, bill: null })).toBeNull();
    expect(voteTitle({ ...vote, bill: unstored })).toBeNull();
  });

  test("is explained by where the titles in the list are from", () => {
    const own = { ...senate, kind: "cloture", subject: "Motion" } as const;
    const billTitles = "Titles of bills are the ones on Congress.gov.";
    expect(titlesNote([vote])).toBe(billTitles);
    expect(titlesNote([vote, own])).toBe(
      `${billTitles} Where a Senate vote shows other text, it is the Senate's own title.`,
    );
    expect(titlesNote([own])).toBe(
      "The text under a Senate vote is the Senate's own title for it.",
    );
    expect(titlesNote([{ ...vote, bill: null }])).toBeNull();
    // A bill's page does not repeat the bill's title.
    expect(titlesNote([vote, own], { onBillPage: true })).toBe(
      "The text under a Senate vote is the Senate's own title for it.",
    );
    expect(
      titlesNote([{ ...senate, subject: "As Amended" }], { onBillPage: true }),
    ).toBe("The text under a Senate vote is the Senate's own title for it.");
  });
});

test("an outcome has its word, and a result that is neither keeps the source's", () => {
  expect(
    voteOutcomes.map((outcome) => outcomeLabel({ ...vote, outcome })),
  ).toEqual(["Passed", "Failed"]);
  expect(
    outcomeLabel({
      kind: "election",
      outcome: null,
      resultText: "Johnson (LA)",
    }),
  ).toBe("Johnson (LA)");
  // The House records a quorum call as "Passed", although it decides nothing.
  expect(
    outcomeLabel({ kind: "quorum", outcome: null, resultText: "Passed" }),
  ).toBeNull();
});

test("what one member cast cannot be read as the outcome of the vote", () => {
  expect(votePositions.map((cast) => castSentence(cast, "Jeffries"))).toEqual([
    "Voted yes",
    "Voted no",
    "Voted present",
    "Did not vote",
    "Voted for Jeffries",
  ]);
});

describe("the votes that a bill's page shows", () => {
  /** One vote for each letter, oldest first: a passage, a veto override, or something else. */
  const votesOf = (letters: string) =>
    [...letters].map((letter, index) => ({
      number: index + 1,
      kind:
        ({ p: "passage", v: "veto-override" } as const)[letter] ??
        ("procedural" as const),
    }));
  const shown = (letters: string) =>
    billVotesShown(votesOf(letters)).map(({ number }) => number);

  test("are all of them up to ten", () => {
    expect(shown("")).toEqual([]);
    expect(shown("p.........")).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  test("are then those to pass it and the newest others, in the order of their dates", () => {
    expect(shown("...........")).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(shown("p...v.........")).toEqual([
      1, 5, 7, 8, 9, 10, 11, 12, 13, 14,
    ]);
    expect(shown("..........p.")).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  test("are the oldest of more than ten votes to pass it", () => {
    expect(shown(".pppppppppppp.")).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });
});

test.each([
  ["yea", "Yea", null],
  ["yea", "Aye", "Aye"],
  ["yea", "Guilty", "Guilty"],
  ["nay", "Nay", null],
  ["nay", "No", null],
  ["nay", "NO", null],
  ["nay", "Not Guilty", "Not Guilty"],
  ["present", "Present", null],
  ["present", "Present, Giving Live Pair", "Present, Giving Live Pair"],
  ["not-voting", "Not Voting", null],
  ["other", "Jeffries", null],
] as const)("%s recorded as %s adds %s", (cast, castText, expected) => {
  expect(sourceCast(cast, castText)).toBe(expected);
});

test("a vote's short name has its number and the year of its session", () => {
  const session = { ...vote, congress: 119, session: 2 };
  expect(voteShortName({ ...session, chamber: "house", number: 74 })).toBe(
    "House vote 74, 2026",
  );
  // The numbers start again with each session, which can run into the next January.
  const inJanuary = { ...session, votedOn: "2027-01-02" };
  expect(voteShortName({ ...inJanuary, chamber: "senate", number: 292 })).toBe(
    "Senate vote 292, 2026",
  );
  expect(
    voteShortName({ ...session, session: 1, chamber: "house", number: 362 }),
  ).toBe("House vote 362, 2025");
  expect(
    voteShortName({
      ...session,
      congress: 120,
      session: 1,
      chamber: "senate",
      number: 1,
    }),
  ).toBe("Senate vote 1, 2027");
});

describe("the headline", () => {
  const measure = (type: "hr" | "sjres" | "hres" | "sconres") => ({
    ...vote.bill,
    type,
    number: 5,
  });
  test.each([
    ["house", "hr", "passed", "The House passed H.R. 5"],
    ["senate", "sjres", "failed", "The Senate did not pass S.J.Res. 5"],
    ["house", "hres", "passed", "The House agreed to H.Res. 5"],
    ["senate", "sconres", "failed", "The Senate did not agree to S.Con.Res. 5"],
  ] as const)(
    "of a %s vote on passing %s that %s",
    (chamber, type, outcome, headline) => {
      expect(
        voteHeadline({ ...vote, chamber, outcome, bill: measure(type) }),
      ).toEqual({ headline, outcome: null });
    },
  );

  test("of a passage without a stored bill, an outcome, or the bill itself is the question", () => {
    const question = { headline: "On Passage", outcome: "Passed" };
    expect(voteHeadline({ ...vote, bill: null })).toEqual(question);
    expect(
      voteHeadline({ ...vote, bill: { ...vote.bill, title: null } }),
    ).toEqual(question);
    expect(
      voteHeadline({ ...vote, outcome: null, resultText: "Vacated" }),
    ).toEqual({ headline: "On Passage", outcome: "Vacated" });
    // A conference report is not the bill as a chamber first passes it.
    const report = "On Agreeing to the Conference Report";
    expect(voteHeadline({ ...vote, question: report }).headline).toBe(report);
  });

  const nomination = {
    ...vote,
    chamber: "senate",
    kind: "nomination",
    question: "On the Nomination",
    bill: null,
  } as const;
  test.each([
    [
      "Confirmation: Keith Bass, of Texas, to be X",
      "passed",
      "confirmed a nomination",
    ],
    [null, "failed", "did not confirm a nomination"],
    [
      "Confirmation: En Bloc Nominations Provided for",
      "passed",
      "confirmed a group of nominations",
    ],
    [
      "Confirmation: Executive Calendar Nos: 89, 105",
      "failed",
      "did not confirm a group of nominations",
    ],
  ] as const)("of a vote on %s that %s", (subject, outcome, words) => {
    expect(voteHeadline({ ...nomination, subject, outcome })).toEqual({
      headline: `The Senate ${words}`,
      outcome: null,
    });
  });

  test("of an election is the question alone, and of the rest the question and the outcome", () => {
    expect(
      voteHeadline({
        ...vote,
        kind: "election",
        question: "Election of the Speaker",
        outcome: null,
        resultText: "Johnson (LA)",
        bill: null,
      }),
    ).toEqual({ headline: "Election of the Speaker", outcome: null });
    expect(
      voteHeadline({
        ...vote,
        kind: "amendment",
        question: "On Agreeing to the Amendment",
        outcome: "failed",
      }),
    ).toEqual({ headline: "On Agreeing to the Amendment", outcome: "Failed" });
  });
});

test.each([
  [null, null],
  ["2/3", "Needed to pass: 2/3 of those voting"],
  ["3/5", "Needed to pass: three fifths of all senators"],
  // A tie is half of those voting, and it fails.
  ["1/2", "Needed to pass: more than half of those voting"],
])("the requirement %s is written as %s", (requirement, expected) => {
  expect(requirementLine(requirement)).toBe(expected);
});

test("a broken tie names who broke it and how", () => {
  expect(
    tieLine({
      tieBreakerBy: "Vice President of the United States",
      tieBreakerCast: "Yea",
    }),
  ).toBe("The Vice President of the United States broke the tie, voting Yea.");
  expect(tieLine({ tieBreakerBy: "Somebody", tieBreakerCast: "Nay" })).toBe(
    "Somebody broke the tie, voting Nay.",
  );
  expect(tieLine({ tieBreakerBy: null, tieBreakerCast: null })).toBeNull();
});

const position = (
  cast: "yea" | "nay" | "present" | "not-voting" | "other",
  party: string,
  castText = "",
) => ({
  cast,
  castText,
  party,
});

test("parties go by name, then any other letter", () => {
  expect(
    partiesOfVote(["R", "ID", "D", "A", "I", "R"].map((party) => ({ party }))),
  ).toEqual(["D", "I", "R", "A", "ID"]);
});

test("a letter without a name on this site stays as the record gives it", () => {
  expect(["D", "I", "R", "ID"].map(partyOfLetter)).toEqual([
    "Democrat",
    "Independent",
    "Republican",
    "ID",
  ]);
  expect(letterLabel("D", 1)).toBe("Democrat");
  expect(letterLabel("I", 2)).toBe("Independents");
  expect(letterLabel("ID", 2)).toBe("listed as “ID”");
});

test("the four casts are counted by party, with zeros, and add up", () => {
  const groups = castGroups("passage", [
    position("yea", "R"),
    position("nay", "D"),
    position("nay", "ID"),
    position("not-voting", "R"),
  ]);
  expect(groups.map(({ key, label, total }) => [key, label, total])).toEqual([
    ["yea", "Yes", 1],
    ["nay", "No", 2],
    ["present", "Present", 0],
    ["not-voting", "Did not vote", 1],
  ]);
  expect(
    groups.map(({ parties }) => parties.map(({ count }) => count)),
  ).toEqual([
    [0, 1, 0],
    [1, 0, 1],
    [0, 0, 0],
    [0, 1, 0],
  ]);
});

test("an election is counted by the name given, largest first, then those who gave none", () => {
  const groups = castGroups("election", [
    position("other", "R", "Emmer"),
    position("other", "D", "Jeffries"),
    position("present", "R", "Present"),
    position("other", "R", "Johnson (LA)"),
    position("other", "R", "Johnson (LA)"),
    position("other", "D", "Adams"),
  ]);
  expect(groups.map(({ key, total }) => [key, total])).toEqual([
    ["Johnson (LA)", 2],
    ["Adams", 1],
    ["Emmer", 1],
    ["Jeffries", 1],
    ["present", 1],
  ]);
});

test("an attendance call has no yes and no", () => {
  const groups = castGroups("quorum", [position("present", "R")]);
  expect(groups.map(({ label, total }) => [label, total])).toEqual([
    ["Present", 1],
    ["Did not vote", 0],
  ]);
});

test.each([
  ["https://clerk.house.gov/evs/2026/roll074.xml", "clerk.house.gov"],
  ["https://www.senate.gov/legislative/x.htm", "senate.gov"],
  ["https://clerk.house.gov.example.test/", null],
  ["http://www.senate.gov/x", null],
  ["javascript:alert(1)", null],
])("the source %s is linked as %s", (url, label) => {
  expect(sourceLink(url)).toEqual(label && { label, href: url });
});

test("a long subject is cut at a word, and a short one is whole", () => {
  expect(excerpt("Confirmation: a person")).toBeNull();
  const long = `Confirmation: ${"Nos. 89, ".repeat(400)}`.trim();
  const lead = excerpt(long);
  expect(lead?.length).toBeLessThanOrEqual(161);
  expect(lead).toMatch(/\S…$/);
  expect(long.startsWith(lead?.slice(0, -1) ?? "?")).toBe(true);
  // One word that is longer than the limit.
  expect(excerpt("x".repeat(500))).toHaveLength(161);
});

test("each limit that came with a link has a sentence and what drops it", () => {
  expect(limitsOf({ congress: 119, kind: "passage" }, null)).toEqual([]);
  expect(
    limitsOf(
      {
        congress: 119,
        bill: { congress: 119, type: "hr", number: 1 },
        member: "A000371",
        window: { from: "2026-12-02", to: "2026-12-31" },
      },
      "Pete Aguilar",
    ),
  ).toEqual([
    { sentence: "Showing only votes on H.R. 1.", without: { bill: undefined } },
    {
      sentence: "Showing only votes whose record lists Pete Aguilar.",
      without: { member: undefined },
    },
    {
      sentence: "Showing only votes from December 2 to 31, 2026.",
      without: { window: undefined },
    },
  ]);
  const day = { from: "2026-12-02", to: "2026-12-02" };
  expect(limitsOf({ congress: 119, window: day }, null)[0]?.sentence).toBe(
    "Showing only votes on December 2, 2026.",
  );
});

test.each([
  ["house", "House"],
  ["senate", "Senate"],
] as const)("the %s line says no more than is known", (chamber, name) => {
  const since = new Date("2026-12-20T09:05:00Z");
  expect(votesBehindSentence({ chamber, since })).toBe(
    `${name} votes were last loaded without a stop on December 20, 2026 at 9:05 AM UTC.`,
  );
  expect(votesBehindSentence({ chamber, since: null })).toBe(
    `${name} votes may be behind.`,
  );
  const left = (pending: number, rejected: number) =>
    votesBehindSentence({ chamber, pending, rejected });
  expect(left(1, 0)).toBe(`1 ${name} vote could not be loaded.`);
  expect(left(1200, 0)).toBe(`1,200 ${name} votes could not be loaded.`);
  expect(left(1200, 3)).toBe(
    `1,200 ${name} votes could not be loaded. 3 entries in the ${name}'s list of votes could not be read.`,
  );
  expect(left(0, 1)).toBe(
    `1 entry in the ${name}'s list of votes could not be read.`,
  );
  expect(left(0, 2)).toBe(
    `2 entries in the ${name}'s list of votes could not be read.`,
  );
});
