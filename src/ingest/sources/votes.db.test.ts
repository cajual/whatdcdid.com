import { readFileSync } from "node:fs";
import { asc, desc, eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, expect, test } from "vitest";
import { addMember } from "../../../test/db/rows";
import { createCongressClient } from "../../congress/client";
import { VOTE_RULES_VERSION } from "../../congress/vote-rules";
import type { StoredVote } from "../../congress/votes";
import { createDb } from "../../db/client";
import type { Chamber } from "../../db/schema";
import {
  ingestRuns,
  senateLisIds,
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

/** A page of the House's list. Only the count of the first page is read. */
function page(items: unknown[], next?: string, count = items.length) {
  return {
    houseRollCallVotes: items,
    pagination: {
      count,
      ...(next === undefined
        ? {}
        : { next: `https://api.congress.gov${next}` }),
    },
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
const redirect = (location: string) =>
  new Response("<html></html>", { status: 302, headers: { location } });
const notFoundPage =
  "https://www.senate.gov/pagelayout/general/one_item_and_teasers/file_not_found.htm";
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

const menuPath = (session: number, congress = 119) =>
  `/legislative/LIS/roll_call_lists/vote_menu_${congress}_${session}.xml`;
const filePath = (number: number, session = 2) =>
  `/legislative/LIS/roll_call_votes/vote119${session}/vote_119_${session}_${String(number).padStart(5, "0")}.xml`;
const memberDataPath = "/legislative/LIS_MEMBER/cvc_member_data.xml";

/** What senate.gov answers, by path. A text is sent as it is, with status 200. */
type Site = Record<string, string | Response>;

/** Two senators, S1 and S2. */
const memberData = senatorsXml({ S1: "S000001", S2: "S000002" });

function senatorsXml(ids: Record<string, string>) {
  const senators = Object.entries(ids).map(
    ([lisId, bioguideId]) =>
      `<senator lis_member_id="${lisId}"><bioguideId>${bioguideId}</bioguideId></senator>`,
  );
  return `<senators>${senators.join("")}</senators>`;
}

function menuXml(
  numbers: number[],
  {
    session = 2,
    congress = 119,
    result = "Agreed to",
  }: { session?: number; congress?: number; result?: string } = {},
) {
  const entries = numbers.map(
    (number) =>
      `<vote><vote_number>${String(number).padStart(5, "0")}</vote_number><vote_date>05-Jan</vote_date><issue>S. 1</issue><question>On the Motion</question><result>${result}</result><vote_tally><yeas>1</yeas><nays>1</nays></vote_tally><title>A motion</title></vote>`,
  );
  return `<vote_summary><congress>${congress}</congress><session>${session}</session><votes>${entries.join("")}</votes></vote_summary>`;
}

/** The file of a vote in which each of `senators` cast a vote. */
function voteXml(
  number: number,
  senators: Record<string, string> = { S1: "Yea", S2: "Nay" },
  session = 2,
) {
  const casts = Object.values(senators);
  const count = (word: string) => casts.filter((cast) => cast === word).length;
  const members = Object.entries(senators).map(
    ([lisId, cast]) =>
      `<member><last_name>${lisId}</last_name><first_name>Senator</first_name><party>R</party><state>TX</state><vote_cast>${cast}</vote_cast><lis_member_id>${lisId}</lis_member_id></member>`,
  );
  return `<roll_call_vote><congress>119</congress><session>${session}</session><vote_number>${number}</vote_number><vote_date>January 5, 2026,  05:31 PM</vote_date><vote_question_text>On the Motion</vote_question_text><question>On the Motion</question><vote_title>A motion</vote_title><majority_requirement>1/2</majority_requirement><vote_result>Motion Agreed to</vote_result><document/><amendment><amendment_number/></amendment><count><yeas>${count("Yea")}</yeas><nays>${count("Nay")}</nays><present/><absent>${count("Not Voting")}</absent></count><members>${members.join("")}</members></roll_call_vote>`;
}

/** The Senate's votes `numbers` of the second session, listed newest first. */
function senateSite(numbers: number[], answers: Site = {}): Site {
  const site: Site = {
    [memberDataPath]: memberData,
    [menuPath(1)]: menuXml([], { session: 1 }),
    [menuPath(2)]: menuXml([...numbers].reverse()),
  };
  for (const number of numbers) site[filePath(number)] = voteXml(number);
  return { ...site, ...answers };
}

/** The Senate's answers when no session has begun. */
const emptySite: Site = { [memberDataPath]: memberData };

const noHouseVotes: Api = { [session1]: page([]), [session2]: page([]) };

/** Whole numbers from `from` to `to`. */
function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, index) => from + index);
}

/**
 * Deps whose client answers from `api` and records the path of each request. A key with an
 * `offset` answers that page of a list. A Response is sent as it is. The Senate answers from
 * `site`, with a 404 for any menu that is not in it.
 */
function setUp(
  api: Api,
  {
    now = during119,
    budget,
    site = emptySite,
  }: { now?: Date; budget?: number; site?: Site } = {},
) {
  const requests: string[] = [];
  const senateRequests: string[] = [];
  const fakeFetch: typeof fetch = async (input) => {
    const url = new URL(String(input));
    if (url.host === "www.senate.gov") {
      senateRequests.push(url.pathname);
      const answer = site[url.pathname];
      if (answer instanceof Response) return answer.clone();
      if (answer !== undefined) return new Response(answer);
      if (url.pathname.includes("/vote_menu_")) return status(404);
      throw new Error(`unexpected request: ${url.pathname}`);
    }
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
    delay: async () => {},
  };
  return { deps, requests, senateRequests };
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

const noSenateVotes = {
  senateListed: 0,
  senateFetched: 0,
  senateUnchanged: 0,
  senateFailed: 0,
  senateFailedIds: [],
  senateRetryLast: [],
  senateListRejected: 0,
  senatePending: 0,
  senateUnmatched: 0,
  senateMenusMissing: ["119-1", "119-2"],
  senateStoppedBy: null,
};

beforeEach(async () => {
  await db.execute(
    "truncate table ingest_runs, members, votes, senate_lis_ids cascade",
  );
});

afterAll(close);

test("votes run after the bills, and the short sources before both", () => {
  expect(sources.map(({ id }) => id)).toEqual([
    "heartbeat",
    "members",
    "supreme-court",
    "nominations",
    "explainers",
    "bills",
    "votes",
    "presidential-documents",
    "treasury",
  ]);
  expect(votes.requestBudget).toBe(2000);
});

test("a first run stores the recorded votes of both list pages, oldest first", async () => {
  const list = fixture<{ pagination: object }>("house-vote-list.119.2.p1.json");
  const api: Api = {
    [session1]: status(404),
    // The recorded count is that of the whole list, and the fixture keeps four of its votes.
    [session2]: { ...list, pagination: { ...list.pagination, count: 4 } },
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
    ...noSenateVotes,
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
    tieBreakerBy: null,
    tieBreakerCast: null,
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
    ...noSenateVotes,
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
    getList: async (...args: Parameters<typeof client.getList>) => {
      atFirstRequest ??= await storedVotes();
      return client.getList(...args);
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

test("a run with ten new failures that can read no vote fails, however many are stored", async () => {
  await runSource(setUp(manyVotes(range(20, 40))).deps, votes);
  const allOf = (rolls: number[]) =>
    manyVotes(
      [...rolls, ...range(20, 40)],
      Object.fromEntries(rolls.map((roll) => [roll, invalid])),
    );
  const nine = allOf(range(1, 9));
  expect(await runSource(setUp(nine).deps, votes)).toEqual(succeeded);
  // The nine have failed before, so only one of these ten is new.
  const oneMore = allOf(range(1, 10));
  expect(await runSource(setUp(oneMore).deps, votes)).toEqual(succeeded);
  const tenMore = setUp(allOf([...range(1, 10), ...range(41, 50)]));
  expect(await runSource(tenMore.deps, votes)).toMatchObject({
    status: "failed",
    error: expect.stringContaining("none of the 20 votes tried"),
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

test("ten votes that failed before and fail again do not fail a run without other votes", async () => {
  const answers = Object.fromEntries(
    range(1, 10).map((roll) => [roll, invalid]),
  );
  const api = manyVotes(range(1, 21), answers);
  await runSource(setUp(api).deps, votes);
  expect(await latestSummary()).toMatchObject({ fetched: 11, failed: 10 });

  const quiet = setUp(api, { site: senateSite([5]) });
  expect(await runSource(quiet.deps, votes)).toEqual(succeeded);
  expect(await latestSummary()).toMatchObject({
    fetched: 0,
    failed: 10,
    retryLast: range(1, 10).map((roll) => `119-2-${roll}`),
    senateFetched: 1,
  });
  expect(await storedSenate()).toEqual([5]);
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
  const late = setUp(api, { now: during120 });
  expect(await runSource(late.deps, votes)).toEqual(succeeded);
  expect(late.requests).toEqual([session1, session2, "/v3/house-vote/120/1"]);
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

/** Votes 1 and 2 on one page and `second` on the next, with `count` for the whole list. */
function overlappingPages(
  count: number,
  second: (api: Api) => unknown[] = (api) => [addVote(api, 2), addVote(api, 3)],
) {
  const api = manyVotes([]);
  const secondPage = `${session2}?offset=250`;
  api[session2] = page([addVote(api, 1), addVote(api, 2)], secondPage, count);
  api[secondPage] = page(second(api));
  return api;
}

test("a list with fewer different votes than its count fails the run, which keeps the other session's and the Senate's votes", async () => {
  const api = overlappingPages(4);
  // The votes of another session must not hide the gap.
  api[session1] = page([addVote(api, 9, { session: 1 })]);
  const { deps, requests } = setUp(api, { site: senateSite([1]) });
  expect(await runSource(deps, votes)).toEqual({
    source: "votes",
    status: "failed",
    error: "votes: the list /house-vote/119/2 has 3 of its 4 votes",
    summary: expect.objectContaining({
      listed: 1,
      fetched: 1,
      senateFetched: 1,
    }),
  });
  expect(requests).toEqual([
    session1,
    session2,
    `${session2}?offset=250`,
    pathOf(9, 1),
    `${pathOf(9, 1)}/members`,
  ]);
  const stored = await storedVotes();
  expect(
    stored.map(({ chamber, session, number }) => [chamber, session, number]),
  ).toEqual([
    ["house", 1, 9],
    ["senate", 2, 1],
  ]);
});

test.each([3, 2])(
  "three different votes on overlapping pages with a count of %i are stored",
  async (count) => {
    const { deps } = setUp(overlappingPages(count));
    expect(await runSource(deps, votes)).toEqual(succeeded);
    expect(await storedRolls()).toEqual([1, 2, 3]);
  },
);

test("a list without a count is not taken for a missing session, and the other votes are stored", async () => {
  const api = overlappingPages(4);
  const next = `https://api.congress.gov${session2}?offset=250`;
  api[session2] = {
    houseRollCallVotes: [addVote(api, 1)],
    pagination: { next },
  };
  api[session1] = page([addVote(api, 9, { session: 1 })]);
  const { deps, requests } = setUp(api, { site: senateSite([1]) });
  expect(await runSource(deps, votes)).toEqual({
    source: "votes",
    status: "failed",
    error: "votes: the list /house-vote/119/2 gave no count of its votes",
    summary: expect.objectContaining({
      listed: 1,
      fetched: 1,
      senateFetched: 1,
    }),
  });
  expect(requests).toEqual([
    session1,
    session2,
    pathOf(9, 1),
    `${pathOf(9, 1)}/members`,
  ]);
  const stored = await storedVotes();
  expect(stored.map(({ chamber, number }) => [chamber, number])).toEqual([
    ["house", 9],
    ["senate", 1],
  ]);
});

const shortRun = expect.objectContaining({
  status: "failed",
  error: "votes: the list /house-vote/119/2 has 3 of its 4 votes",
});

test("votes that fail in every run do not undo the Senate's while a list stays short", async () => {
  const api = overlappingPages(4);
  api[session1] = page(
    range(11, 30).map((roll) => addVote(api, roll, { session: 1 })),
  );
  for (const roll of range(11, 20)) api[pathOf(roll, 1)] = status(404);
  const failing = range(11, 20).map((roll) => `119-1-${roll}`);
  const senateFile = { [filePath(2)]: status(404) };

  const first = setUp(api, { site: senateSite([1, 2], senateFile) });
  expect(await runSource(first.deps, votes)).toEqual(shortRun);
  expect(await latestSummary()).toMatchObject({
    fetched: 10,
    retryLast: failing,
    senateRetryLast: ["119-2-2"],
  });

  const second = setUp(api, { site: senateSite([1, 2, 3], senateFile) });
  expect(await runSource(second.deps, votes)).toEqual(shortRun);
  expect(await latestSummary()).toMatchObject({
    fetched: 0,
    unchanged: 10,
    retryLast: failing,
    senateFetched: 1,
    senateRetryLast: ["119-2-2"],
  });
  // The Senate's vote that failed before is tried after the new one.
  expect(second.senateRequests.slice(-2)).toEqual([filePath(3), filePath(2)]);
  const senate = (await storedVotes()).filter((v) => v.chamber === "senate");
  expect(senate.map(({ number }) => number)).toEqual([1, 3]);
});

test("votes that failed before their list was short are still known to have failed after it", async () => {
  const failures = range(1, 10).map((roll) => [roll, status(404)]);
  const api = manyVotes(range(1, 20), Object.fromEntries(failures));
  const failing = range(1, 10).map((roll) => `119-2-${roll}`);
  expect(await runSource(setUp(api).deps, votes)).toEqual(succeeded);
  expect(await latestSummary()).toMatchObject({ retryLast: failing });

  const whole = api[session2];
  api[session2] = page([addVote({}, 1)], undefined, 20);
  expect((await runSource(setUp(api).deps, votes)).status).toBe("failed");
  expect(await latestSummary()).toMatchObject({ retryLast: failing });

  api[session2] = whole;
  expect(await runSource(setUp(api).deps, votes)).toEqual(succeeded);
  expect(await latestSummary()).toMatchObject({ failed: 10, unchanged: 10 });
});

test("a malformed entry counts towards the votes of a list", async () => {
  const withMalformed = (count: number) =>
    setUp(overlappingPages(count, (api) => [addVote(api, 2), {}])).deps;
  expect(await runSource(withMalformed(4), votes)).toMatchObject({
    status: "failed",
    error: expect.stringContaining("has 3 of its 4 votes"),
  });
  expect(await runSource(withMalformed(3), votes)).toEqual(succeeded);
  expect(await latestSummary()).toMatchObject({ listed: 2, listRejected: 1 });
});

test("a 404 on a later page of a list fails the run", async () => {
  const api = overlappingPages(3);
  api[`${session2}?offset=250`] = status(404);
  expect(await runSource(setUp(api).deps, votes)).toMatchObject({
    status: "failed",
    error: expect.stringContaining("404"),
  });
  expect(await storedVotes()).toEqual([]);
});

test("no table is locked while a request is in flight", async () => {
  const { deps } = setUp(manyVotes([1, 2]), { site: senateSite([1]) });
  const lockErrors: unknown[] = [];
  let calls = 0;
  const lockingFetch: typeof fetch = async (...args) => {
    calls += 1;
    // Runs on another connection, because the source's transaction holds its own.
    try {
      await db.transaction((tx) =>
        tx.execute(
          "lock table votes, vote_party_totals, vote_positions, senate_lis_ids, ingest_runs in access exclusive mode nowait",
        ),
      );
    } catch (error) {
      lockErrors.push(error);
    }
    return deps.fetch(...args);
  };
  const locking: RunDeps = {
    ...deps,
    fetch: lockingFetch,
    createCongressClient: (budget) =>
      createCongressClient({ fetch: lockingFetch, apiKey: "test-key", budget }),
  };
  expect(await runSource(locking, votes)).toEqual(succeeded);
  // Six for the House, and the member data, two menus, and one file for the Senate.
  expect(calls).toBe(10);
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
  tieBreaker: null,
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

async function storedSenate() {
  return (await storedVotes())
    .filter(({ chamber }) => chamber === "senate")
    .map(({ number }) => number);
}

const senateLabels = (numbers: number[]) =>
  numbers.map((number) => `119-2-${number}`);

test("a first run stores the recorded Senate votes, oldest first, with their senators", async () => {
  const text = (name: string) =>
    readFileSync(
      new URL(`../../../test/fixtures/votes/${name}`, import.meta.url),
      "utf8",
    );
  const numbers = [1, 299, 302, 316, 317, 331, 332, 338, 339, 340];
  const menu = text("senate-menu.119.2.xml").replace(
    / {4}<vote>.*?<\/vote>\n/gs,
    (entry) => {
      const [, number] = /<vote_number>(\d+)</.exec(entry) ?? [];
      return numbers.includes(Number(number)) ? entry : "";
    },
  );
  const site: Site = {
    [memberDataPath]: text("senate-members.xml"),
    [menuPath(1)]: text("senate-vote-missing.txt"),
    [menuPath(2)]: menu,
  };
  for (const number of numbers) {
    site[filePath(number)] = text(`senate-vote.119.2.${number}.xml`);
  }
  const { deps, senateRequests } = setUp(noHouseVotes, { site });
  expect(await runSource(deps, votes)).toEqual(succeeded);
  expect(senateRequests).toEqual([
    memberDataPath,
    menuPath(1),
    menuPath(2),
    ...numbers.map((number) => filePath(number)),
  ]);
  expect(await latestSummary()).toMatchObject({
    ...noSenateVotes,
    senateListed: 10,
    senateFetched: 10,
    senateMenusMissing: ["119-1"],
  });
  expect(await db.$count(senateLisIds)).toBe(27);

  const { vote, parties, positions } = await storedVote(1);
  expect(vote).toMatchObject({
    chamber: "senate",
    votedOn: "2026-01-05",
    votedAt: null,
    kind: "nomination",
    outcome: "passed",
    requirement: "1/2",
    billNumber: null,
    subject:
      "Confirmation: Keith Bass, of Texas, to be an Assistant Secretary of Defense",
    yeas: 5,
    nays: 4,
    present: 0,
    notVoting: 4,
  });
  expect(parties.map(({ party }) => party)).toEqual(["D", "I", "R"]);
  expect(positions[0]).toMatchObject({
    bioguideId: "A000382",
    name: "Angela Alsobrooks",
    cast: "nay",
  });
  expect((await storedVote(340)).vote).toMatchObject({
    kind: "cloture",
    outcome: "failed",
    billCongress: 119,
    billType: "s",
    billNumber: 4784,
  });
});

test("an unchanged Senate vote is not fetched again, and a corrected one is replaced whole", async () => {
  await runSource(
    setUp(noHouseVotes, {
      site: senateSite([1, 2], {
        [filePath(1)]: voteXml(1, { S1: "Yea", S2: "Nay", S3: "Not Voting" }),
      }),
    }).deps,
    votes,
  );
  const again = setUp(noHouseVotes, { site: senateSite([1, 2]) });
  await runSource(again.deps, votes);
  expect(again.senateRequests).toEqual([
    memberDataPath,
    menuPath(1),
    menuPath(2),
  ]);
  expect(await latestSummary()).toMatchObject({
    senateListed: 2,
    senateFetched: 0,
    senateUnchanged: 2,
  });

  const corrected = senateSite([1, 2], {
    [menuPath(2)]: menuXml([1], { result: "Rejected" }),
    [filePath(1)]: voteXml(1, { S2: "Yea" }),
  });
  await runSource(setUp(noHouseVotes, { site: corrected }).deps, votes);
  const { vote, positions } = await storedVote(1);
  expect(vote).toMatchObject({ yeas: 1, nays: 0, notVoting: 0 });
  expect(vote.listStamp).toContain("Rejected");
  expect(positions).toMatchObject([{ bioguideId: "S000002" }]);
  expect(await db.$count(voteMemberPositions)).toBe(3);
});

test("a senator who has left stays linked, and one never seen has no Bioguide ID", async () => {
  await runSource(
    setUp(noHouseVotes, {
      site: { [memberDataPath]: senatorsXml({ S1: "S000001", S9: "L000009" }) },
    }).deps,
    votes,
  );
  // S9 is gone, S1 has a corrected ID, and nobody knows S7.
  const site = senateSite([1], {
    [memberDataPath]: senatorsXml({ S1: "S000011", S2: "S000002" }),
    [filePath(1)]: voteXml(1, { S1: "Yea", S9: "Nay", S7: "Yea" }),
  });
  await runSource(setUp(noHouseVotes, { site }).deps, votes);
  expect((await storedVote(1)).positions).toMatchObject([
    { bioguideId: "S000011" },
    { bioguideId: "L000009" },
    { bioguideId: null, name: "Senator S7" },
  ]);
  expect(await latestSummary()).toMatchObject({
    senateUnmatched: 1,
    unmatched: 0,
  });
  expect(
    await db.select().from(senateLisIds).orderBy(asc(senateLisIds.lisMemberId)),
  ).toEqual([
    { lisMemberId: "S1", bioguideId: "S000011" },
    { lisMemberId: "S2", bioguideId: "S000002" },
    { lisMemberId: "S9", bioguideId: "L000009" },
  ]);
});

test("a motion to concur is classified by its title, also when the rules are applied again", async () => {
  const site = senateSite([1, 2]);
  site[filePath(1)] = voteXml(1).replace(
    "<vote_title>A motion<",
    "<vote_title>Motion to Concur in the House Amendment to S. 1<",
  );
  await runSource(setUp(noHouseVotes, { site }).deps, votes);
  const kinds = async () => (await storedVotes()).map(({ kind }) => kind);
  expect(await kinds()).toEqual(["other", "procedural"]);
  await db.update(votesTable).set({ kind: "election", rulesVersion: 0 });
  await runSource(setUp(noHouseVotes, { site }).deps, votes);
  expect(await kinds()).toEqual(["other", "procedural"]);
});

/** A stored member with one term, for Texas in the 119th Congress unless `term` says otherwise. */
async function addTexan(
  bioguideId: string,
  lastName: string,
  term: { chamber?: Chamber; congress?: number; stateCode?: string } = {},
) {
  await addMember(db, bioguideId, {
    // The first name that voteXml gives every senator.
    firstName: "Senator",
    lastName,
    terms: [{ chamber: "senate", stateCode: "TX", ...term }],
  });
}

/** Runs one vote by S7, whose ID nobody knows, and returns the ID it was stored with. */
async function matchSeven(lastName: string, firstName = "Senator") {
  const site = senateSite([1], {
    [filePath(1)]: voteXml(1, { S7: "Yea" })
      .replace("<last_name>S7<", `<last_name>${lastName}<`)
      .replace("<first_name>Senator<", `<first_name>${firstName}<`),
  });
  await runSource(setUp(noHouseVotes, { site }).deps, votes);
  return (await storedVote(1)).positions[0]?.bioguideId;
}

const linkOfSeven = async () =>
  (
    await db
      .select()
      .from(senateLisIds)
      .where(eq(senateLisIds.lisMemberId, "S7"))
  )[0]?.bioguideId;

test("a senator without a known ID is matched by name, state, and Congress, and remembered", async () => {
  await addTexan("G000001", "Gone");
  // The same name elsewhere, or at another time, does not make the match unclear.
  await addTexan("G000002", "Gone", { stateCode: "OK" });
  await addTexan("G000003", "Gone", { congress: 120 });
  expect(await matchSeven("Gone")).toBe("G000001");
  expect(await linkOfSeven()).toBe("G000001");
  expect(await latestSummary()).toMatchObject({ senateUnmatched: 0 });

  // The link is enough for a later vote, whatever name it gives.
  const site = senateSite([1, 2], {
    [filePath(2)]: voteXml(2, { S7: "Nay" }),
  });
  await runSource(setUp(noHouseVotes, { site }).deps, votes);
  expect((await storedVote(2)).positions[0]?.bioguideId).toBe("G000001");
});

test("the match ignores case and the space around a name", async () => {
  await addTexan("G000001", " McGone ");
  expect(await matchSeven("MCGONE")).toBe("G000001");
});

test("two terms of one senator in a Congress are still one match", async () => {
  await addMember(db, "G000001", {
    firstName: "Senator",
    lastName: "Gone",
    terms: [
      { chamber: "senate", stateCode: "TX" },
      { chamber: "senate", stateCode: "TX" },
    ],
  });
  expect(await matchSeven("Gone")).toBe("G000001");
});

/** Senators named Graham of one state, as South Carolina had two in the 119th Congress. */
async function addGrahams(firstNames: Record<string, string | null>) {
  for (const [bioguideId, firstName] of Object.entries(firstNames)) {
    await addMember(db, bioguideId, {
      firstName,
      lastName: "Graham",
      terms: [{ chamber: "senate", stateCode: "TX" }],
    });
  }
}

test.each([
  ["Lindsey", "G000359"],
  ["Darline", "G000608"],
  [" LINDSEY ", "G000359"],
])(
  "of two senators with one last name, %j is matched by first name",
  async (firstName, bioguideId) => {
    await addGrahams({ G000359: "Lindsey", G000608: "Darline" });
    expect(await matchSeven("Graham", firstName)).toBe(bioguideId);
    expect(await linkOfSeven()).toBe(bioguideId);
  },
);

test.each([
  ["Angela", "Angela D."],
  ["Angela D.", "angela"],
])("the first name %j matches the stored %j", async (firstName, stored) => {
  await addGrahams({ G000001: stored });
  expect(await matchSeven("Graham", firstName)).toBe("G000001");
});

test.each([
  ["John", "Jane"],
  ["John", null],
  ["", null],
  ["", ""],
])(
  "the only senator with a last name is not matched if the first names are %j and %j",
  async (firstName, stored) => {
    await addGrahams({ G000001: stored });
    expect(await matchSeven("Graham", firstName)).toBeNull();
    expect(await linkOfSeven()).toBeUndefined();
    expect(await latestSummary()).toMatchObject({ senateUnmatched: 1 });
  },
);

test("two senators with the same first and last name are not told apart", async () => {
  await addGrahams({ G000359: "Lindsey", G000608: "lindsey" });
  expect(await matchSeven("Graham", "Lindsey")).toBeNull();
  expect(await linkOfSeven()).toBeUndefined();
});

test("a first name that is neither senator's gives no match", async () => {
  await addGrahams({ G000359: "Lindsey", G000608: "Darline" });
  expect(await matchSeven("Graham", "Pat")).toBeNull();
  expect(await linkOfSeven()).toBeUndefined();
  expect(await latestSummary()).toMatchObject({ senateUnmatched: 1 });
});

test("a House member with the name and state of a senator is not matched", async () => {
  await addTexan("G000001", "Gone", { chamber: "house" });
  expect(await matchSeven("Gone")).toBeNull();
  expect(await latestSummary()).toMatchObject({ senateUnmatched: 1 });
});

test.each(["", "S 7", "-"])(
  "two senators whose ID is %j are matched by name and not linked",
  async (lisId) => {
    await addTexan("G000001", "Gone");
    await addTexan("L000001", "Left");
    const member = (lastName: string, cast: string) =>
      `<member><last_name>${lastName}</last_name><first_name>Senator</first_name><party>R</party><state>TX</state><vote_cast>${cast}</vote_cast><lis_member_id>${lisId}</lis_member_id></member>`;
    const site = senateSite([1]);
    site[filePath(1)] = voteXml(1).replace(
      /<members>.*<\/members>/,
      `<members>${member("Gone", "Yea")}${member("Left", "Nay")}</members>`,
    );
    await runSource(setUp(noHouseVotes, { site }).deps, votes);
    expect((await storedVote(1)).positions).toMatchObject([
      { bioguideId: "G000001" },
      { bioguideId: "L000001" },
    ]);
    // Only the two of the member data.
    expect(
      (await db.select().from(senateLisIds))
        .map((row) => row.lisMemberId)
        .sort(),
    ).toEqual(["S1", "S2"]);
  },
);

test("a senator without an ID element is matched by name too", async () => {
  await addTexan("G000001", "Gone");
  const site = senateSite([1]);
  site[filePath(1)] = voteXml(1, { S7: "Yea" })
    .replace("<last_name>S7<", "<last_name>Gone<")
    .replace("<lis_member_id>S7</lis_member_id>", "");
  await runSource(setUp(noHouseVotes, { site }).deps, votes);
  expect((await storedVote(1)).positions[0]?.bioguideId).toBe("G000001");
});

test("the member data decides over a match by name", async () => {
  await addTexan("G000001", "Gone");
  expect(await matchSeven("Gone")).toBe("G000001");
  const site = senateSite([1], {
    [memberDataPath]: senatorsXml({ S7: "G000009" }),
  });
  await runSource(setUp(noHouseVotes, { site }).deps, votes);
  expect(await linkOfSeven()).toBe("G000009");
});

test("a Senate vote that is missing, for another number, or unreadable fails alone", async () => {
  const site = senateSite([1, 2, 3, 4, 5], {
    [filePath(1)]: "<!DOCTYPE html><html></html>",
    [filePath(2)]: voteXml(3),
    [filePath(3)]: voteXml(3, { S1: "Maybe" }),
    [filePath(4)]: status(503),
  });
  const { deps } = setUp(noHouseVotes, { site });
  expect(await runSource(deps, votes)).toEqual(succeeded);
  expect(await storedSenate()).toEqual([5]);
  expect(await latestSummary()).toMatchObject({
    failed: 0,
    retryLast: [],
    senateFetched: 1,
    senateFailed: 4,
    senatePending: 4,
    senateRetryLast: senateLabels([1, 2, 4, 3]),
    senateStoppedBy: null,
  });
  expect((await latestSummary())?.senateFailedIds).toEqual([
    "119-2-1: invalid",
    "119-2-2: mismatch",
    "119-2-4: 503",
    "119-2-3: invalid",
  ]);
  await runSource(
    setUp(noHouseVotes, { site: senateSite([1, 2, 3, 4, 5]) }).deps,
    votes,
  );
  expect(await storedSenate()).toEqual([1, 2, 3, 4, 5]);
});

test("Senate votes that failed come last, apart from House votes with the same label", async () => {
  await runSource(
    setUp(manyVotes([1, 2], { 1: invalid }), {
      site: senateSite([1, 2, 3], { [filePath(2)]: status(500) }),
    }).deps,
    votes,
  );
  expect(await latestSummary()).toMatchObject({
    retryLast: ["119-2-1"],
    senateRetryLast: ["119-2-2"],
  });
  const next = setUp(manyVotes([1, 2, 3]), {
    site: senateSite([1, 2, 3, 4]),
  });
  await runSource(next.deps, votes);
  expect(next.senateRequests.slice(3)).toEqual([filePath(4), filePath(2)]);
  expect(next.requests.slice(2)).toEqual(
    [3, 1].flatMap((roll) => [pathOf(roll), membersOf(roll)]),
  );
});

test("a run fetches at most 300 Senate votes, and the next run continues", async () => {
  const site = senateSite(range(1, 302));
  const first = setUp(noHouseVotes, { site });
  expect(await runSource(first.deps, votes)).toEqual(succeeded);
  expect(first.senateRequests).toHaveLength(303);
  expect(await storedSenate()).toEqual(range(1, 300));
  expect(await latestSummary()).toMatchObject({
    senateFetched: 300,
    senatePending: 2,
    senateStoppedBy: "cap",
    stoppedBy: null,
  });
  await runSource(setUp(noHouseVotes, { site }).deps, votes);
  expect(await storedSenate()).toEqual(range(1, 302));
  expect(await latestSummary()).toMatchObject({
    senateFetched: 2,
    senatePending: 0,
    senateStoppedBy: null,
  });
});

test("the Senate half stops at the deadline and keeps what it fetched", async () => {
  const { deps, senateRequests } = setUp(noHouseVotes, {
    site: senateSite([1, 2, 3]),
  });
  const clock = () =>
    senateRequests.includes(filePath(2)) ? afterDeadline : during119;
  await runSource({ ...deps, clock }, votes);
  expect(await storedSenate()).toEqual([1, 2]);
  expect(await latestSummary()).toMatchObject({
    senatePending: 1,
    senateStoppedBy: "deadline",
  });
});

test.each<[string, Site, string]>([
  [
    "a menu that does not match the schema",
    { [menuPath(2)]: "<vote_summary/>" },
    "menu 119-2: invalid",
  ],
  ["a menu that fails", { [menuPath(1)]: status(500) }, "menu 119-1: 500"],
  [
    "a menu that has moved",
    { [menuPath(2)]: redirect("https://www.senate.gov/new.xml") },
    "menu 119-2: 302",
  ],
  [
    "a redirect without an address",
    { [menuPath(2)]: status(302) },
    "menu 119-2: 302",
  ],
  ["a menu that is refused", { [menuPath(1)]: status(403) }, "menu 119-1: 403"],
  [
    "missing member data",
    { [memberDataPath]: "<html></html>" },
    "member data: invalid",
  ],
  [
    "ten malformed entries and no good one",
    {
      [menuPath(2)]: menuXml([]).replace(
        "<votes></votes>",
        `<votes>${"<vote/>".repeat(10)}</votes>`,
      ),
    },
    "menus: no usable entry",
  ],
])(
  "%s stops the Senate half, and the House's votes are stored",
  async (_name, answers, reason) => {
    await db.insert(ingestRuns).values({
      source: "votes",
      status: "succeeded",
      startedAt: new Date("2026-12-30T11:00:00Z"),
      finishedAt: new Date("2026-12-30T11:00:00Z"),
      summary: { senateRetryLast: ["119-2-1"] },
    });
    const { deps, senateRequests } = setUp(manyVotes([1]), {
      site: senateSite([1], answers),
    });
    expect(await runSource(deps, votes)).toEqual(succeeded);
    expect(await storedRolls()).toEqual([1]);
    expect(await storedSenate()).toEqual([]);
    expect(senateRequests).not.toContain(filePath(1));
    expect(await latestSummary()).toMatchObject({
      fetched: 1,
      senateListed: null,
      senateFetched: 0,
      senatePending: null,
      // Not lost, although this run is the last that succeeded.
      senateRetryLast: ["119-2-1"],
      senateStoppedBy: reason,
    });
  },
);

// What senate.gov answers for the menu of a session that has not begun, or could answer. The
// last column is the reason given if votes of the session are stored.
const unbegunMenus: [string, string | Response, string][] = [
  ["a 404", status(404), "missing"],
  ["an HTML page", "<!DOCTYPE html><html></html>", "missing"],
  ["a redirect to the page for files not found", redirect(notFoundPage), "302"],
  ["the menu of another session", menuXml([1], { session: 1 }), "mismatch"],
  ["the menu of another Congress", menuXml([1], { congress: 118 }), "mismatch"],
];

test.each(unbegunMenus)(
  "%s for the menu of a session without stored votes skips the session",
  async (_name, answer) => {
    const site = senateSite([], {
      [menuPath(1)]: menuXml([3], { session: 1 }),
      [filePath(3, 1)]: voteXml(3, undefined, 1),
      [menuPath(2)]: answer,
    });
    const { deps, senateRequests } = setUp(noHouseVotes, { site });
    expect(await runSource(deps, votes)).toEqual(succeeded);
    expect(senateRequests).toEqual([
      memberDataPath,
      menuPath(1),
      menuPath(2),
      filePath(3, 1),
    ]);
    expect(await storedSenate()).toEqual([3]);
    expect(await latestSummary()).toMatchObject({
      senateListed: 1,
      senateFailed: 0,
      senateMenusMissing: ["119-2"],
      senateStoppedBy: null,
    });
  },
);

test.each(unbegunMenus)(
  "%s for the menu of a session with stored votes stops the Senate half",
  async (_name, answer, reason) => {
    await runSource(setUp(noHouseVotes, { site: senateSite([1]) }).deps, votes);
    const site = senateSite([1], { [menuPath(2)]: answer });
    expect(
      await runSource(setUp(manyVotes([7]), { site }).deps, votes),
    ).toEqual(succeeded);
    expect(await latestSummary()).toMatchObject({
      fetched: 1,
      senateListed: null,
      senateStoppedBy: `menu 119-2: ${reason}`,
    });
    expect(await storedSenate()).toEqual([1]);
  },
);

test("a tie-breaking vote is stored on the vote and not counted", async () => {
  const site = senateSite([1, 2]);
  site[filePath(1)] = voteXml(1).replace(
    "<members>",
    "<tie_breaker><by_whom>Vice President of the United States</by_whom><tie_breaker_vote>Yea</tie_breaker_vote></tie_breaker><members>",
  );
  await runSource(setUp(noHouseVotes, { site }).deps, votes);
  const { vote, positions } = await storedVote(1);
  expect(vote).toMatchObject({
    yeas: 1,
    nays: 1,
    tieBreakerBy: "Vice President of the United States",
    tieBreakerCast: "Yea",
  });
  expect(positions).toHaveLength(2);
  expect((await storedVote(2)).vote).toMatchObject({
    tieBreakerBy: null,
    tieBreakerCast: null,
  });
});

test("a malformed menu entry is counted, and the other votes are stored", async () => {
  const site = senateSite([1, 2]);
  site[menuPath(2)] = menuXml([1, 2]).replace("<votes>", "<votes><vote/>");
  await runSource(setUp(noHouseVotes, { site }).deps, votes);
  expect(await storedSenate()).toEqual([1, 2]);
  expect(await latestSummary()).toMatchObject({
    senateListed: 2,
    senateListRejected: 1,
  });
});

test("ten Senate votes that all fail are named as a fault, and the House's are stored", async () => {
  const broken = Object.fromEntries(
    range(1, 10).map((number) => [filePath(number), "<roll_call_vote/>"]),
  );
  const site = senateSite(range(1, 10), broken);
  expect(await runSource(setUp(manyVotes([1]), { site }).deps, votes)).toEqual(
    succeeded,
  );
  expect(await storedRolls()).toEqual([1]);
  expect(await latestSummary()).toMatchObject({
    fetched: 1,
    failed: 0,
    senateFailed: 10,
    senateStoppedBy: "fault",
  });
  // Only the run in which they are new names a fault. They stay counted, and do not keep a
  // new vote out.
  await runSource(setUp(manyVotes([1]), { site }).deps, votes);
  expect(await latestSummary()).toMatchObject({
    senateFailed: 10,
    senateStoppedBy: null,
  });
  const later = senateSite(range(1, 11), broken);
  await runSource(setUp(manyVotes([1]), { site: later }).deps, votes);
  expect(await storedSenate()).toEqual([11]);
});

test("more new Senate failures than good votes are named as a fault, and the good ones are kept", async () => {
  const broken = Object.fromEntries(
    range(1, 10).map((number) => [filePath(number), "<roll_call_vote/>"]),
  );
  const site = senateSite(range(1, 12), broken);
  await runSource(setUp(noHouseVotes, { site }).deps, votes);
  expect(await storedSenate()).toEqual([11, 12]);
  expect(await latestSummary()).toMatchObject({ senateStoppedBy: "fault" });
});

test("five temporary Senate failures in a row stop its half only", async () => {
  const down = Object.fromEntries(
    range(1, 6).map((number) => [filePath(number), status(503)]),
  );
  const { deps, senateRequests } = setUp(manyVotes([1]), {
    site: senateSite(range(1, 6), down),
  });
  await runSource(deps, votes);
  expect(senateRequests).not.toContain(filePath(6));
  expect(await storedRolls()).toEqual([1]);
  expect(await latestSummary()).toMatchObject({
    stoppedBy: null,
    senateStoppedBy: "failures",
  });
});

test("a Senate vote that Postgres rejects is skipped, and the others are stored", async () => {
  const site = senateSite([1, 2]);
  site[filePath(1)] = voteXml(1).replace(
    "<document/>",
    "<document><document_congress>119</document_congress><document_type>S.</document_type><document_number>99999999999</document_number></document>",
  );
  await runSource(setUp(noHouseVotes, { site }).deps, votes);
  expect(await storedSenate()).toEqual([2]);
  expect(await latestSummary()).toMatchObject({
    senateFailedIds: ["119-2-1: not stored (22003)"],
  });
});

const both119 = [
  [119, 1],
  [119, 2],
];

test.each([
  ["2027-01-03T16:59:59Z", both119],
  // The 120th Congress starts at noon in Washington.
  ["2027-01-03T17:00:00Z", [...both119, [120, 1]]],
  ["2027-12-31T23:59:59Z", [...both119, [120, 1]]],
  ["2028-01-01T00:00:00Z", [...both119, [120, 1], [120, 2]]],
])(
  "at %s only sessions that can have begun are asked for",
  async (now, expected) => {
    const unbegun = fixture("house-vote-list.120.1.unbegun.json");
    const { deps, requests, senateRequests } = setUp(
      {
        ...noHouseVotes,
        "/v3/house-vote/120/1": unbegun,
        "/v3/house-vote/120/2": unbegun,
      },
      {
        now: new Date(now),
        // For a new Congress the site gives the newest menu there is.
        site: senateSite([], {
          [menuPath(1, 120)]: menuXml([1]),
          [menuPath(2, 120)]: redirect(notFoundPage),
        }),
      },
    );
    expect(await runSource(deps, votes)).toEqual(succeeded);
    // An empty list costs its one request.
    expect(requests).toEqual(
      expected.map(
        ([congress, session]) => `/v3/house-vote/${congress}/${session}`,
      ),
    );
    expect(senateRequests).toEqual([
      memberDataPath,
      ...expected.map(([congress = 0, session = 0]) =>
        menuPath(session, congress),
      ),
    ]);
    expect(await latestSummary()).toMatchObject({
      listed: 0,
      fetched: 0,
      unchanged: 0,
      ...nothingWrong,
      ...noSenateVotes,
      senateMenusMissing: expected
        .filter(([congress]) => congress === 120)
        .map((key) => key.join("-")),
    });
  },
);

test("at most four Senate files are fetched at once, 250 ms apart", async () => {
  const { deps } = setUp(noHouseVotes, { site: senateSite(range(1, 12)) });
  const waits: number[] = [];
  let open = 0;
  let mostOpen = 0;
  const slowFetch: typeof fetch = async (...args) => {
    open += 1;
    mostOpen = Math.max(mostOpen, open);
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    open -= 1;
    return deps.fetch(...args);
  };
  await runSource(
    {
      ...deps,
      fetch: slowFetch,
      detailConcurrency: undefined,
      delay: async (ms) => {
        waits.push(ms);
      },
    },
    votes,
  );
  expect(mostOpen).toBe(4);
  expect(waits).toEqual(Array(15).fill(250));
  expect(await storedSenate()).toEqual(range(1, 12));
});
