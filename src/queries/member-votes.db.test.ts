import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { addMember } from "../../test/db/rows";
import { addSeveral, addVote, cast, type Position } from "../../test/db/votes";
import { createDb } from "../db/client";
import { parseSort, sortMembers } from "../lib/member-votes";
import { membersVotesPage } from "./member-votes";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

beforeEach(async () => {
  await db.execute(
    "truncate table votes, members, bills, ingest_runs restart identity cascade",
  );
});

afterAll(close);

describe("the members", () => {
  const members = async (filters: object = {}) =>
    (await membersVotesPage(db, { congress: 119, ...filters })).members;

  test("have one row each with what they cast, and the name from the member list", async () => {
    await addMember(db, "D000001", { invertedOrderName: "One, Dee" });
    await addSeveral(db);
    const all = await members();
    expect(all.map(({ bioguideId }) => bioguideId).toSorted()).toEqual([
      "D000001",
      "D000002",
      "D000003",
      "D000004",
      "R000001",
      "R000002",
      "R000003",
      "R000004",
    ]);
    // Listed in the quorum call and the election too, where neither yes nor no is cast.
    expect(all.find(({ bioguideId }) => bioguideId === "D000001")).toEqual({
      bioguideId: "D000001",
      isStored: true,
      name: "One, Dee",
      party: "D",
      state: "OH",
      votes: 6,
      yes: 4,
      no: 0,
      present: 1,
      notVoting: 0,
      withParty: null,
    });
    expect(
      all.find(({ bioguideId }) => bioguideId === "R000002"),
    ).toMatchObject({
      isStored: false,
      name: "Record R000002",
      votes: 5,
      yes: 2,
      no: 3,
    });
    const senate = await members({ chamber: "senate" });
    expect(senate.map(({ votes }) => votes)).toEqual(Array(8).fill(1));
  });

  test("have a share with their party from 10 yes and no votes on", async () => {
    const share = async (bioguideId: string) =>
      (await members()).find((member) => member.bioguideId === bioguideId)
        ?.withParty;
    // The fourth Democrat votes against the other three, but for the last vote, an even split.
    for (let number = 1; number <= 9; number += 1) {
      await addVote(db, number, [
        ...cast("D", 3, "yea"),
        ...cast("D", 1, "nay", 4),
        ...cast("I", 1, "yea"),
      ]);
    }
    expect(await share("D000001")).toBeNull();
    await addVote(db, 10, [
      ...cast("D", 1, "yea"),
      ...cast("D", 1, "nay", 4),
      ...cast("I", 1, "yea"),
    ]);
    expect(await share("D000001")).toEqual({ part: 9, whole: 10 });
    expect(await share("D000004")).toEqual({ part: 0, whole: 10 });
    // Not a party, so there is no majority of it to vote with.
    expect(await share("I000001")).toBeNull();
  });

  test("have a share of all their yes and no votes, also where the other party cast none", async () => {
    for (let number = 1; number <= 10; number += 1) {
      await addVote(db, number, cast("R", 1, "yea"));
    }
    expect(await members()).toMatchObject([
      { bioguideId: "R000001", withParty: { part: 10, whole: 10 } },
    ]);
  });

  test("who change party keep one row, with the newest party and the votes of both", async () => {
    const id = { bioguideId: "X000001" };
    const as = (party: string): Position[] => [
      ...cast(party, 1, "yea").map((position) => ({ ...position, ...id })),
      ...cast(party, 2, "yea", 2),
    ];
    // Stored first, but held last.
    await addVote(db, 20, as("R"), { votedOn: "2026-02-01", session: 2 });
    for (let number = 1; number <= 9; number += 1)
      await addVote(db, number, as("D"));
    const row = (await members()).find(
      ({ bioguideId }) => bioguideId === "X000001",
    );
    expect(row).toMatchObject({
      party: "R",
      votes: 10,
      yes: 10,
      withParty: { part: 10, whole: 10 },
    });
  });

  test("who became an Independent have no share, whatever party they were in before", async () => {
    const as = (party: string): Position[] =>
      cast(party, 1, "yea").map((position) => ({
        ...position,
        bioguideId: "X000001",
      }));
    for (let number = 1; number <= 10; number += 1)
      await addVote(db, number, as("R"));
    await addVote(db, 20, as("I"), { votedOn: "2026-02-01", session: 2 });
    expect(await members()).toMatchObject([
      { party: "I", votes: 11, yes: 11, withParty: null },
    ]);
  });

  /** Ten votes as a Democrat, then one as a Republican, all on one day. */
  async function changeWithinADay(
    voter: Partial<Position>,
    chamber: "house" | "senate",
  ) {
    const as = (party: string): Position[] =>
      cast(party, 1, "yea").map((position) => ({ ...position, ...voter }));
    const day = { chamber, votedOn: "2026-01-03" };
    // The numbers start again with the session, so the newest vote has the lowest. It is also
    // the first that is stored.
    await addVote(db, 1, as("R"), { ...day, session: 2 });
    for (let number = 11; number <= 20; number += 1)
      await addVote(db, number, as("D"), { ...day, session: 1 });
  }

  test("who change party within a day have that of the vote the list puts first", async () => {
    await changeWithinADay({ bioguideId: "X000001" }, "house");
    expect(await members()).toMatchObject([
      { party: "R", votes: 11, withParty: { part: 11, whole: 11 } },
    ]);
  });

  test("and so do those without an ID", async () => {
    await changeWithinADay({ bioguideId: null, name: "Pat Doe" }, "senate");
    expect(await members()).toMatchObject([
      {
        bioguideId: null,
        party: "R",
        votes: 11,
        withParty: { part: 11, whole: 11 },
      },
    ]);
  });

  test("who became an Independent within a day are one", async () => {
    const as = (party: string): Position[] =>
      cast(party, 1, "yea").map((position) => ({
        ...position,
        bioguideId: "X000001",
      }));
    await addVote(db, 12, as("I"));
    for (let number = 1; number <= 10; number += 1)
      await addVote(db, number, as("D"));
    expect(await members()).toMatchObject([{ party: "I", withParty: null }]);
  });

  test("who are not stored have the name and state of their newest vote, not of the last one stored", async () => {
    const as = (name: string, state: string): Position[] =>
      cast("R", 1, "yea").map((position) => ({ ...position, name, state }));
    await addVote(db, 2, as("New Name", "UT"), { votedOn: "2025-06-02" });
    await addVote(db, 1, as("Old Name", "OH"));
    expect(await members()).toMatchObject([
      { name: "New Name", state: "UT", votes: 2 },
    ]);
  });

  test("who served in both chambers have one row, and with a chamber only its votes", async () => {
    const as = (party: string): Position[] =>
      cast(party, 1, "yea").map((position) => ({
        ...position,
        bioguideId: "X000001",
      }));
    await addVote(db, 1, as("D"));
    await addVote(db, 1, as("R"), { chamber: "senate", votedOn: "2025-06-02" });
    expect(await members()).toMatchObject([{ party: "R", votes: 2 }]);
    expect(await members({ chamber: "house" })).toMatchObject([
      { party: "D", votes: 1 },
    ]);
  });

  test("have no share of the votes they cast as an Independent before they joined a party", async () => {
    const as = (party: string): Position[] =>
      cast(party, 1, "yea").map((position) => ({
        ...position,
        bioguideId: "X000001",
      }));
    await addVote(db, 1, as("I"));
    for (let number = 2; number <= 11; number += 1)
      await addVote(db, number, as("R"));
    expect(await members()).toMatchObject([
      { party: "R", yes: 11, withParty: { part: 10, whole: 10 } },
    ]);
  });

  test("who name nobody in an election have it among those present or not voting", async () => {
    await addVote(
      db,
      1,
      [
        ...cast("D", 1, "other"),
        ...cast("D", 1, "present", 2),
        ...cast("D", 1, "not-voting", 3),
      ],
      { question: "Election of the Speaker", resultText: "Somebody" },
    );
    const all = sortMembers(await members(), parseSort(null));
    expect(
      all.map(({ votes, present, notVoting }) => [votes, present, notVoting]),
    ).toEqual([
      [1, 0, 0],
      [1, 1, 0],
      [1, 0, 1],
    ]);
  });

  test("without an ID are told apart by the name and the state", async () => {
    const unlinked = (name: string, state: string): Position => ({
      bioguideId: null,
      name,
      party: "R",
      state,
      cast: "yea",
      castText: "Yea",
    });
    const senate = { chamber: "senate" } as const;
    await addVote(
      db,
      1,
      [unlinked("Pat Doe", "OH"), unlinked("Pat Doe", "UT")],
      senate,
    );
    await addVote(db, 2, [unlinked("Pat Doe", "OH")], senate);
    expect(
      sortMembers(await members(), parseSort(null)).map(
        ({ bioguideId, name, state, votes }) => [
          bioguideId,
          name,
          state,
          votes,
        ],
      ),
    ).toEqual([
      [null, "Pat Doe", "OH", 2],
      [null, "Pat Doe", "UT", 1],
    ]);
  });
});
