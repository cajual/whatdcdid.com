import type { StoredVote } from "../src/congress/votes";
import type { Chamber } from "../src/db/schema";
import { seedMembers } from "./fixtures";

// The roll-call votes the seed loads. All are made up, with numbers from 90001, which no chamber
// reaches. The seed stores them with the function the ingest uses, so their kinds, outcomes, and
// totals come from the same rules.

type Position = StoredVote["positions"][number];
type Cast = Pick<Position, "cast" | "castText">;

const yea: Cast = { cast: "yea", castText: "Yea" };
const nay: Cast = { cast: "nay", castText: "Nay" };
const absent: Cast = { cast: "not-voting", castText: "Not Voting" };
const present: Cast = { cast: "present", castText: "Present" };

/** Eleven Representatives: five Democrats, five Republicans, and one whose party letter is "ID". */
const representatives = seedMembers.map(
  ({ bioguideId, directOrderName, party, stateCode }) => ({
    bioguideId,
    name: directOrderName,
    party: party?.letter ?? "ID",
    state: stateCode,
  }),
);

/** Has an ID, but is not among the stored members. */
const unstored = {
  bioguideId: "X009099",
  name: "Test Unstored",
  party: "R",
  state: "OH",
};

const senators = [
  { bioguideId: "X009003", name: "Test Senator", party: "I", state: "WY" },
  { bioguideId: "H001082", name: "Kevin Hern", party: "R", state: "OK" },
  { bioguideId: null, name: "Test Unlinked", party: "R", state: "OH" },
  { bioguideId: null, name: "Test Other", party: "D", state: "OH" },
];

type Voter = Omit<Position, "cast" | "castText">;

/** Everyone's cast, by party or by name. */
const cast = (voters: Voter[], casts: Record<string, Cast>): Position[] =>
  voters.map((voter) => ({
    ...voter,
    ...(casts[voter.name] ?? casts[voter.party] ?? absent),
  }));

function vote(
  chamber: Chamber,
  number: number,
  votedOn: string,
  fields: Partial<StoredVote> &
    Pick<StoredVote, "question" | "resultText" | "positions">,
): StoredVote {
  return {
    congress: 119,
    chamber,
    session: 2,
    number,
    votedOn,
    votedAt: null,
    voteType: null,
    requirement: null,
    bill: null,
    amendment: null,
    subject: null,
    tieBreaker: null,
    sourceUrl:
      chamber === "house"
        ? `https://clerk.house.gov/evs/2026/roll${number}.xml`
        : `https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_${number}.htm`,
    listStamp: "seed",
    ...fields,
  };
}

const named = (castText: string): Cast => ({ cast: "other", castText });

export const seedVotes: StoredVote[] = [
  // The passage of a stored bill, with a member who is not stored.
  vote("house", 90001, "2026-12-10", {
    question: "On Passage",
    resultText: "Passed",
    bill: { congress: 119, type: "hr", number: 90103 },
    positions: cast([...representatives, unstored], {
      R: yea,
      D: nay,
      ID: present,
      "Jared F. Golden": yea,
      "Pete Aguilar": absent,
    }),
  }),
  // A failed amendment, with the House's other words for yes and no.
  vote("house", 90002, "2026-12-09", {
    question: "On Agreeing to the Amendment",
    resultText: "Failed",
    amendment: "H.Amdt. 90001",
    bill: { congress: 119, type: "hr", number: 90105 },
    positions: cast(representatives, {
      D: { cast: "yea", castText: "Aye" },
      R: { cast: "nay", castText: "No" },
      ID: { cast: "nay", castText: "No" },
    }),
  }),
  // A bill that is not stored.
  vote("house", 90003, "2026-12-08", {
    question: "On Motion to Suspend the Rules and Pass",
    resultText: "Failed",
    requirement: "2/3",
    bill: { congress: 119, type: "hr", number: 90999 },
    positions: cast(representatives, { R: yea, D: nay, ID: nay }),
  }),
  vote("house", 90004, "2026-12-07", {
    question: "Call of the House",
    resultText: "Passed",
    voteType: "Quorum",
    positions: cast(representatives, { R: present, D: present }),
  }),
  vote("house", 90005, "2026-12-07", {
    question: "Election of the Speaker",
    resultText: "Buchanan",
    positions: cast(representatives, {
      R: named("Buchanan"),
      D: named("Jeffries"),
      ID: named("Buchanan"),
      "Vern Buchanan": present,
      "Dan Newhouse": named("Emmer"),
    }),
  }),
  vote("senate", 90001, "2026-12-10", {
    question: "On the Nomination",
    resultText: "Nomination Confirmed",
    requirement: "1/2",
    subject: "Confirmation: Test Nominee, of Ohio, to be a Test Officer",
    positions: cast(senators, { R: yea, I: yea, D: nay }),
  }),
  vote("senate", 90002, "2026-12-09", {
    question: "On the Cloture Motion",
    resultText: "Cloture Motion Rejected",
    requirement: "3/5",
    subject: "Motion to Invoke Cloture: Test Measure",
    positions: cast(senators, { R: yea, I: nay, D: nay }),
  }),
  vote("senate", 90003, "2026-12-03", {
    question: "On Passage of the Bill",
    resultText: "Bill Passed",
    requirement: "1/2",
    subject: "S. 90103",
    bill: { congress: 119, type: "s", number: 90103 },
    tieBreaker: { by: "Vice President of the United States", cast: "Yea" },
    positions: cast(senators, { R: yea, I: nay, D: nay }),
  }),
  // Many nominations at once, with a title of thousands of characters.
  vote("senate", 90004, "2026-12-02", {
    question: "On the Nomination",
    resultText: "Nomination Confirmed",
    requirement: "1/2",
    subject: `Confirmation: Executive Calendar Nos: ${Array.from({ length: 600 }, (_, index) => index + 90001).join(", ")}, En Bloc`,
    positions: cast(senators, { R: yea, I: absent, D: nay }),
  }),
];

/**
 * Two more votes, one of each Congress, for the last 30 days at `e2eNowInThe120th`. They are only
 * in the database that `databaseInThe120th` names.
 */
export const votesAroundThe120th: StoredVote[] = [
  vote("house", 90006, "2026-12-15", {
    question: "On Passage",
    resultText: "Passed",
    positions: cast(representatives, { R: yea, D: yea, ID: yea }),
  }),
  vote("senate", 90001, "2027-01-06", {
    congress: 120,
    session: 1,
    question: "On the Motion to Proceed",
    resultText: "Motion to Proceed Agreed to",
    requirement: "1/2",
    subject: "Motion to Proceed: Test Measure",
    positions: cast(senators, { R: yea, D: nay, I: absent }),
  }),
];
