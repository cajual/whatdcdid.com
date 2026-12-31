import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { addSeveral, addVote, cast, type Position } from "../../test/db/votes";
import type { StoredVote } from "../congress/votes";
import { createDb } from "../db/client";
import { chambers, voteKinds } from "../db/schema";
import { monthWindow, sumOf, tallied } from "../lib/party-votes";
import { partyVotesPage } from "./party-votes";
import { votesListPage } from "./votes";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

beforeEach(async () => {
  await db.execute(
    "truncate table votes, members, bills, ingest_runs restart identity cascade",
  );
});

afterAll(close);

const now = new Date("2026-12-15T12:00:00Z");

const partyLine = async (positions: Position[]) => {
  await addVote(db, 1, positions);
  const { tallies } = await partyVotesPage(db, { congress: 119 });
  const { votes, counted, partyLine } = sumOf(tallies);
  return [votes, counted, partyLine];
};

describe("a party-line vote", () => {
  test("has more than half of each party on opposite sides", async () => {
    expect(
      await partyLine([
        ...cast("D", 2, "yea"),
        ...cast("D", 1, "nay", 3),
        ...cast("R", 3, "nay"),
      ]),
    ).toEqual([1, 1, 1]);
  });

  test("goes either way round, and does not look at who did not vote", async () => {
    expect(
      await partyLine([
        ...cast("D", 1, "nay"),
        ...cast("D", 4, "not-voting", 2),
        ...cast("R", 1, "yea"),
        ...cast("R", 3, "present", 2),
      ]),
    ).toEqual([1, 1, 1]);
  });

  test("is none when a party is split evenly", async () => {
    expect(
      await partyLine([
        ...cast("D", 1, "yea"),
        ...cast("D", 1, "nay", 2),
        ...cast("R", 2, "nay"),
      ]),
    ).toEqual([1, 1, 0]);
  });

  test("is none when both agree, whatever Independents do", async () => {
    expect(
      await partyLine([
        ...cast("D", 1, "yea"),
        ...cast("R", 2, "yea"),
        ...cast("I", 1, "nay"),
      ]),
    ).toEqual([1, 1, 0]);
  });

  test("needs a yes or no from both parties, or the vote is left out", async () => {
    expect(
      await partyLine([...cast("D", 1, "present"), ...cast("R", 2, "yea")]),
    ).toEqual([1, 0, 0]);
    expect(await partyLine(cast("D", 2, "yea"))).toEqual([1, 0, 0]);
  });
});

test("the counted votes and those left out add up to the list's total, for all filters", async () => {
  await addSeveral(db);
  const { tallies } = await partyVotesPage(db, { congress: 119 });
  expect(sumOf(tallies)).toEqual({ votes: 7, counted: 4, partyLine: 3 });
  for (const chamber of [undefined, ...chambers]) {
    for (const kind of [undefined, ...voteKinds]) {
      const { votes, counted } = sumOf(tallied(tallies, { chamber, kind }));
      const list = await votesListPage(
        db,
        { congress: 119, chamber, kind, page: 1 },
        now,
      );
      expect(votes, `${chamber} ${kind}`).toBe(list.votes.total);
      if (kind === "quorum" || kind === "election") expect(counted).toBe(0);
    }
  }
  // The list that a box of the grid leads to has the votes that count and those left out.
  for (const { month, chamber, kind, votes } of tallies) {
    const list = await votesListPage(
      db,
      { congress: 119, chamber, kind, window: monthWindow(month), page: 1 },
      now,
    );
    expect(list.votes.total, `${month} ${kind}`).toBe(votes);
  }
});

test("a party's split counts its yes and no votes, and none of an even split as with the majority", async () => {
  await addSeveral(db);
  await addVote(db, 7, [
    ...cast("D", 1, "yea"),
    ...cast("D", 1, "nay", 2),
    ...cast("D", 1, "present", 3),
    ...cast("R", 1, "yea"),
    ...cast("I", 1, "yea"),
  ]);
  const { splits } = await partyVotesPage(db, { congress: 119 });
  expect(splits.filter(({ kind }) => kind === "passage")).toEqual([
    { chamber: "house", kind: "passage", party: "D", cast: 10, withParty: 6 },
    // Not the two votes of the one in which no Democrat voted.
    { chamber: "house", kind: "passage", party: "R", cast: 9, withParty: 9 },
  ]);
  expect(
    splits.filter(({ kind }) => kind === "quorum" || kind === "election"),
  ).toEqual([]);
});

const bothParties = [...cast("D", 1, "yea"), ...cast("R", 1, "nay")];

test.each<[string, number, Position[], Partial<StoredVote>]>([
  ["one of both parties", 1, bothParties, {}],
  ["one of Democrats only", 0, cast("D", 2, "yea"), {}],
  ["one of Republicans only", 0, cast("R", 2, "yea"), {}],
  [
    "one in which a party was only present",
    0,
    [...cast("D", 2, "yea"), ...cast("R", 1, "present")],
    {},
  ],
  ["an attendance call", 0, bothParties, { voteType: "Quorum" }],
  ["an election", 0, bothParties, { question: "Election of the Speaker" }],
])(
  "a vote feeds the bars exactly if it counts: %s",
  async (_, expected, positions, fields) => {
    await addVote(db, 1, positions, fields);
    const { tallies, splits } = await partyVotesPage(db, { congress: 119 });
    expect(sumOf(tallies)).toMatchObject({ votes: 1, counted: expected });
    expect(splits.map(({ party }) => party)).toEqual(
      expected === 1 ? ["D", "R"] : [],
    );
  },
);

test("the foot names only the chambers the filters allow", async () => {
  const sources = async (filters: object) =>
    (await partyVotesPage(db, { congress: 119, ...filters })).sources;
  expect(await sources({})).toEqual(["Congress.gov", "Senate.gov"]);
  expect(await sources({ chamber: "house" })).toEqual(["Congress.gov"]);
  expect(await sources({ kind: "nomination" })).toEqual(["Senate.gov"]);
});

test("a Congress that no row can have gives nothing", async () => {
  await addSeveral(db);
  expect((await partyVotesPage(db, { congress: 1.5 })).tallies).toEqual([]);
});
