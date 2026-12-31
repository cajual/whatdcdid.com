import { readFileSync } from "node:fs";
import { asc, desc, eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, expect, test } from "vitest";
import { createCongressClient } from "../../congress/client";
import { VOTE_RULES_VERSION } from "../../congress/vote-rules";
import type { StoredVote } from "../../congress/votes";
import { createDb } from "../../db/client";
import {
  ingestRuns,
  voteMemberPositions,
  votePartyTotals,
  votes as votesTable,
} from "../../db/schema";
import { sources } from "../registry";
import { type RunDeps, runSource } from "../run";
import { storeVote, votes } from "./votes";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

const during119 = new Date("2026-12-30T12:00:00Z");
const during120 = new Date("2027-01-04T12:00:00Z");
const deadline = new Date("2027-01-04T12:20:00Z");
const afterDeadline = new Date("2027-01-04T12:20:01Z");

const session1 = "/v3/house-vote/119/1";
const session2 = "/v3/house-vote/119/2";
const pathOf = (roll: number, session = 2) =>
  `/v3/house-vote/119/${session}/${roll}`;
const membersOf = (roll: number) => `${pathOf(roll)}/members`;

type Api = Record<string, unknown>;
type Cast = {
  bioguideID: string;
  firstName: string;
  lastName: string;
  voteCast: string;
  voteParty: string;
  voteState: string;
};

function fixture<T = unknown>(name: string): T {
  const file = new URL(`../../../test/fixtures/votes/${name}`, import.meta.url);
  return JSON.parse(readFileSync(file, "utf8"));
}

function cast(bioguideID: string, voteCast: string, voteParty = "R"): Cast {
  return {
    bioguideID,
    firstName: "First",
    lastName: bioguideID,
    voteCast,
    voteParty,
    voteState: "TX",
  };
}

const defaultCasts = [cast("A000001", "Yea"), cast("A000002", "Nay", "D")];

/** The fields that the list, the detail, and the members of a vote share. */
function shared(roll: number, session: number, updateDate: string) {
  return {
    congress: 119,
    sessionNumber: session,
    rollCallNumber: roll,
    result: "Passed",
    voteType: "Yea-and-Nay",
    startDate: "2026-02-24T14:18:00-05:00",
    updateDate,
    sourceDataURL: `https://clerk.house.gov/evs/2026/roll${roll}.xml`,
  };
}

function page(items: unknown[], next?: string) {
  return {
    houseRollCallVotes: items,
    pagination:
      next === undefined ? {} : { next: `https://api.congress.gov${next}` },
  };
}

/** The API's totals for each party. A cast it does not know counts as a yea. */
function totalsOf(casts: Cast[]) {
  return [...Map.groupBy(casts, ({ voteParty }) => voteParty)].map(
    ([voteParty, ofParty]) => {
      const count = (...words: string[]) =>
        ofParty.filter(({ voteCast }) => words.includes(voteCast)).length;
      const nayTotal = count("Nay", "No");
      const presentTotal = count("Present");
      const notVotingTotal = count("Not Voting");
      return {
        voteParty,
        yeaTotal: ofParty.length - nayTotal - presentTotal - notVotingTotal,
        nayTotal,
        presentTotal,
        notVotingTotal,
      };
    },
  );
}

/** Adds the two answers for a vote and returns its entry in the list. */
function addVote(
  api: Api,
  roll: number,
  {
    casts = defaultCasts,
    updateDate = "2026-02-25T14:09:11-05:00",
    session = 2,
  }: { casts?: Cast[]; updateDate?: string; session?: number } = {},
) {
  const item = shared(roll, session, updateDate);
  const path = pathOf(roll, session);
  api[path] = {
    houseRollCallVote: {
      ...item,
      voteQuestion: "On Passage",
      votePartyTotal: totalsOf(casts),
    },
  };
  api[`${path}/members`] = {
    houseRollCallVoteMemberVotes: { ...item, results: casts },
  };
  return item;
}

const status = (code: number) => new Response("", { status: code });
const invalid = { houseRollCallVote: {} };

/** Votes `rolls` of the second session, listed newest first. The first has none. */
function manyVotes(rolls: number[], answers: Record<number, unknown> = {}) {
  const api: Api = { [session1]: page([]) };
  const items = rolls.map((roll) => addVote(api, roll));
  api[session2] = page(items.reverse());
  for (const roll of rolls) {
    if (roll in answers) api[pathOf(roll)] = answers[roll];
  }
  return api;
}

/** Whole numbers from `from` to `to`. */
function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, index) => from + index);
}

/**
 * Deps whose client answers from `api` and records the path of each request. A key with an
 * `offset` answers that page of a list. A Response is sent as it is.
 */
function setUp(
  api: Api,
  { now = during119, budget }: { now?: Date; budget?: number } = {},
) {
  const requests: string[] = [];
  const fakeFetch: typeof fetch = async (input) => {
    const url = new URL(String(input));
    const offset = url.searchParams.get("offset");
    const key = url.pathname + (offset === null ? "" : `?offset=${offset}`);
    requests.push(key);
    const body = api[key];
    if (body === undefined) throw new Error(`unexpected request: ${key}`);
    return body instanceof Response ? body.clone() : Response.json(body);
  };
  const deps: RunDeps = {
    db,
    clock: () => now,
    fetch: fakeFetch,
    createCongressClient: (sourceBudget) =>
      createCongressClient({
        fetch: fakeFetch,
        apiKey: "test-key",
        budget: budget ?? sourceBudget,
      }),
    secrets: ["test-key"],
    deadline,
    // The order of the requests is part of what is tested.
    detailConcurrency: 1,
  };
  return { deps, requests };
}

async function storedVotes() {
  return db
    .select()
    .from(votesTable)
    .orderBy(
      asc(votesTable.congress),
      asc(votesTable.session),
      asc(votesTable.number),
    );
}

async function storedRolls() {
  return (await storedVotes()).map(({ number }) => number);
}

async function storedVote(roll: number) {
  const vote = (await storedVotes()).find(({ number }) => number === roll);
  if (!vote) throw new Error(`roll call ${roll} is not stored`);
  return {
    vote,
    parties: await db
      .select()
      .from(votePartyTotals)
      .where(eq(votePartyTotals.voteId, vote.id))
      .orderBy(asc(votePartyTotals.party)),
    positions: await db
      .select()
      .from(voteMemberPositions)
      .where(eq(voteMemberPositions.voteId, vote.id))
      .orderBy(asc(voteMemberPositions.position)),
  };
}

async function latestSummary() {
  const [run] = await db
    .select({ summary: ingestRuns.summary })
    .from(ingestRuns)
    .orderBy(desc(ingestRuns.id))
    .limit(1);
  return run?.summary;
}

const succeeded = expect.objectContaining({
  source: "votes",
  status: "succeeded",
});

const nothingWrong = {
  reclassified: 0,
  failed: 0,
  failedIds: [],
  pending: 0,
  retryLast: [],
  listRejected: 0,
  unmatched: 0,
  totalsDiffer: 0,
  totalsDifferIds: [],
  stoppedBy: null,
};

beforeEach(async () => {
  await db.execute("truncate table ingest_runs, members, votes cascade");
});

afterAll(close);

test("votes run last", () => {
  expect(sources.map(({ id }) => id)).toEqual([
    "heartbeat",
    "members",
    "bills",
    "votes",
  ]);
  expect(votes.requestBudget).toBe(2000);
});

test("a first run stores the recorded votes of both list pages, oldest first", async () => {
  const api: Api = {
    [session1]: status(404),
    [session2]: fixture("house-vote-list.119.2.p1.json"),
    [`${session2}?offset=250`]: page([]),
  };
  for (const roll of [1, 72, 74, 123]) {
    api[pathOf(roll)] = fixture(`house-vote.119.2.${roll}.json`);
    api[membersOf(roll)] = fixture(`house-vote.119.2.${roll}.members.json`);
  }
  const { deps, requests } = setUp(api);
  expect(await runSource(deps, votes)).toEqual(succeeded);

  expect(requests).toEqual([
    session1,
    session2,
    `${session2}?offset=250`,
    ...[1, 72, 74, 123].flatMap((roll) => [pathOf(roll), membersOf(roll)]),
  ]);
  expect(await latestSummary()).toEqual({
    listed: 4,
    fetched: 4,
    unchanged: 0,
    ...nothingWrong,
    requests: 11,
  });

  const { vote, parties, positions } = await storedVote(123);
  expect(vote).toEqual({
    id: expect.any(Number),
    congress: 119,
    chamber: "house",
    session: 2,
    number: 123,
    votedOn: "2026-04-17",
    votedAt: new Date("2026-04-17T05:22:00Z"),
    question: "On Agreeing to the Amendment",
    kind: "amendment",
    rulesVersion: VOTE_RULES_VERSION,
    resultText: "Failed",
    outcome: "failed",
    requirement: null,
    billCongress: 119,
    billType: "hres",
    billNumber: 1175,
    amendment: "H.Amdt. 175",
    subject: null,
    yeas: 5,
    nays: 4,
    present: 0,
    notVoting: 4,
    sourceUrl: "https://clerk.house.gov/evs/2026/roll123.xml",
    listStamp: "2026-04-18T01:09:14-04:00",
  });
  const voteId = vote.id;
  expect(parties).toEqual([
    { voteId, party: "D", yeas: 2, nays: 2, present: 0, notVoting: 2 },
    { voteId, party: "I", yeas: 1, nays: 0, present: 0, notVoting: 0 },
    { voteId, party: "R", yeas: 2, nays: 2, present: 0, notVoting: 2 },
  ]);
  expect(positions).toHaveLength(13);
  expect(positions[0]).toEqual({
    voteId,
    position: 0,
    bioguideId: "A000055",
    name: "Robert Aderholt",
    party: "R",
    state: "AL",
    cast: "yea",
    castText: "Yea",
  });

  // The API says that a quorum call "Passed", but a call of the roll decides nothing.
  expect((await storedVote(1)).vote).toMatchObject({
    kind: "quorum",
    resultText: "Passed",
    outcome: null,
    billCongress: null,
    billType: null,
    billNumber: null,
    present: 4,
    notVoting: 4,
  });
  expect((await storedVote(72)).vote).toMatchObject({
    kind: "passage",
    outcome: "failed",
    requirement: "2/3",
  });
  expect((await storedVote(74)).vote).toMatchObject({
    kind: "passage",
    outcome: "passed",
  });
});

/** The three recorded votes of the first session, with its list made from their details. */
function firstSession(): Api {
  const api: Api = { [session2]: page([]) };
  const items = [1, 2, 3].map((roll) => {
    const detail = fixture<{ houseRollCallVote: object }>(
      `house-vote.119.1.${roll}.json`,
    );
    api[pathOf(roll, 1)] = detail;
    api[`${pathOf(roll, 1)}/members`] = fixture(
      `house-vote.119.1.${roll}.members.json`,
    );
    return detail.houseRollCallVote;
  });
  api[session1] = page(items);
  return api;
}

test("the Speaker's election is stored with the names cast and without an outcome or yeas", async () => {
  expect(await runSource(setUp(firstSession()).deps, votes)).toEqual(succeeded);
  expect(await latestSummary()).toMatchObject({
    fetched: 3,
    failed: 0,
    totalsDiffer: 0,
  });
  const none = { yeas: 0, nays: 0, present: 0, notVoting: 0 };
  const { vote, parties, positions } = await storedVote(2);
  expect(vote).toMatchObject({
    kind: "election",
    outcome: null,
    resultText: "Johnson (LA)",
    ...none,
  });
  expect(parties).toMatchObject([
    { party: "D", ...none },
    { party: "R", ...none },
  ]);
  expect(positions).toHaveLength(5);
  expect(positions[2]).toMatchObject({ cast: "other", castText: "Emmer" });
  expect((await storedVote(1)).vote).toMatchObject({
    question: "Call By States",
    kind: "quorum",
    outcome: null,
  });
  expect((await storedVote(3)).vote).toMatchObject({ kind: "procedural" });
});

test("party totals given for an election are not compared", async () => {
  const api = firstSession();
  const { houseRollCallVote } = fixture<{ houseRollCallVote: object }>(
    "house-vote.119.1.2.json",
  );
  const votePartyTotal = [
    {
      voteParty: "R",
      yeaTotal: 218,
      nayTotal: 0,
      presentTotal: 0,
      notVotingTotal: 0,
    },
  ];
  api[pathOf(2, 1)] = {
    houseRollCallVote: { ...houseRollCallVote, votePartyTotal },
  };
  await runSource(setUp(api).deps, votes);
  expect(await latestSummary()).toMatchObject({ fetched: 3, totalsDiffer: 0 });
});

test("the totals are the counts of the positions, and the parties add up to them", async () => {
  const api = manyVotes([1]);
  addVote(api, 1, {
    casts: [
      cast("A000001", "Aye"),
      cast("X000001", "Aye", "D"),
      cast("X000002", "Yea", "I"),
      cast("X000003", "No"),
      cast("X000004", "Nay", "D"),
      cast("X000005", "Present", "D"),
      cast("X000006", "Not Voting"),
    ],
  });
  await runSource(setUp(api).deps, votes);
  const { vote, parties, positions } = await storedVote(1);
  const counts = {
    yeas: positions.filter((row) => row.cast === "yea").length,
    nays: positions.filter((row) => row.cast === "nay").length,
    present: positions.filter((row) => row.cast === "present").length,
    notVoting: positions.filter((row) => row.cast === "not-voting").length,
  };
  expect(counts).toEqual({ yeas: 3, nays: 2, present: 1, notVoting: 1 });
  expect(vote).toMatchObject(counts);
  const sum = (key: keyof typeof counts) =>
    parties.reduce((total, party) => total + party[key], 0);
  expect({
    yeas: sum("yeas"),
    nays: sum("nays"),
    present: sum("present"),
    notVoting: sum("notVoting"),
  }).toEqual(counts);
});

test("party totals of the API that disagree on the same members are named, and the counted ones are stored", async () => {
  const api = manyVotes([1, 2]);
  api[pathOf(1)] = {
    houseRollCallVote: {
      ...shared(1, 2, "2026-02-25T14:09:11-05:00"),
      voteQuestion: "On Passage",
      votePartyTotal: [
        {
          voteParty: "R",
          yeaTotal: 2,
          nayTotal: 0,
          presentTotal: 0,
          notVotingTotal: 0,
        },
      ],
    },
  };
  await runSource(setUp(api).deps, votes);
  expect(await latestSummary()).toMatchObject({
    fetched: 2,
    totalsDiffer: 1,
    totalsDifferIds: ["119-2-1"],
  });
  expect((await storedVote(1)).vote).toMatchObject({ yeas: 1, nays: 1 });
});

test("a vote whose list of members is short is not stored, and is asked for again", async () => {
  const api = manyVotes([1, 2]);
  const { houseRollCallVoteMemberVotes } = api[membersOf(1)] as {
    houseRollCallVoteMemberVotes: { results: Cast[] };
  };
  const [first] = houseRollCallVoteMemberVotes.results;
  api[membersOf(1)] = {
    houseRollCallVoteMemberVotes: {
      ...houseRollCallVoteMemberVotes,
      results: [first],
    },
  };
  await runSource(setUp(api).deps, votes);
  expect(await storedRolls()).toEqual([2]);
  expect(await latestSummary()).toMatchObject({
    failedIds: ["119-2-1: invalid"],
    pending: 1,
    totalsDiffer: 0,
  });
  await runSource(setUp(manyVotes([1, 2])).deps, votes);
  expect(await storedRolls()).toEqual([1, 2]);
});

test("a malformed entry of the list is counted, and the other votes are stored", async () => {
  const api = manyVotes([1, 2]);
  api[session2] = page([
    addVote(api, 1),
    { ...addVote(api, 3), rollCallNumber: "3" },
    addVote(api, 2),
  ]);
  expect(await runSource(setUp(api).deps, votes)).toEqual(succeeded);
  expect(await storedRolls()).toEqual([1, 2]);
  expect(await latestSummary()).toMatchObject({ listed: 2, listRejected: 1 });
});

test("ten malformed entries and not one good one fail the run", async () => {
  const api = manyVotes([]);
  api[session2] = page(range(1, 10).map(() => ({})));
  expect(await runSource(setUp(api).deps, votes)).toMatchObject({
    status: "failed",
    error: expect.stringContaining("none of the 10 listed votes"),
  });
});

test("a member who is not in the members table is stored with the Bioguide ID given", async () => {
  const api = manyVotes([1]);
  addVote(api, 1, {
    casts: [cast("Z000001", "Yea"), cast("A000002", "Nay", "D")],
  });
  expect(await db.execute("select 1 from members")).toHaveLength(0);
  expect(await runSource(setUp(api).deps, votes)).toEqual(succeeded);
  expect(await latestSummary()).toMatchObject({
    fetched: 1,
    failed: 0,
    unmatched: 0,
  });
  const { vote, positions } = await storedVote(1);
  expect(vote).toMatchObject({ yeas: 1, nays: 1 });
  expect(positions).toMatchObject([
    { bioguideId: "Z000001", name: "First Z000001", cast: "yea" },
    { bioguideId: "A000002", cast: "nay" },
  ]);
});

test("a second run with nothing changed sends only the list requests", async () => {
  const api = manyVotes([1, 2]);
  await runSource(setUp(api).deps, votes);
  const before = await storedVotes();
  const { deps, requests } = setUp(api);
  expect(await runSource(deps, votes)).toEqual(succeeded);
  expect(requests).toEqual([session1, session2]);
  expect(await latestSummary()).toEqual({
    listed: 2,
    fetched: 0,
    unchanged: 2,
    ...nothingWrong,
    requests: 2,
  });
  expect(await storedVotes()).toEqual(before);
});

test("a vote whose stamp changed is replaced whole, and the others are left alone", async () => {
  const api = manyVotes([1, 2]);
  addVote(api, 1, {
    casts: [
      cast("A000001", "Yea"),
      cast("A000002", "Nay", "D"),
      cast("X000001", "Present", "I"),
    ],
  });
  await runSource(setUp(api).deps, votes);
  const other = await storedVote(2);

  const changed = addVote(api, 1, {
    casts: [cast("A000002", "Yea", "D")],
    updateDate: "2026-03-01T09:00:00-05:00",
  });
  api[session2] = page([addVote(api, 2), changed]);
  const { deps, requests } = setUp(api);
  expect(await runSource(deps, votes)).toEqual(succeeded);
  expect(requests).toEqual([session1, session2, pathOf(1), membersOf(1)]);
  expect(await latestSummary()).toMatchObject({ fetched: 1, unchanged: 1 });

  const { vote, parties, positions } = await storedVote(1);
  expect(vote).toMatchObject({
    yeas: 1,
    nays: 0,
    present: 0,
    listStamp: "2026-03-01T09:00:00-05:00",
  });
  expect(parties).toMatchObject([{ party: "D", yeas: 1 }]);
  expect(positions).toMatchObject([{ bioguideId: "A000002", cast: "yea" }]);
  expect(await storedVote(2)).toEqual(other);
  // Nothing is left behind under an old row either.
  expect(await db.$count(votesTable)).toBe(2);
  expect(await db.$count(voteMemberPositions)).toBe(3);
  expect(await db.$count(votePartyTotals)).toBe(3);
});

test("the stored stamp is the list's, so a detail newer than the list is asked for again", async () => {
  const api = manyVotes([1]);
  addVote(api, 1, { updateDate: "2026-03-01T09:00:00-05:00" });
  await runSource(setUp(api).deps, votes);
  expect((await storedVote(1)).vote.listStamp).toBe(
    "2026-02-25T14:09:11-05:00",
  );
});

test("a run that uses up its budget keeps whole votes, and the next run continues", async () => {
  const api = manyVotes([1, 2, 3]);
  // The two lists, one vote, and one request that no vote can use.
  const first = setUp(api, { budget: 5 });
  expect(await runSource(first.deps, votes)).toEqual(succeeded);
  expect(first.requests).toHaveLength(4);
  expect(await latestSummary()).toMatchObject({
    fetched: 1,
    failed: 0,
    pending: 2,
    stoppedBy: "budget",
  });
  expect(await storedRolls()).toEqual([1]);
  expect((await storedVote(1)).positions).toHaveLength(2);

  const second = setUp(api);
  await runSource(second.deps, votes);
  expect(second.requests.slice(2)).toEqual(
    [2, 3].flatMap((roll) => [pathOf(roll), membersOf(roll)]),
  );
  expect(await storedRolls()).toEqual([1, 2, 3]);
  expect(await latestSummary()).toMatchObject({ pending: 0, stoppedBy: null });
});

test("a run that reaches the deadline keeps what it fetched and leaves the rest", async () => {
  const { deps, requests } = setUp(manyVotes([1, 2, 3]));
  const clock = () =>
    requests.includes(membersOf(2)) ? afterDeadline : during119;
  expect(await runSource({ ...deps, clock }, votes)).toEqual(succeeded);
  expect(await latestSummary()).toMatchObject({
    fetched: 2,
    pending: 1,
    stoppedBy: "deadline",
  });
  expect(await storedRolls()).toEqual([1, 2]);
});

test("a vote that fails is skipped, named, and asked for again by the next run", async () => {
  const api = manyVotes([1, 2, 3, 4, 5, 6, 7], {
    1: status(500),
    2: invalid,
    // The answer is for another vote.
    3: { houseRollCallVote: { ...shared(9, 2, ""), voteQuestion: "" } },
  });
  api[membersOf(4)] = status(404);
  addVote(api, 5, { casts: [cast("A000001", "Yea"), cast("A000002", "")] });
  api[membersOf(6)] = api[membersOf(7)];
  expect(await runSource(setUp(api).deps, votes)).toEqual(succeeded);
  expect(await storedRolls()).toEqual([7]);
  expect(await latestSummary()).toMatchObject({
    listed: 7,
    fetched: 1,
    failed: 6,
    pending: 6,
    stoppedBy: null,
  });
  expect((await latestSummary())?.failedIds).toEqual(
    expect.arrayContaining([
      "119-2-1: 500",
      "119-2-2: invalid",
      "119-2-3: mismatch",
      "119-2-4: 404",
      "119-2-5: invalid",
      "119-2-6: mismatch",
    ]),
  );

  const { deps, requests } = setUp(manyVotes([1, 2, 3, 4, 5, 6, 7]));
  await runSource(deps, votes);
  expect(requests).toHaveLength(2 + 2 * 6);
  expect(await storedRolls()).toEqual([1, 2, 3, 4, 5, 6, 7]);
});

test("votes that failed come after the others, also when a run in between did not reach them", async () => {
  // The first five always fail, which stops a run before it reaches the others.
  const broken = Object.fromEntries(
    range(1, 5).map((roll) => [roll, status(500)]),
  );
  const api = manyVotes(range(1, 8), broken);
  await runSource(setUp(api).deps, votes);
  expect(await latestSummary()).toMatchObject({
    fetched: 0,
    failed: 5,
    stoppedBy: "failures",
  });

  // A run that another one kept out, or that failed, has no list of failures to go by.
  await db.insert(ingestRuns).values(
    (["skipped", "failed"] as const).map((outcome) => ({
      source: "votes",
      status: outcome,
      startedAt: during120,
      finishedAt: during120,
    })),
  );

  // Two lists and one vote.
  const second = setUp(api, { budget: 4 });
  expect(await runSource(second.deps, votes)).toEqual(succeeded);
  expect(second.requests.slice(2)).toEqual([pathOf(6), membersOf(6)]);
  expect(await latestSummary()).toMatchObject({
    failed: 0,
    failedIds: [],
    retryLast: range(1, 5).map((roll) => `119-2-${roll}`),
    pending: 7,
    stoppedBy: "budget",
  });

  // Two lists, the two votes that did not fail, and one that did.
  const third = setUp(api, { budget: 8 });
  expect(await runSource(third.deps, votes)).toEqual(succeeded);
  expect(third.requests.slice(2)).toEqual([
    ...[7, 8].flatMap((roll) => [pathOf(roll), membersOf(roll)]),
    pathOf(1),
  ]);
  expect(await storedRolls()).toEqual([6, 7, 8]);
});

test("among votes that failed, the ones just tried go to the back, so none is held up for good", async () => {
  const labels = (rolls: number[]) => rolls.map((roll) => `119-2-${roll}`);
  const broken = Object.fromEntries(
    range(1, 5).map((roll) => [roll, status(500)]),
  );
  const allBroken = manyVotes(range(1, 6), { ...broken, 6: status(500) });
  await runSource(setUp(allBroken).deps, votes);
  expect((await latestSummary())?.retryLast).toEqual(labels(range(1, 5)));
  await runSource(setUp(allBroken).deps, votes);
  expect((await latestSummary())?.retryLast).toEqual(
    labels([5, 6, 1, 2, 3, 4]),
  );

  // With the oldest first, votes 1 to 5 would stop this run before it reached vote 6.
  await runSource(setUp(manyVotes(range(1, 6), broken)).deps, votes);
  expect(await storedRolls()).toEqual([6]);
  expect((await latestSummary())?.retryLast).toEqual(labels([5, 1, 2, 3, 4]));
});

test("votes stored under other rules are classified again before the first request", async () => {
  await runSource(setUp(firstSession()).deps, votes);
  await db.transaction((tx) => storeVote(tx, senateVote));
  const before = await storedVotes();
  await db
    .update(votesTable)
    .set({ kind: "other", outcome: "failed", rulesVersion: 0 })
    .where(sql`${votesTable.kind} <> 'quorum'`);
  // The type of vote is not stored, so the kind itself keeps what it said.
  await db
    .update(votesTable)
    .set({ outcome: "passed", rulesVersion: 0 })
    .where(eq(votesTable.kind, "quorum"));

  const { deps, requests } = setUp(firstSession());
  let atFirstRequest: unknown;
  const client = deps.createCongressClient(10);
  const createCongressClient = () => ({
    ...client,
    getAll: async (...args: Parameters<typeof client.getAll>) => {
      atFirstRequest ??= await storedVotes();
      return client.getAll(...args);
    },
    remaining: 10,
  });
  await runSource({ ...deps, createCongressClient } as RunDeps, votes);
  expect(atFirstRequest).toEqual(before);
  expect(requests).toEqual([session1, session2]);
  expect(await latestSummary()).toMatchObject({
    reclassified: 4,
    unchanged: 3,
    fetched: 0,
  });
  await runSource(setUp(firstSession()).deps, votes);
  expect(await latestSummary()).toMatchObject({ reclassified: 0 });
});

test("more votes than one batch holds are all classified, and none after the deadline", async () => {
  await db.execute(sql`
    insert into votes (congress, chamber, session, number, voted_on, question, kind,
      rules_version, result_text, yeas, nays, present, not_voting, source_url, list_stamp)
    select 119, 'senate', 1, n, '2026-01-05', 'On the Cloture Motion', 'other',
      0, 'Rejected', 0, 0, 0, 0, '', ''
    from generate_series(1, 1001) n`);
  const api = manyVotes([]);
  // The 120th Congress has started by the time of the deadline.
  api["/v3/house-vote/120/1"] = page([]);
  api["/v3/house-vote/120/2"] = page([]);
  const { deps } = setUp(api);
  await runSource({ ...deps, clock: () => afterDeadline }, votes);
  expect(await latestSummary()).toMatchObject({ reclassified: 0 });
  await runSource(deps, votes);
  expect(await latestSummary()).toMatchObject({ reclassified: 1001 });
  expect(
    await db.$count(
      votesTable,
      sql`kind = 'cloture' and outcome = 'failed' and rules_version = ${VOTE_RULES_VERSION}`,
    ),
  ).toBe(1001);
});

test("a vote that Postgres rejects is skipped, and the others are stored", async () => {
  const api = manyVotes([1, 2]);
  // Postgres text cannot hold a NUL character.
  addVote(api, 1, { casts: [cast("A000001", "Yea", "\u0000")] });
  expect(await runSource(setUp(api).deps, votes)).toEqual(succeeded);
  expect(await storedRolls()).toEqual([2]);
  expect(await latestSummary()).toMatchObject({
    failed: 1,
    failedIds: ["119-2-1: not stored (22021)"],
    unmatched: 0,
    pending: 1,
  });
});

test("a changed vote that cannot be fetched keeps what was stored", async () => {
  const api = manyVotes([1]);
  await runSource(setUp(api).deps, votes);
  const before = await storedVote(1);
  api[session2] = page([addVote(api, 1, { updateDate: "2026-03-01" })]);
  api[membersOf(1)] = status(500);
  await runSource(setUp(api).deps, votes);
  expect(await storedVote(1)).toEqual(before);
  expect(await latestSummary()).toMatchObject({ failed: 1, pending: 1 });
});

test("ten failures and nothing good fail the run", async () => {
  const answers = Object.fromEntries(
    range(1, 10).map((roll) => [roll, invalid]),
  );
  const { deps } = setUp(manyVotes(range(1, 10), answers));
  expect(await runSource(deps, votes)).toMatchObject({
    status: "failed",
    error: expect.stringContaining("119-2-1: invalid"),
  });
});

test("a run that tries ten votes and can read none fails, however many are stored", async () => {
  await runSource(setUp(manyVotes(range(20, 40))).deps, votes);
  const allOf = (count: number) =>
    manyVotes(
      [...range(1, count), ...range(20, 40)],
      Object.fromEntries(range(1, count).map((roll) => [roll, invalid])),
    );
  expect(await runSource(setUp(allOf(9)).deps, votes)).toEqual(succeeded);
  expect(await runSource(setUp(allOf(10)).deps, votes)).toMatchObject({
    status: "failed",
    error: expect.stringContaining("none of the 10 votes tried"),
  });
});

test("ten votes that always fail do not keep a new vote out once others are stored", async () => {
  await runSource(setUp(manyVotes(range(11, 20))).deps, votes);
  const answers = Object.fromEntries(
    range(1, 10).map((roll) => [roll, invalid]),
  );
  const { deps } = setUp(manyVotes(range(1, 21), answers));
  expect(await runSource(deps, votes)).toEqual(succeeded);
  expect(await storedRolls()).toEqual(range(11, 21));
});

test("both sessions of every Congress that has started are listed, and none that has not", async () => {
  const api = manyVotes([1]);
  api[session1] = page([addVote(api, 9, { session: 1 })]);
  const early = setUp(api);
  await runSource(early.deps, votes);
  expect(early.requests).toEqual([
    session1,
    session2,
    pathOf(9, 1),
    `${pathOf(9, 1)}/members`,
    pathOf(1),
    membersOf(1),
  ]);
  expect(
    (await storedVotes()).map(({ session, number }) => [session, number]),
  ).toEqual([
    [1, 9],
    [2, 1],
  ]);

  api["/v3/house-vote/120/1"] = page([]);
  api["/v3/house-vote/120/2"] = status(404);
  const late = setUp(api, { now: during120 });
  expect(await runSource(late.deps, votes)).toEqual(succeeded);
  expect(late.requests).toEqual([
    session1,
    session2,
    "/v3/house-vote/120/1",
    "/v3/house-vote/120/2",
  ]);
});

test("a list that fails with anything but a 404 fails the run", async () => {
  const api = manyVotes([1]);
  api[session1] = status(500);
  expect(await runSource(setUp(api).deps, votes)).toMatchObject({
    status: "failed",
  });
  expect(await storedVotes()).toEqual([]);
});

test("a vote on two list pages is fetched once", async () => {
  const api = manyVotes([1]);
  const item = addVote(api, 1);
  api[session2] = page([item], `${session2}?offset=250`);
  api[`${session2}?offset=250`] = page([item]);
  const { deps, requests } = setUp(api);
  await runSource(deps, votes);
  expect(requests.filter((path) => path === pathOf(1))).toHaveLength(1);
  expect(await latestSummary()).toMatchObject({ listed: 1, fetched: 1 });
});

test("no table is locked while a request is in flight", async () => {
  const { deps } = setUp(manyVotes([1, 2]));
  const lockErrors: unknown[] = [];
  let calls = 0;
  const lockingFetch: typeof fetch = async (...args) => {
    calls += 1;
    // Runs on another connection, because the source's transaction holds its own.
    try {
      await db.transaction((tx) =>
        tx.execute(
          "lock table votes, vote_party_totals, vote_positions, ingest_runs in access exclusive mode nowait",
        ),
      );
    } catch (error) {
      lockErrors.push(error);
    }
    return deps.fetch(...args);
  };
  const locking: RunDeps = {
    ...deps,
    createCongressClient: (budget) =>
      createCongressClient({ fetch: lockingFetch, apiKey: "test-key", budget }),
  };
  expect(await runSource(locking, votes)).toEqual(succeeded);
  expect(calls).toBe(6);
  expect(lockErrors).toEqual([]);
});

const senateVote: StoredVote = {
  congress: 119,
  chamber: "senate",
  session: 2,
  number: 1,
  votedOn: "2026-01-05",
  votedAt: null,
  question: "On the Nomination PN12-1",
  voteType: null,
  resultText: "Nomination Confirmed",
  requirement: "1/2",
  bill: null,
  amendment: null,
  subject: "Keith Bass, of Texas, to be an Assistant Secretary of Defense",
  sourceUrl: "https://www.senate.gov/",
  listStamp: "1",
  positions: [
    {
      bioguideId: null,
      name: "A Senator",
      party: "R",
      state: "TX",
      cast: "yea",
      castText: "Yea",
    },
  ],
};

test("a Senate vote on a nomination and one to end debate on it get different kinds", async () => {
  await db.transaction(async (tx) => {
    await storeVote(tx, senateVote);
    await storeVote(tx, {
      ...senateVote,
      number: 2,
      question: "On the Cloture Motion PN12-1",
    });
  });
  expect(await storedVotes()).toMatchObject([
    { kind: "nomination", outcome: "passed", subject: senateVote.subject },
    { kind: "cloture" },
  ]);
});

test("a House vote and a Senate vote with the same number do not replace each other", async () => {
  await runSource(setUp(manyVotes([1])).deps, votes);
  await db.transaction((tx) => storeVote(tx, senateVote));
  expect(await db.$count(votesTable)).toBe(2);
  const { deps, requests } = setUp(manyVotes([1]));
  await runSource(deps, votes);
  expect(requests).toEqual([session1, session2]);
});
