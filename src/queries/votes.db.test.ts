import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { addBill, addMember } from "../../test/db/rows";
import type { StoredVote } from "../congress/votes";
import { createDb } from "../db/client";
import { ingestRuns } from "../db/schema";
import { storeVote } from "../ingest/sources/votes";
import { billVotes, memberVotes, votePage, votesListPage } from "./votes";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

beforeEach(async () => {
  await db.execute(
    "truncate table votes, members, bills, ingest_runs restart identity cascade",
  );
});

afterAll(close);

const now = new Date("2026-12-15T12:00:00Z");
const hr1 = { congress: 119, type: "hr", number: 1 } as const;

type Position = StoredVote["positions"][number];

function position(
  name: string,
  party: string,
  cast: Position["cast"],
  fields: Partial<Position> = {},
): Position {
  const words = {
    yea: "Yea",
    nay: "Nay",
    present: "Present",
    "not-voting": "Not Voting",
    other: "Somebody",
  };
  return {
    bioguideId: null,
    name,
    party,
    state: "OH",
    cast,
    castText: words[cast],
    ...fields,
  };
}

/** Stores a House vote on passing H.R. 1, held on 1 June 2025, unless the fields say otherwise. */
async function addVote(number: number, fields: Partial<StoredVote> = {}) {
  await db.transaction((tx) =>
    storeVote(tx, {
      congress: 119,
      chamber: "house",
      session: 1,
      number,
      votedOn: "2025-06-01",
      votedAt: null,
      question: "On Passage",
      resultText: "Passed",
      voteType: null,
      requirement: null,
      tieBreaker: null,
      bill: hr1,
      amendment: null,
      subject: null,
      sourceUrl: "https://clerk.house.gov/evs/2025/roll001.xml",
      listStamp: "x",
      positions: [position("A One", "R", "yea")],
      ...fields,
    }),
  );
}

const cloture = {
  chamber: "senate",
  question: "On the Cloture Motion",
  resultText: "Cloture Motion Rejected",
  bill: null,
} as const;

const list = async (filters: Partial<Parameters<typeof votesListPage>[1]>) => {
  const page = await votesListPage(
    db,
    { congress: 119, page: 1, ...filters },
    now,
  );
  return page.votes.items.map(({ chamber, number }) => `${chamber} ${number}`);
};

describe("the list", () => {
  test("goes by the day, then the chamber, then the number, newest first", async () => {
    await addVote(1);
    await addVote(2);
    await addVote(10);
    await addVote(3, cloture);
    await addVote(4, { ...cloture, votedOn: "2025-06-02" });
    expect(await list({})).toEqual([
      "senate 4",
      "house 10",
      "house 2",
      "house 1",
      "senate 3",
    ]);
  });

  test("on a day in both sessions, the votes of the newer one come first", async () => {
    const day = { votedOn: "2026-01-03" };
    await addVote(362, { ...day, session: 1 });
    await addVote(1, { ...day, session: 2 });
    await addVote(2, { ...day, session: 2 });
    expect(await list({})).toEqual(["house 2", "house 1", "house 362"]);
    // A bill's own votes are oldest first.
    expect((await billVotes(db, hr1)).map(({ number }) => number)).toEqual([
      362, 1, 2,
    ]);
  });

  test("a row has the bill's title only if the bill is stored", async () => {
    await addBill(db, "hr", 1, { title: "One" });
    await addVote(1);
    await addVote(2, { bill: { congress: 119, type: "s", number: 9 } });
    await addVote(3, { bill: null });
    const { votes } = await votesListPage(db, { congress: 119, page: 1 }, now);
    expect(votes.items.map(({ bill }) => bill)).toEqual([
      null,
      { congress: 119, type: "s", number: 9, title: null },
      { ...hr1, title: "One" },
    ]);
  });

  test("every filter", async () => {
    await addMember(db, "A000001");
    await addVote(1, {
      positions: [position("A One", "R", "yea", { bioguideId: "A000001" })],
    });
    await addVote(2, {
      resultText: "Failed",
      bill: null,
      votedOn: "2025-07-01",
    });
    await addVote(3, cloture);
    expect(await list({ chamber: "senate" })).toEqual(["senate 3"]);
    expect(await list({ chamber: "house" })).toEqual(["house 2", "house 1"]);
    expect(await list({ kind: "cloture" })).toEqual(["senate 3"]);
    expect(await list({ outcome: "passed" })).toEqual(["house 1"]);
    expect(await list({ outcome: "failed", chamber: "house" })).toEqual([
      "house 2",
    ]);
    expect(await list({ bill: hr1 })).toEqual(["house 1"]);
    expect(await list({ member: "A000001" })).toEqual(["house 1"]);
    expect(
      await list({ window: { from: "2025-07-01", to: "2025-07-01" } }),
    ).toEqual(["house 2"]);
    expect(await list({ congress: 120 })).toEqual([]);
  });

  test("the counts by kind ignore the kind in force and follow the other filters", async () => {
    await addVote(1);
    await addVote(2, { resultText: "Failed" });
    await addVote(3, cloture);
    const counts = async (filters: object) =>
      (await votesListPage(db, { congress: 119, page: 1, ...filters }, now))
        .kindCounts;
    expect(await counts({ kind: "cloture" })).toEqual([
      { kind: "cloture", count: 1 },
      { kind: "passage", count: 2 },
    ]);
    expect(await counts({ chamber: "house" })).toEqual([
      { kind: "passage", count: 2 },
    ]);
    expect(await counts({ outcome: "failed" })).toEqual([
      { kind: "cloture", count: 1 },
      { kind: "passage", count: 1 },
    ]);
  });

  test("fifty to a page, each vote once, and a page past the end keeps the total", async () => {
    for (let number = 1; number <= 51; number += 1) await addVote(number);
    const first = await list({});
    const second = await list({ page: 2 });
    expect(first).toHaveLength(50);
    expect(second).toEqual(["house 1"]);
    const past = await votesListPage(db, { congress: 119, page: 9 }, now);
    expect(past.votes).toEqual({ items: [], total: 51, page: 9, pages: 2 });
  });

  test("a value no vote can have finds nothing and does not fail", async () => {
    await addVote(1);
    for (const filters of [
      { congress: 119.5 },
      { congress: 2_147_483_648 },
      { congress: Number.NaN },
      { chamber: "\0" },
      { kind: "" },
      { outcome: "x" },
      { bill: { ...hr1, type: "x" } },
      { bill: { ...hr1, number: 1.5 } },
      { member: "\0" },
      { window: { from: "2025-02-30", to: "2025-06-01" } },
    ]) {
      expect(await list(filters as never), JSON.stringify(filters)).toEqual([]);
    }
    expect(await list({ page: Number.NaN })).toEqual(["house 1"]);
    expect(await list({ page: -4 })).toEqual(["house 1"]);
  });

  test("says whether the Congress has votes at all, whatever the filters", async () => {
    const hasVotes = async (congress: number) =>
      (await votesListPage(db, { congress, kind: "election", page: 1 }, now))
        .hasVotes;
    expect(await hasVotes(119)).toBe(false);
    await addVote(1);
    expect(await hasVotes(119)).toBe(true);
    expect(await hasVotes(120)).toBe(false);
  });

  test("names the member it is limited to, from the member or from a vote", async () => {
    await addMember(db, "A000001", { directOrderName: "Ann One" });
    await addVote(1, {
      positions: [position("Bo Two", "R", "yea", { bioguideId: "B000002" })],
    });
    const nameOf = async (member: string) =>
      (await votesListPage(db, { congress: 119, member, page: 1 }, now))
        .memberName;
    expect(await nameOf("A000001")).toBe("Ann One");
    expect(await nameOf("B000002")).toBe("Bo Two");
    expect(await nameOf("C000003")).toBe("C000003");
  });

  describe("sources and freshness", () => {
    const run = (source: string, summary: Record<string, unknown> = {}) =>
      db.insert(ingestRuns).values({
        source,
        status: "succeeded",
        startedAt: now,
        finishedAt: now,
        summary,
      });
    const freshness = async (filters = {}) => {
      const page = await votesListPage(
        db,
        { congress: 119, page: 1, ...filters },
        now,
      );
      return {
        sources: page.sources,
        behind: page.behind.map(({ chamber }) => chamber),
      };
    };

    test("go by the chambers the filters allow, also when no vote matches", async () => {
      await run("bills");
      await run("votes", {
        stoppedBy: "deadline",
        senateStoppedBy: "fault",
      });
      await addVote(1);
      const both = {
        sources: ["Congress.gov", "Senate.gov"],
        behind: ["house", "senate"],
      };
      expect(await freshness()).toEqual(both);
      expect(await freshness({ kind: "passage" })).toEqual(both);
      // Only the Senate holds these.
      for (const kind of ["cloture", "nomination"]) {
        expect(await freshness({ kind }), kind).toEqual({
          sources: ["Senate.gov"],
          behind: ["senate"],
        });
      }
      expect(await freshness({ kind: "cloture", chamber: "house" })).toEqual({
        sources: ["Congress.gov"],
        behind: ["house"],
      });
      expect(await freshness({ chamber: "senate" })).toEqual({
        sources: ["Senate.gov"],
        behind: ["senate"],
      });
      expect(await freshness({ chamber: "house" })).toEqual({
        sources: ["Congress.gov"],
        behind: ["house"],
      });
    });

    test("go by the chambers in which the member has votes, whatever else limits the list", async () => {
      await run("votes", {
        stoppedBy: "deadline",
        senateStoppedBy: "fault",
      });
      const of = (bioguideId: string) => ({
        positions: [position("A One", "R", "yea", { bioguideId })],
        bill: null,
      });
      await addVote(1, of("H000001"));
      await addVote(2, { ...cloture, ...of("S000001") });
      await addVote(3, of("B000001"));
      await addVote(4, { ...cloture, ...of("B000001") });
      // A vote of another Congress says nothing about this list.
      await addVote(5, { ...cloture, ...of("H000001"), congress: 118 });
      const house = { sources: ["Congress.gov"], behind: ["house"] };
      const senate = { sources: ["Senate.gov"], behind: ["senate"] };
      const both = {
        sources: ["Congress.gov", "Senate.gov"],
        behind: ["house", "senate"],
      };
      expect(await freshness({ member: "H000001" })).toEqual(house);
      expect(await freshness({ member: "H000001", outcome: "failed" })).toEqual(
        house,
      );
      expect(await freshness({ member: "S000001" })).toEqual(senate);
      expect(await freshness({ member: "B000001" })).toEqual(both);
      expect(await freshness({ member: "B000001", kind: "cloture" })).toEqual(
        senate,
      );
      expect(await freshness({ member: "B000001", chamber: "house" })).toEqual(
        house,
      );
      // Nothing says which chamber is missing the votes of someone in none.
      expect(await freshness({ member: "N000001" })).toEqual(both);
    });

    test("name Congress.gov for a bill only when a row shows its title", async () => {
      await run("bills");
      await run("votes");
      await addBill(db, "hr", 1);
      // Its row has the Senate's title, and only the number of the bill.
      await addVote(3, {
        ...cloture,
        bill: hr1,
        subject: "Motion to Invoke Cloture",
      });
      const senate = { chamber: "senate" };
      expect((await freshness(senate)).sources).toEqual(["Senate.gov"]);
      await addVote(4, {
        chamber: "senate",
        question: "On Passage of the Bill",
        subject: "H.R. 1, As Amended",
      });
      expect((await freshness(senate)).sources).toEqual([
        "Congress.gov",
        "Senate.gov",
      ]);
    });
  });
});

describe("the page of one vote", () => {
  const key = {
    congress: 119,
    chamber: "house",
    session: 1,
    number: 1,
  } as const;

  test("counts add up with an unknown party, an empty column, and a tie", async () => {
    await addMember(db, "Z000001", { invertedOrderName: "Aa, Zed" });
    await addVote(1, {
      positions: [
        position("Ann Zz", "D", "nay"),
        position("Zed Aa", "R", "yea", { bioguideId: "Z000001", state: "TX" }),
        position("Cy Mm", "ID", "not-voting", { bioguideId: "N000001" }),
      ],
    });
    const found = await votePage(db, key);
    expect(found?.vote).toMatchObject({ yeas: 1, nays: 1, notVoting: 1 });
    expect(
      found?.groups.map(({ key, total, parties }) => [
        key,
        total,
        parties.map(({ party, count }) => `${party}${count}`).join(" "),
      ]),
    ).toEqual([
      ["yea", 1, "D0 R1 ID0"],
      ["nay", 1, "D1 R0 ID0"],
      ["present", 0, "D0 R0 ID0"],
      ["not-voting", 1, "D0 R0 ID1"],
    ]);
    // Only a stored member has a page to link to.
    expect(
      found?.members.map(({ name, memberId }) => [name, memberId]),
    ).toEqual([
      ["Zed Aa", "Z000001"],
      ["Ann Zz", null],
      ["Cy Mm", null],
    ]);
    expect(found?.parties).toEqual(["D", "R", "ID"]);
    expect(found?.states).toEqual(["OH", "TX"]);
  });

  test("senators keep the order of the Senate's record, stored or not", async () => {
    const stored = async (name: string, bioguideId: string, listed: string) => {
      await addMember(db, bioguideId, { invertedOrderName: listed });
      return position(name, "D", "yea", { bioguideId });
    };
    await addVote(1, {
      chamber: "senate",
      positions: [
        await stored("Maria Cantwell", "C000127", "Cantwell, Maria"),
        position("Catherine Cortez Masto", "D", "yea"),
        await stored("Tom Cotton", "C001095", "Cotton, Tom"),
        await stored("Tommy Tuberville", "T000278", "Tuberville, Tommy"),
        position("Chris Van Hollen", "D", "yea"),
        await stored("Mark Warner", "W000805", "Warner, Mark R."),
      ],
    });
    const found = await votePage(db, { ...key, chamber: "senate" });
    expect(found?.members.map(({ name }) => name)).toEqual([
      "Maria Cantwell",
      "Catherine Cortez Masto",
      "Tom Cotton",
      "Tommy Tuberville",
      "Chris Van Hollen",
      "Mark Warner",
    ]);
  });

  test("Representatives are by last name, because the House's record is not, and one who is not stored comes last", async () => {
    // The order of their IDs, as in the record.
    const listed = [
      ["Jodey Arrington", "A000375", "Arrington, Jodey C."],
      ["Mark Alford", "A000379", "Alford, Mark"],
      ["Diana DeGette", "D000197", "DeGette, Diana"],
      ["Monica De La Cruz", "D000594", "De La Cruz, Monica"],
    ] as const;
    const positions = [];
    for (const [name, bioguideId, invertedOrderName] of listed) {
      await addMember(db, bioguideId, { invertedOrderName });
      positions.push(position(name, "R", "yea", { bioguideId }));
    }
    positions.splice(1, 0, position("Unstored Aa", "R", "yea"));
    await addVote(1, { positions });
    const found = await votePage(db, key);
    expect(found?.members.map(({ name }) => name)).toEqual([
      "Mark Alford",
      "Jodey Arrington",
      "Monica De La Cruz",
      "Diana DeGette",
      "Unstored Aa",
    ]);
  });

  test("the filters work together, and one the vote does not have is dropped", async () => {
    await addVote(1, {
      positions: [
        position("A A", "D", "yea"),
        position("B B", "R", "yea", { state: "TX" }),
        position("C C", "R", "nay", { state: "TX" }),
      ],
    });
    const shown = async (filters: object) => {
      const found = await votePage(db, key, filters);
      return [found?.members.map(({ name }) => name), found?.filters];
    };
    expect(await shown({ party: "R", state: "TX", cast: "nay" })).toEqual([
      ["C C"],
      { party: "R", state: "TX", cast: "nay" },
    ]);
    expect(await shown({ party: "R" })).toEqual([
      ["B B", "C C"],
      { party: "R" },
    ]);
    expect(await shown({ party: "D", cast: "nay" })).toEqual([
      [],
      { party: "D", cast: "nay" },
    ]);
    expect(await shown({ party: "x\0", state: "", cast: "abstain" })).toEqual([
      ["A A", "B B", "C C"],
      {},
    ]);
  });

  test("an election is filtered by the name given", async () => {
    const named = (name: string, castText: string) =>
      position(name, "R", "other", { castText });
    await addVote(1, {
      question: "Election of the Speaker",
      resultText: "Johnson (LA)",
      bill: null,
      positions: [
        named("A A", "Emmer"),
        named("B B", "Johnson (LA)"),
        named("C C", "Johnson (LA)"),
      ],
    });
    const found = await votePage(db, key, { cast: "Johnson (LA)" });
    expect(found?.groups.map(({ label, total }) => [label, total])).toEqual([
      ["Johnson (LA)", 2],
      ["Emmer", 1],
    ]);
    expect(found?.members.map(({ name }) => name)).toEqual(["B B", "C C"]);
  });

  test("a vote that is not stored, or that no row can be, is null", async () => {
    await addVote(1);
    expect(await votePage(db, { ...key, chamber: "senate" })).toBeNull();
    expect(await votePage(db, { ...key, number: 2 })).toBeNull();
    for (const number of [0, 1.5, 2_147_483_648, Number.NaN]) {
      expect(await votePage(db, { ...key, number })).toBeNull();
    }
    expect(await votePage(db, { ...key, chamber: "\0" as "house" })).toBeNull();
  });
});

/** What A000001 cast. */
const castOf = (cast: Position["cast"], castText?: string) => [
  position("B Two", "D", "nay", { bioguideId: "B000002" }),
  position("A One", "R", cast, {
    bioguideId: "A000001",
    ...(castText ? { castText } : {}),
  }),
];

test("a list limited to a member says what the member cast in each vote", async () => {
  await addVote(1, { positions: castOf("yea", "Aye") });
  await addVote(2, { positions: castOf("not-voting") });
  await addVote(3);
  const casts = async (member?: string) =>
    (
      await votesListPage(db, { congress: 119, page: 1, member }, now)
    ).votes.items.map(({ memberCast }) => memberCast);
  expect(await casts("A000001")).toEqual([
    { cast: "not-voting", castText: "Not Voting" },
    { cast: "yea", castText: "Aye" },
  ]);
  expect(await casts()).toEqual([null, null, null]);
});

test("the votes that name a bill, of both chambers and every kind, oldest first", async () => {
  await addVote(12, { votedOn: "2025-06-02" });
  await addVote(9, { votedOn: "2025-06-02", question: "On the Amendment" });
  await addVote(3, { ...cloture, bill: hr1, votedOn: "2025-06-02" });
  await addVote(40);
  await addVote(41, { bill: { ...hr1, number: 2 } });
  await addVote(42, { bill: { ...hr1, type: "s" } });
  await addVote(43, { bill: null });
  const found = await billVotes(db, hr1);
  expect(found.map(({ chamber, number }) => `${chamber} ${number}`)).toEqual([
    "house 40",
    "house 9",
    "house 12",
    "senate 3",
  ]);
});

describe("a member's votes", () => {
  test("count every position in the Congress, in both chambers, and what was cast", async () => {
    await addVote(1, { positions: castOf("yea") });
    await addVote(2, { positions: castOf("nay") });
    await addVote(3, { positions: castOf("present") });
    // Naming someone in an election is a vote cast.
    await addVote(4, { positions: castOf("other", "Emmer") });
    await addVote(5, { positions: castOf("not-voting") });
    await addVote(6, { ...cloture, positions: castOf("not-voting") });
    await addVote(7, { congress: 118, positions: castOf("yea") });
    await addVote(8);
    const found = await memberVotes(db, "A000001", 119);
    expect(found).toMatchObject({
      congress: 119,
      total: 6,
      notVoting: 2,
      chambers: ["house", "senate"],
    });
    expect(
      found.items.map(({ chamber, number, memberCast }) => [
        chamber,
        number,
        memberCast?.cast,
      ]),
    ).toEqual([
      ["house", 5, "not-voting"],
      ["house", 4, "other"],
      ["house", 3, "present"],
      ["house", 2, "nay"],
      ["house", 1, "yea"],
      ["senate", 6, "not-voting"],
    ]);
  });

  test("the rows are the 20 newest, and the counts cover all", async () => {
    for (let number = 1; number <= 21; number += 1) {
      await addVote(number, { positions: castOf("yea") });
    }
    // The only vote in the Senate, and too old for the rows.
    await addVote(1, {
      ...cloture,
      votedOn: "2025-02-01",
      positions: castOf("yea"),
    });
    const found = await memberVotes(db, "A000001", 119);
    expect(found.items).toHaveLength(20);
    expect(found.items[0]?.number).toBe(21);
    expect(found).toMatchObject({ total: 22, chambers: ["house", "senate"] });
  });

  test("are none for a member in no vote", async () => {
    await addVote(1);
    expect(await memberVotes(db, "A000001", 119)).toEqual({
      congress: 119,
      total: 0,
      notVoting: 0,
      chambers: [],
      items: [],
      earlier: null,
    });
  });

  test("without any in the 120th Congress, the 119th is named if they have some there", async () => {
    await addVote(1, { positions: castOf("not-voting") });
    await addVote(2, { congress: 118, positions: castOf("yea") });
    const earlier = async (member: string, congress: number) =>
      (await memberVotes(db, member, congress)).earlier;
    expect(await earlier("A000001", 120)).toBe(119);
    expect(await earlier("C000003", 120)).toBeNull();
    // Not asked for beside votes, and the site does not cover the 118th.
    expect(await earlier("A000001", 119)).toBeNull();
    expect(await earlier("C000003", 119)).toBeNull();
  });
});
