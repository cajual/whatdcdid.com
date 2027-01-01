import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { VoteError } from "./vote-rules";
import {
  countCasts,
  houseVote,
  houseVoteDetail,
  houseVoteListPage,
  houseVoteMembers,
  partyTotalsDiffer,
} from "./votes";

function fixture(name: string) {
  const file = new URL(`../../test/fixtures/votes/${name}`, import.meta.url);
  return JSON.parse(readFileSync(file, "utf8"));
}

/** The recorded answers for a roll call, not yet parsed. */
function recorded(roll: number, session = 2) {
  const detail = fixture(`house-vote.119.${session}.${roll}.json`);
  const list = fixture("house-vote-list.119.2.p1.json");
  return {
    list: {
      // The list of the first session was not recorded up to these votes. The detail has
      // every field of the list's entry.
      houseRollCallVotes:
        session === 1
          ? [{ ...detail.houseRollCallVote }]
          : list.houseRollCallVotes.filter(
              (item: { rollCallNumber: number }) =>
                item.rollCallNumber === roll,
            ),
      pagination: {},
    },
    detail,
    members: fixture(`house-vote.119.${session}.${roll}.members.json`),
  };
}

function build({ list, detail, members }: ReturnType<typeof recorded>) {
  const [item] = houseVoteListPage.parse(list).items;
  if (!item) throw new Error("the list is empty");
  return houseVote(
    item,
    houseVoteDetail.parse(detail),
    houseVoteMembers.parse(members),
  );
}

test("a list page keeps what identifies a vote, its stamp, and the next page", () => {
  const page = houseVoteListPage.parse(
    fixture("house-vote-list.119.2.p1.json"),
  );
  expect(page.next).toBe(
    "https://api.congress.gov/v3/house-vote/119/2?offset=250&limit=250&format=json",
  );
  expect(page.items.map((item) => item?.number)).toEqual([74, 72, 123, 1]);
  expect(page.items[0]).toEqual({
    congress: 119,
    session: 2,
    number: 74,
    sourceUrl: "https://clerk.house.gov/evs/2026/roll074.xml",
    listStamp: "2026-02-25T14:09:11-05:00",
  });
});

test("the last page has no next, and the first session's list is read too", () => {
  const last = houseVoteListPage.parse(
    fixture("house-vote-list.119.2.p2.json"),
  );
  expect(last).not.toHaveProperty("next");
  expect(last.items).toHaveLength(8);
  const first = houseVoteListPage.parse(
    fixture("house-vote-list.119.1.limit5.json"),
  );
  expect(first.items.map((item) => item?.session)).toEqual([1, 1, 1, 1, 1]);
});

test("the list of a session that has not begun is empty and has no next page", () => {
  const list = fixture("house-vote-list.120.1.unbegun.json");
  expect(houseVoteListPage.parse(list)).toEqual({ items: [], count: 0 });
});

test("a malformed entry of a list is null, and the others are kept", () => {
  const list = fixture("house-vote-list.119.2.p1.json");
  list.houseRollCallVotes[0].rollCallNumber = "74";
  delete list.houseRollCallVotes[1].updateDate;
  list.houseRollCallVotes[2] = null;
  const { items } = houseVoteListPage.parse(list);
  expect(items.map((item) => item?.number ?? null)).toEqual([
    null,
    null,
    null,
    1,
  ]);
});

test("a list page without its list or its pagination is rejected", () => {
  const { list } = recorded(74);
  const { pagination: _pagination, ...unpaged } = list;
  expect(houseVoteListPage.safeParse(unpaged).success).toBe(false);
  expect(houseVoteListPage.safeParse({ pagination: {} }).success).toBe(false);
});

test("a wrong type is rejected in the detail and the members", () => {
  const { detail, members } = recorded(74);
  detail.houseRollCallVote.legislationNumber = 1075;
  members.houseRollCallVoteMemberVotes.results[0].voteCast = null;
  expect(houseVoteDetail.safeParse(detail).success).toBe(false);
  expect(houseVoteMembers.safeParse(members).success).toBe(false);
});

test.each(["", "0", "12A", "-1", null])(
  "a vote whose legislation number is %j is stored without a bill",
  (number) => {
    const answers = recorded(74);
    expect(build(answers).bill).not.toBeNull();
    answers.detail.houseRollCallVote.legislationNumber = number;
    expect(build(answers).bill).toBeNull();
  },
);

test("a list of members that goes on on another page is rejected", () => {
  const { members } = recorded(74);
  expect(
    houseVoteMembers.safeParse({ ...members, pagination: { count: 8 } })
      .success,
  ).toBe(true);
  const next = "https://api.congress.gov/v3/house-vote/119/2/74/members";
  expect(
    houseVoteMembers.safeParse({ ...members, pagination: { next } }).success,
  ).toBe(false);
});

test.each([
  ["2026-02-24T14:18:00-05:00", true],
  ["2026-07-15T14:18:00-04:00", true],
  ["2026-02-24T14:18:00Z", false],
  ["2026-02-24T14:18:00+00:00", false],
  ["2026-02-24T14:18:00-06:00", false],
  ["2026-02-24T14:18:00+05:00", false],
  ["2026-02-24T14:18:00", false],
])("a start of %s is accepted: %s", (startDate, isAccepted) => {
  const { detail } = recorded(74);
  detail.houseRollCallVote.startDate = startDate;
  expect(houseVoteDetail.safeParse(detail).success).toBe(isAccepted);
});

test("a resolution agreed to becomes a stored vote", () => {
  expect(build(recorded(74))).toEqual({
    congress: 119,
    chamber: "house",
    session: 2,
    number: 74,
    votedOn: "2026-02-24",
    votedAt: new Date("2026-02-24T19:18:00Z"),
    question: "On Agreeing to the Resolution",
    voteType: "Recorded Vote",
    resultText: "Passed",
    requirement: null,
    bill: { congress: 119, type: "hres", number: 1075 },
    amendment: null,
    subject: null,
    tieBreaker: null,
    sourceUrl: "https://clerk.house.gov/evs/2026/roll074.xml",
    listStamp: "2026-02-25T14:09:11-05:00",
    positions: [
      ["A000055", "Robert Aderholt", "R", "AL", "yea", "Aye"],
      ["A000148", "Jake Auchincloss", "D", "MA", "not-voting", "Not Voting"],
      ["A000369", "Mark Amodei", "R", "NV", "yea", "Aye"],
      ["A000370", "Alma Adams", "D", "NC", "nay", "No"],
      ["A000371", "Pete Aguilar", "D", "CA", "nay", "No"],
      ["A000375", "Jodey Arrington", "R", "TX", "not-voting", "Not Voting"],
      ["B001316", "Eric Burlison", "R", "MO", "not-voting", "Not Voting"],
      ["B001324", "Wesley Bell", "D", "MO", "not-voting", "Not Voting"],
    ].map(([bioguideId, name, party, state, cast, castText]) => ({
      bioguideId,
      name,
      party,
      state,
      cast,
      castText,
    })),
  });
});

test("a failed two-thirds vote keeps its requirement", () => {
  expect(build(recorded(72))).toMatchObject({
    question: "On Motion to Suspend the Rules and Pass",
    resultText: "Failed",
    requirement: "2/3",
    bill: { congress: 119, type: "s", number: 2503 },
    amendment: null,
  });
});

test("a quorum call has no bill", () => {
  const vote = build(recorded(1));
  expect(vote).toMatchObject({
    question: "Call of the House",
    voteType: "Quorum",
    resultText: "Passed",
    requirement: null,
    bill: null,
    amendment: null,
  });
  expect(countCasts(vote.positions)).toEqual({
    yeas: 0,
    nays: 0,
    present: 4,
    notVoting: 4,
  });
});

test("a quorum call in other words keeps the type that tells what it is", () => {
  expect(build(recorded(1, 1))).toMatchObject({
    question: "Call By States",
    voteType: "Quorum",
  });
});

test("a vote on the previous question keeps the resolution it is about", () => {
  expect(build(recorded(3, 1))).toMatchObject({
    question: "On Ordering the Previous Question",
    bill: { congress: 119, type: "hres", number: 5 },
  });
});

test("in the Speaker's election a candidate's name is stored as given and counted in no total", () => {
  const answers = recorded(2, 1);
  const { results } = answers.members.houseRollCallVoteMemberVotes;
  results.push({ ...results[0], voteCast: "Present" });
  results.push({ ...results[0], voteCast: "Not Voting" });
  const vote = build(answers);
  expect(vote).toMatchObject({
    question: "Election of the Speaker",
    resultText: "Johnson (LA)",
    bill: null,
  });
  expect(vote.positions.map(({ cast, castText }) => [cast, castText])).toEqual([
    ["other", "Jeffries"],
    ["other", "Jeffries"],
    ["other", "Emmer"],
    ["other", "Johnson (LA)"],
    ["other", "Johnson (LA)"],
    ["present", "Present"],
    ["not-voting", "Not Voting"],
  ]);
  expect(countCasts(vote.positions)).toEqual({
    yeas: 0,
    nays: 0,
    present: 1,
    notVoting: 1,
  });
});

test("the totals of candidates are read and dropped, and a wrong type in one is rejected", () => {
  const { detail } = recorded(2, 1);
  expect(houseVoteDetail.parse(detail).partyTotals).toEqual([]);
  detail.houseRollCallVote.votePartyTotal[0].total = "2";
  expect(houseVoteDetail.safeParse(detail).success).toBe(false);
});

test("a vote on an amendment has the amendment, the bill that only its detail names, and the day as written", () => {
  const vote = build(recorded(123));
  expect(vote).toMatchObject({
    // 05:22 UTC, so the two only agree because the written day is used.
    votedOn: "2026-04-17",
    votedAt: new Date("2026-04-17T05:22:00Z"),
    question: "On Agreeing to the Amendment",
    bill: { congress: 119, type: "hres", number: 1175 },
    amendment: "H.Amdt. 175",
    subject: null,
    tieBreaker: null,
  });
  expect(countCasts(vote.positions)).toEqual({
    yeas: 5,
    nays: 4,
    present: 0,
    notVoting: 4,
  });
});

test("the day is the written one when it differs from the day in UTC", () => {
  const answers = recorded(74);
  answers.detail.houseRollCallVote.startDate = "2026-02-24T22:30:00-05:00";
  expect(build(answers)).toMatchObject({
    votedOn: "2026-02-24",
    votedAt: new Date("2026-02-25T03:30:00Z"),
  });
});

test("legislation of a type that is not a bill's gives no bill", () => {
  const answers = recorded(74);
  answers.detail.houseRollCallVote.legislationType = "HAMDT";
  expect(build(answers).bill).toBeNull();
});

test("an amendment of an unknown type keeps the API's word for it", () => {
  const answers = recorded(123);
  answers.detail.houseRollCallVote.amendmentType = "XAMDT";
  expect(build(answers).amendment).toBe("XAMDT 175");
});

test.each([
  undefined,
  null,
  "http://clerk.house.gov/evs/2026/roll074.xml",
  "https://clerk.house.gov.example.com/evs/2026/roll074.xml",
  "https://clerk.house.gov@example.com/",
  "javascript:alert(1)",
])(
  "a vote whose source address is %j is rejected, and its list is read",
  (address) => {
    const answers = recorded(74);
    answers.list.houseRollCallVotes[0].sourceDataURL = address;
    expect(() => build(answers)).toThrow(VoteError);
  },
);

test.each(["", "Jeffries"])("a cast of %j rejects its vote", (cast) => {
  const answers = recorded(74);
  answers.members.houseRollCallVoteMemberVotes.results[3].voteCast = cast;
  expect(() => build(answers)).toThrow(VoteError);
});

test("a vote without a single position is rejected, not stored as 0 to 0", () => {
  const answers = recorded(74);
  answers.members.houseRollCallVoteMemberVotes.results = [];
  expect(() => build(answers)).toThrow(VoteError);
});

test("a vote with fewer or more positions than the API's totals is rejected", () => {
  const short = recorded(74);
  short.members.houseRollCallVoteMemberVotes.results.pop();
  expect(() => build(short)).toThrow(VoteError);
  const long = recorded(74);
  const { results } = long.members.houseRollCallVoteMemberVotes;
  results.push(results[0]);
  expect(() => build(long)).toThrow(VoteError);
});

test("a vote without totals to check its positions against is rejected", () => {
  const answers = recorded(74);
  delete answers.detail.houseRollCallVote.votePartyTotal;
  expect(() => build(answers)).toThrow(VoteError);
});

test.each([1, 72, 74, 123])(
  "the API's party totals agree with the positions of roll call %i",
  (roll) => {
    const answers = recorded(roll);
    const { partyTotals } = houseVoteDetail.parse(answers.detail);
    expect(partyTotalsDiffer(partyTotals, build(answers).positions)).toBe(
      false,
    );
  },
);

test("party totals differ when a count is off or a party is missing on either side", () => {
  const answers = recorded(74);
  const { positions } = build(answers);
  const { partyTotals } = houseVoteDetail.parse(answers.detail);
  const differ = (totals: typeof partyTotals) =>
    partyTotalsDiffer(totals, positions);
  expect(
    differ(partyTotals.map((total) => ({ ...total, nays: total.nays + 1 }))),
  ).toBe(true);
  expect(differ(partyTotals.filter(({ party }) => party !== "D"))).toBe(true);
  expect(
    differ([
      ...partyTotals,
      { party: "L", yeas: 1, nays: 0, present: 0, notVoting: 0 },
    ]),
  ).toBe(true);
  // An API that gives no totals does not contradict the count.
  expect(differ([])).toBe(false);
});
