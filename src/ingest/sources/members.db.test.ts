import { readFileSync } from "node:fs";
import { asc, desc, eq } from "drizzle-orm";
import { afterAll, beforeEach, expect, test } from "vitest";
import { createCongressClient } from "../../congress/client";
import { createDb } from "../../db/client";
import {
  ingestRuns,
  memberParties,
  members as membersTable,
  memberTerms,
} from "../../db/schema";
import { type RunDeps, runSource } from "../run";
import type { SourceContext } from "../types";
import { members } from "./members";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

const during119 = new Date("2026-12-30T12:00:00Z");
const during120 = new Date("2027-01-04T12:00:00Z");
const deadline = new Date("2027-01-04T12:20:00Z");
const afterDeadline = new Date("2027-01-04T12:20:01Z");

const list119 = "/v3/member/congress/119";
const list120 = "/v3/member/congress/120";
const hern = "/v3/member/H001082";
const tedford = "/v3/member/T000493";

type Detail = {
  member: {
    bioguideId: string;
    terms: { congress: number; chamber: string }[];
    partyHistory: unknown[];
  };
};
type ListItem = { bioguideId: string; name: string; updateDate: string };
type List = {
  members: ListItem[];
  pagination: { count: number; next?: string };
};

function fixture<T>(name: string): T {
  const file = new URL(
    `../../../test/fixtures/congress/${name}`,
    import.meta.url,
  );
  return JSON.parse(readFileSync(file, "utf8"));
}

/** The two members of the recorded list, H001082 and T000493, as a list of one page. */
function recordedList(): List {
  const list = fixture<List>("member-list.current.limit2.json");
  return { ...list, pagination: { count: list.members.length } };
}

/**
 * Bodies by path, which a test can change between runs. No detail of T000493 is recorded,
 * so it is H001082's under another ID.
 */
function recordedApi() {
  const other = fixture<Detail>("member.H001082.json");
  other.member.bioguideId = "T000493";
  return {
    [list119]: recordedList(),
    [list120]: fixture<List>("member-list.congress120.limit1.json"),
    [hern]: fixture<Detail>("member.H001082.json"),
    [tedford]: other,
  } satisfies Record<string, unknown>;
}

/**
 * A list of members "A000001" and up with a detail for each, in the order they should be
 * fetched. An `answers` entry replaces the detail of the member at that index.
 */
function manyMembers(count: number, answers: Record<number, unknown> = {}) {
  const api: Record<string, unknown> = recordedApi();
  const ids = Array.from(
    { length: count },
    (_, index) => `A${String(index + 1).padStart(6, "0")}`,
  );
  api[list119] = {
    members: ids.map((bioguideId) => ({
      bioguideId,
      name: bioguideId,
      updateDate: "2026-12-01T00:00:00Z",
    })),
    pagination: { count },
  };
  ids.forEach((bioguideId, index) => {
    const detail = fixture<Detail>("member.H001082.json");
    detail.member.bioguideId = bioguideId;
    api[`/v3/member/${bioguideId}`] = answers[index] ?? detail;
  });
  return api;
}

const status = (code: number) => new Response("", { status: code });

/**
 * Deps whose client answers from `api` and records the path of each request. A key with an
 * `offset` answers that page of a list. A body is sent as JSON with status 200, and a
 * Response is sent as it is.
 */
function setUp(
  api: Record<string, unknown>,
  { now = during120, budget }: { now?: Date; budget?: number } = {},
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
    // These tests depend on one request following another.
    detailConcurrency: 1,
  };
  return { deps, requests };
}

async function storedMembers() {
  return db.select().from(membersTable).orderBy(asc(membersTable.bioguideId));
}

async function termsOf(bioguideId: string) {
  return db
    .select()
    .from(memberTerms)
    .where(eq(memberTerms.bioguideId, bioguideId))
    .orderBy(asc(memberTerms.position));
}

async function partiesOf(bioguideId: string) {
  return db
    .select()
    .from(memberParties)
    .where(eq(memberParties.bioguideId, bioguideId))
    .orderBy(asc(memberParties.position));
}

/** The IDs of the members whose detail is stored. */
async function completeIds() {
  const stored = await storedMembers();
  return stored
    .filter((member) => member.detailSyncedUpdateDate !== null)
    .map((member) => member.bioguideId);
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
  source: "members",
  status: "succeeded",
});

beforeEach(async () => {
  await db.execute("truncate table ingest_runs, members cascade");
});

afterAll(close);

test("a first run stores the listed members with their terms and parties", async () => {
  const { deps, requests } = setUp(recordedApi());
  expect(await runSource(deps, members)).toEqual(succeeded);

  expect(requests).toEqual([list119, list120, hern, tedford]);
  expect(await latestSummary()).toEqual({
    listed: 2,
    fetched: 2,
    failed: 0,
    newFailures: 0,
    failedIds: [],
    requests: 4,
    stoppedBy: null,
  });
  const stored = await storedMembers();
  expect(stored.map(({ bioguideId }) => bioguideId)).toEqual([
    "H001082",
    "T000493",
  ]);
  expect(stored[0]).toEqual({
    bioguideId: "H001082",
    invertedOrderName: "Hern, Kevin",
    sourceUrl: "https://bioguide.congress.gov/search/bio/H001082",
    listUpdateDate: "2026-12-29T18:25:59Z",
    detailSyncedUpdateDate: "2026-12-29T18:25:59Z",
    firstName: "Kevin",
    lastName: "Hern",
    directOrderName: "Kevin Hern",
    currentMember: true,
    detailFailedAt: null,
  });
  // The record's first four terms are in Congresses the site does not cover.
  expect(await termsOf("H001082")).toEqual([
    {
      bioguideId: "H001082",
      position: 4,
      congress: 119,
      chamber: "house",
      memberType: "Representative",
      stateCode: "OK",
      district: 1,
      startYear: 2025,
      endYear: 2026,
    },
    {
      bioguideId: "H001082",
      position: 5,
      congress: 119,
      chamber: "senate",
      memberType: "Senator",
      stateCode: "OK",
      district: null,
      startYear: 2026,
      endYear: null,
    },
  ]);
  expect(await partiesOf("H001082")).toEqual([
    {
      bioguideId: "H001082",
      position: 0,
      partyAbbreviation: "R",
      partyName: "Republican",
      startYear: 2018,
    },
  ]);
});

test("a member who changed party has a row for each party and no uncovered terms", async () => {
  const api = {
    ...recordedApi(),
    [list119]: {
      members: [
        {
          bioguideId: "S001191",
          name: "Sinema, Kyrsten",
          updateDate: "2025-01-03T22:05:43Z",
        },
      ],
      pagination: { count: 1 },
    },
    "/v3/member/S001191": fixture<Detail>("member.S001191.json"),
  };
  expect(await runSource(setUp(api).deps, members)).toEqual(succeeded);
  const parties = await partiesOf("S001191");
  expect(parties.map((p) => [p.position, p.partyAbbreviation])).toEqual([
    [0, "D"],
    [1, "I"],
  ]);
  expect(await termsOf("S001191")).toEqual([]);
});

test("a second run with unchanged update dates requests only the lists", async () => {
  const api = recordedApi();
  await runSource(setUp(api).deps, members);
  const before = await storedMembers();

  const { deps, requests } = setUp(api);
  expect(await runSource(deps, members)).toEqual(succeeded);
  expect(requests).toEqual([list119, list120]);
  expect(await latestSummary()).toEqual({
    listed: 2,
    fetched: 0,
    failed: 0,
    newFailures: 0,
    failedIds: [],
    requests: 2,
    stoppedBy: null,
  });
  expect(await storedMembers()).toEqual(before);
  expect(await termsOf("H001082")).toHaveLength(2);
});

test("a member whose update date changed is fetched again and loses a dropped term", async () => {
  const api = recordedApi();
  await runSource(setUp(api).deps, members);

  const updateDate = "2027-01-04T09:00:00Z";
  api[list119].members = api[list119].members.map((member) =>
    member.bioguideId === "H001082"
      ? { ...member, name: "Hern, Kevin R.", updateDate }
      : member,
  );
  api[hern].member.terms = api[hern].member.terms.filter(
    ({ congress, chamber }) => congress !== 119 || chamber === "Senate",
  );
  const { deps, requests } = setUp(api);
  expect(await runSource(deps, members)).toEqual(succeeded);

  expect(requests).toEqual([list119, list120, hern]);
  expect((await storedMembers())[0]).toMatchObject({
    invertedOrderName: "Hern, Kevin R.",
    listUpdateDate: updateDate,
    detailSyncedUpdateDate: updateDate,
  });
  const terms = await termsOf("H001082");
  expect(terms.map(({ chamber }) => chamber)).toEqual(["senate"]);
  expect(await termsOf("T000493")).toHaveLength(2);
});

test("a member listed under both Congresses is stored and fetched once", async () => {
  const api = { ...recordedApi(), [list120]: recordedList() };
  const { deps, requests } = setUp(api);
  expect(await runSource(deps, members)).toEqual(succeeded);
  expect(requests).toEqual([list119, list120, hern, tedford]);
  expect(await storedMembers()).toHaveLength(2);
  expect(await latestSummary()).toEqual({
    listed: 2,
    fetched: 2,
    failed: 0,
    newFailures: 0,
    failedIds: [],
    requests: 4,
    stoppedBy: null,
  });
});

/**
 * Four members, with the list of `path` in two pages: the second member is on both, and the
 * fourth on none.
 */
function overlappingPages(path: string, count: number) {
  const api = manyMembers(4);
  const { members: all } = api[list119] as List;
  const secondPage = `${path}?offset=250`;
  api[path] = {
    members: all.slice(0, 2),
    pagination: { count, next: `https://api.congress.gov${secondPage}` },
  };
  api[secondPage] = { members: all.slice(1, 3), pagination: { count } };
  return api;
}

test("a list with fewer different members than its count fails the run, and none of them is stored", async () => {
  const { deps, requests } = setUp(overlappingPages(list119, 4));
  expect(await runSource(deps, members)).toEqual({
    source: "members",
    status: "failed",
    error: "members: the list /member/congress/119 has 3 of its 4 members",
    summary: expect.objectContaining({ listed: 0, fetched: 0 }),
  });
  expect(requests).toEqual([list119, `${list119}?offset=250`, list120]);
  expect(await storedMembers()).toEqual([]);
});

test("a list without a count is not used, and the other Congress's members are stored", async () => {
  const next = `https://api.congress.gov${list120}?offset=250`;
  const { members: unused } = manyMembers(1)[list119] as List;
  const api = {
    ...recordedApi(),
    [list120]: { members: unused, pagination: { next } },
  };
  const { deps, requests } = setUp(api);
  expect(await runSource(deps, members)).toEqual({
    source: "members",
    status: "failed",
    error:
      "members: the list /member/congress/120 gave no count of its members",
    summary: expect.objectContaining({ listed: 2, fetched: 2 }),
  });
  expect(requests).toEqual([list119, list120, hern, tedford]);
  expect(await completeIds()).toEqual(["H001082", "T000493"]);
});

test("a short list leaves the other Congress's members and those waiting for a detail to be stored", async () => {
  // The first list has all four, which must not hide that the second is short.
  const api = overlappingPages(list120, 4);
  await insertPending("H001082", null);
  const { deps, requests } = setUp(api);
  expect(await runSource(deps, members)).toEqual({
    source: "members",
    status: "failed",
    error: "members: the list /member/congress/120 has 3 of its 4 members",
    summary: expect.objectContaining({ listed: 4, fetched: 5 }),
  });
  expect(await completeIds()).toEqual([
    "A000001",
    "A000002",
    "A000003",
    "A000004",
    "H001082",
  ]);
  expect(requests.at(-1)).toBe(hern);
  // The list did not show this member, so the next one that does is compared with this date.
  expect((await storedMembers()).at(-1)).toMatchObject({
    listUpdateDate: "2026-11-01T00:00:00Z",
    detailSyncedUpdateDate: "2026-11-01T00:00:00Z",
  });
});

test.each([3, 2])(
  "three different members on overlapping pages with a count of %i are stored",
  async (count) => {
    const { deps } = setUp(overlappingPages(list119, count));
    expect(await runSource(deps, members)).toEqual(succeeded);
    expect(await completeIds()).toEqual(["A000001", "A000002", "A000003"]);
  },
);

test("a run that uses up its budget keeps what it fetched, and the next run fetches the rest", async () => {
  const api = recordedApi();
  // Two lists and one detail.
  const first = setUp(api, { budget: 3 });
  expect(await runSource(first.deps, members)).toEqual(succeeded);
  expect(first.requests).toEqual([list119, list120, hern]);
  const stored = await storedMembers();
  expect(stored.map((m) => m.detailSyncedUpdateDate)).toEqual([
    "2026-12-29T18:25:59Z",
    null,
  ]);
  expect(await termsOf("H001082")).toHaveLength(2);
  expect(await termsOf("T000493")).toEqual([]);
  expect(await latestSummary()).toEqual({
    listed: 2,
    fetched: 1,
    failed: 0,
    newFailures: 0,
    failedIds: [],
    requests: 3,
    stoppedBy: "budget",
  });

  const second = setUp(api, { budget: 3 });
  expect(await runSource(second.deps, members)).toEqual(succeeded);
  expect(second.requests).toEqual([list119, list120, tedford]);
  expect((await storedMembers())[1]?.detailSyncedUpdateDate).toBe(
    "2026-12-29T08:40:24Z",
  );
});

test("a run that reaches the deadline stops fetching details and succeeds", async () => {
  const { deps, requests } = setUp(recordedApi());
  // The deadline passes while the first detail is being fetched.
  const clock = () => (requests.includes(hern) ? afterDeadline : during120);
  expect(await runSource({ ...deps, clock }, members)).toEqual(succeeded);
  expect(requests).toEqual([list119, list120, hern]);
  const stored = await storedMembers();
  expect(stored.map((m) => m.detailSyncedUpdateDate)).toEqual([
    "2026-12-29T18:25:59Z",
    null,
  ]);
  expect(await latestSummary()).toEqual({
    listed: 2,
    fetched: 1,
    failed: 0,
    newFailures: 0,
    failedIds: [],
    requests: 3,
    stoppedBy: "deadline",
  });
});

test("a member waiting for a detail who has left the lists is not requested", async () => {
  await db.insert(membersTable).values({
    bioguideId: "A000001",
    invertedOrderName: "Left, Member",
    sourceUrl: "https://bioguide.congress.gov/search/bio/A000001",
    listUpdateDate: "2026-12-01T00:00:00Z",
  });
  const api = {
    ...recordedApi(),
    "/v3/member/A000001": new Response("", { status: 404 }),
  };
  const { deps, requests } = setUp(api);
  expect(await runSource(deps, members)).toEqual(succeeded);
  expect(requests).toEqual([list119, list120, hern, tedford]);
  expect((await storedMembers())[0]).toMatchObject({
    bioguideId: "A000001",
    detailSyncedUpdateDate: null,
  });
});

test("a member whose detail fails is skipped, and the next run asks for it again", async () => {
  const bad = manyMembers(4, { 0: status(404), 2: { member: {} } });
  const first = setUp(bad);
  const result = await runSource(first.deps, members);
  const summary = {
    listed: 4,
    fetched: 2,
    failed: 2,
    newFailures: 2,
    failedIds: ["A000001: 404", "A000003: invalid"],
    requests: 6,
    stoppedBy: null,
  };
  expect(result).toEqual({ source: "members", status: "succeeded", summary });
  expect(await latestSummary()).toEqual(summary);
  expect(await storedMembers()).toHaveLength(4);
  expect(await completeIds()).toEqual(["A000002", "A000004"]);
  const marks = (await storedMembers()).map((member) => member.detailFailedAt);
  expect(marks).toEqual([during120, null, during120, null]);
  expect(await termsOf("A000001")).toEqual([]);

  const second = setUp(manyMembers(4));
  expect(await runSource(second.deps, members)).toEqual(succeeded);
  expect(second.requests).toEqual([
    list119,
    list120,
    "/v3/member/A000001",
    "/v3/member/A000003",
  ]);
  const stored = await storedMembers();
  expect(await completeIds()).toHaveLength(4);
  // A stored detail clears the mark.
  expect(stored.map((member) => member.detailFailedAt)).toEqual([
    null,
    null,
    null,
    null,
  ]);
});

test("a member whose new detail fails keeps the detail stored before", async () => {
  const api = recordedApi();
  await runSource(setUp(api).deps, members);
  const [before] = await storedMembers();

  const updateDate = "2027-01-04T09:00:00Z";
  for (const member of api[list119].members) {
    if (member.bioguideId === "H001082") member.updateDate = updateDate;
  }
  const { deps } = setUp({ ...api, [hern]: status(404) });
  expect(await runSource(deps, members)).toEqual(succeeded);
  expect((await storedMembers())[0]).toEqual({
    ...before,
    listUpdateDate: updateDate,
    detailFailedAt: during120,
  });
  expect(await termsOf("H001082")).toHaveLength(2);
});

test("a server error or a lost connection on one detail does not stop the members after it", async () => {
  const api = manyMembers(4, { 0: status(500) });
  // The fake fetch throws for a path it has no body for.
  delete api["/v3/member/A000002"];
  expect(await runSource(setUp(api).deps, members)).toEqual(succeeded);
  expect(await completeIds()).toEqual(["A000003", "A000004"]);
  expect(await latestSummary()).toMatchObject({
    failed: 2,
    failedIds: ["A000001: 500", "A000002: no response"],
    stoppedBy: null,
  });
});

test("five failures in a row stop the run, which keeps what it fetched before them", async () => {
  const down = status(500);
  const api = manyMembers(7, { 1: down, 2: down, 3: down, 4: down, 5: down });
  const { deps, requests } = setUp(api);
  expect(await runSource(deps, members)).toEqual(succeeded);
  expect(requests.at(-1)).toBe("/v3/member/A000006");
  expect(await completeIds()).toEqual(["A000001"]);
  expect(await latestSummary()).toMatchObject({
    fetched: 1,
    failed: 5,
    stoppedBy: "failures",
  });
});

test("records that are missing or invalid do not stop the run, however many there are", async () => {
  const invalid = { member: {} };
  const api = manyMembers(6, {
    0: status(404),
    1: invalid,
    2: status(404),
    3: invalid,
    4: invalid,
  });
  expect(await runSource(setUp(api).deps, members)).toEqual(succeeded);
  expect(await completeIds()).toEqual(["A000006"]);
  expect(await latestSummary()).toMatchObject({ failed: 5, stoppedBy: null });
});

test("a missing record between temporary failures does not start the count again", async () => {
  const down = status(503);
  const api = manyMembers(7, {
    0: down,
    1: down,
    2: status(404),
    3: down,
    4: down,
    5: down,
  });
  const { deps, requests } = setUp(api);
  expect(await runSource(deps, members)).toEqual(succeeded);
  expect(requests.at(-1)).toBe("/v3/member/A000006");
  expect(await latestSummary()).toMatchObject({
    failed: 6,
    stoppedBy: "failures",
  });
});

test("a success between failures starts the count again", async () => {
  const down = status(500);
  const api = manyMembers(7, { 0: down, 2: down, 3: down, 4: down, 5: down });
  expect(await runSource(setUp(api).deps, members)).toEqual(succeeded);
  expect(await completeIds()).toEqual(["A000002", "A000007"]);
  expect(await latestSummary()).toMatchObject({ failed: 5, stoppedBy: null });
});

test("the summary names the first ten failed members", async () => {
  const answers: Record<number, unknown> = {};
  // Every second member fails, so the failures neither stop the run nor fail it.
  for (let index = 1; index < 23; index += 2) answers[index] = status(500);
  const { deps } = setUp(manyMembers(23, answers));
  expect(await runSource(deps, members)).toEqual(succeeded);
  const summary = await latestSummary();
  expect(summary?.failed).toBe(11);
  expect(summary?.failedIds).toHaveLength(10);
});

/** `bad` members with an invalid detail, then `good` ones. */
function invalidThenGood(bad: number, good: number) {
  const answers = Object.fromEntries(
    Array.from({ length: bad }, (_, index) => [index, { member: {} }]),
  );
  return manyMembers(bad + good, answers);
}

test("a run in which most details fail is failed and stores nothing", async () => {
  const result = await runSource(setUp(invalidThenGood(10, 9)).deps, members);
  expect(result).toEqual({
    source: "members",
    status: "failed",
    error:
      "members: 10 members failed for the first time and 9 details had no fault (A000001: invalid, A000002: invalid, A000003: invalid, ...)",
  });
  expect(await storedMembers()).toEqual([]);
});

test.each([
  [9, 0],
  [10, 10],
])("a run with %i failed details and %i stored succeeds", async (bad, good) => {
  const { deps } = setUp(invalidThenGood(bad, good));
  expect(await runSource(deps, members)).toEqual(succeeded);
  expect(await latestSummary()).toMatchObject({ failed: bad, fetched: good });
  expect(await storedMembers()).toHaveLength(bad + good);
});

/** A stored member whose detail has not been fetched. */
async function insertPending(bioguideId: string, detailFailedAt: Date | null) {
  await db.insert(membersTable).values({
    bioguideId,
    invertedOrderName: bioguideId,
    sourceUrl: `https://bioguide.congress.gov/search/bio/${bioguideId}`,
    listUpdateDate: "2026-11-01T00:00:00Z",
    detailFailedAt,
  });
}

test("members that failed before come last, oldest failure first, and the rest newest first", async () => {
  await insertPending("A000001", new Date("2027-01-03T12:00:00Z"));
  await insertPending("A000002", new Date("2027-01-02T12:00:00Z"));
  const api = manyMembers(4);
  const dates = ["2027-01-04", "2027-01-03", "2026-12-01", "2026-12-02"];
  (api[list119] as List).members.forEach((member, index) => {
    member.updateDate = `${dates[index]}T00:00:00Z`;
  });
  const { deps, requests } = setUp(api);
  expect(await runSource(deps, members)).toEqual(succeeded);
  expect(requests.slice(2)).toEqual([
    "/v3/member/A000004",
    "/v3/member/A000003",
    "/v3/member/A000002",
    "/v3/member/A000001",
  ]);
});

test("members that always fail do not keep a new one from being fetched", async () => {
  const down = status(500);
  const answers = { 0: down, 1: down, 2: down, 3: down, 4: down };
  await runSource(setUp(manyMembers(5, answers)).deps, members);

  // The sixth member is the oldest change, so only its clean record puts it first.
  const api = manyMembers(6, answers);
  const added = (api[list119] as List).members.at(-1);
  if (added) added.updateDate = "2026-11-01T00:00:00Z";
  expect(await runSource(setUp(api).deps, members)).toEqual(succeeded);
  expect(await completeIds()).toEqual(["A000006"]);
  expect(await latestSummary()).toMatchObject({
    failed: 5,
    newFailures: 0,
    stoppedBy: "failures",
  });
});

test("ten members that failed before do not fail a run", async () => {
  const api = invalidThenGood(10, 10);
  await runSource(setUp(api).deps, members);

  const listed = (api[list119] as List).members;
  for (const member of listed) member.name = "New, Name";
  expect(await runSource(setUp(api).deps, members)).toEqual(succeeded);
  expect(await latestSummary()).toMatchObject({
    fetched: 0,
    failed: 10,
    newFailures: 0,
  });
  const names = (await storedMembers()).map((m) => m.invertedOrderName);
  expect(names).toEqual(Array(20).fill("New, Name"));
});

test("a detail for another member is skipped", async () => {
  const api = recordedApi();
  api[tedford] = api[hern];
  expect(await runSource(setUp(api).deps, members)).toEqual(succeeded);
  expect(await completeIds()).toEqual(["H001082"]);
  expect(await termsOf("T000493")).toEqual([]);
  expect(await latestSummary()).toMatchObject({
    failedIds: ["T000493: mismatch"],
  });
});

test("an unsafe ID in a list fails the run before any detail is requested", async () => {
  const api = recordedApi();
  for (const member of api[list119].members) {
    if (member.bioguideId === "T000493") member.bioguideId = "A000001?x";
  }
  const { deps, requests } = setUp(api);
  expect((await runSource(deps, members)).status).toBe("failed");
  expect(requests).toEqual([list119]);
  expect(await storedMembers()).toEqual([]);
});

test("a database error that no bad value explains fails the run", async () => {
  const { deps } = setUp(recordedApi());
  const undo = new Error("undo the rename");
  let outcome: unknown;
  await db
    .transaction(async (tx) => {
      // Without this table no member can be stored.
      await tx.execute("alter table member_parties rename to renamed_parties");
      const ctx: SourceContext = {
        db,
        tx,
        now: during120,
        since: null,
        fetch: deps.fetch,
        congress: deps.createCongressClient(10),
        clock: deps.clock,
        deadline,
      };
      outcome = await members.run(ctx).catch((error: unknown) => error);
      // Always thrown, so the rename is never committed, whatever the source did.
      throw undo;
    })
    .catch((error: unknown) => {
      if (error !== undo) throw error;
    });
  expect(outcome).toMatchObject({ cause: { code: "42P01" } });
});

test("no table is locked while a request is in flight", async () => {
  const { deps } = setUp(recordedApi());
  const lockErrors: unknown[] = [];
  let requests = 0;
  const client = deps.createCongressClient(10);
  // Runs on another connection, because the source's transaction holds its own.
  const lockTables = async () => {
    requests += 1;
    try {
      await db.transaction((tx) =>
        tx.execute(
          "lock table members, member_terms, member_parties, ingest_runs in access exclusive mode nowait",
        ),
      );
    } catch (error) {
      lockErrors.push(error);
    }
  };
  const locking: RunDeps = {
    ...deps,
    createCongressClient: () => ({
      get: async (...args) => {
        await lockTables();
        return client.get(...args);
      },
      getAll: async (...args) => {
        await lockTables();
        return client.getAll(...args);
      },
      getList: async (...args) => {
        await lockTables();
        return client.getList(...args);
      },
      get remaining() {
        return client.remaining;
      },
    }),
  };
  expect(await runSource(locking, members)).toEqual(succeeded);
  expect(requests).toBe(4);
  expect(lockErrors).toEqual([]);
});

test("a detail that Postgres rejects is skipped, and the other members are stored", async () => {
  const api = recordedApi();
  await runSource(setUp(api).deps, members);
  const termsBefore = await termsOf("H001082");

  const updateDate = "2027-01-04T09:00:00Z";
  for (const member of api[list119].members) member.updateDate = updateDate;
  // Postgres text cannot hold NUL. The parties are written after the terms, so the terms
  // written for this member have to be rolled back.
  api[hern].member.terms = [];
  api[hern].member.partyHistory = [
    { partyAbbreviation: "R", partyName: "\u0000", startYear: 2018 },
  ];
  const { deps, requests } = setUp(api);
  expect(await runSource(deps, members)).toEqual(succeeded);

  // The rejected member is stored first, so the transaction has to survive the error.
  expect(requests).toEqual([list119, list120, hern, tedford]);
  expect(await latestSummary()).toEqual({
    listed: 2,
    fetched: 1,
    failed: 1,
    newFailures: 1,
    failedIds: ["H001082: not stored (22021)"],
    requests: 4,
    stoppedBy: null,
  });
  const stored = await storedMembers();
  expect(
    stored.map((m) => [m.listUpdateDate, m.detailSyncedUpdateDate]),
  ).toEqual([
    [updateDate, "2026-12-29T18:25:59Z"],
    [updateDate, updateDate],
  ]);
  expect(await termsOf("H001082")).toEqual(termsBefore);
});

test("a number too large for its column is reported by its code", async () => {
  const api = recordedApi();
  api[tedford].member.partyHistory = [
    {
      partyAbbreviation: "R",
      partyName: "Republican",
      startYear: 3_000_000_000,
    },
  ];
  expect(await runSource(setUp(api).deps, members)).toEqual(succeeded);
  expect(await latestSummary()).toMatchObject({
    fetched: 1,
    failedIds: ["T000493: not stored (22003)"],
  });
});

test("a list that Postgres rejects fails the run and stores no member", async () => {
  const api = recordedApi();
  for (const member of api[list119].members) {
    if (member.bioguideId === "T000493") member.name = "\u0000";
  }
  const result = await runSource(setUp(api).deps, members);
  expect(result.status).toBe("failed");
  expect(await storedMembers()).toEqual([]);
});

test("a transient failure on a list fails the run", async () => {
  const api = {
    ...recordedApi(),
    [list120]: new Response("", { status: 503 }),
  };
  const result = await runSource(setUp(api).deps, members);
  expect(result.status).toBe("failed");
  expect(result.error).toContain("503");
  expect(await storedMembers()).toEqual([]);
});

test("a Congress that has not started is not requested", async () => {
  const { deps, requests } = setUp(recordedApi(), { now: during119 });
  expect(await runSource(deps, members)).toEqual(succeeded);
  expect(requests).toEqual([list119, hern, tedford]);
});

test("a run in which every list is empty succeeds", async () => {
  const api = recordedApi();
  const { deps } = setUp({ ...api, [list119]: api[list120] });
  expect(await runSource(deps, members)).toEqual(succeeded);
  expect(await latestSummary()).toEqual({
    listed: 0,
    fetched: 0,
    failed: 0,
    newFailures: 0,
    failedIds: [],
    requests: 2,
    stoppedBy: null,
  });
});

test("a run may send 500 requests", () => {
  expect(members.requestBudget).toBe(500);
});

test("an outage records five failures at the normal concurrency and keeps the list", async () => {
  const down = Array.from({ length: 40 }, (_, index) => [index, status(503)]);
  const { deps } = setUp(manyMembers(40, Object.fromEntries(down)));
  const run = { ...deps, detailConcurrency: undefined };
  expect(await runSource(run, members)).toEqual(succeeded);
  expect(await latestSummary()).toMatchObject({
    listed: 40,
    fetched: 0,
    failed: 5,
    newFailures: 5,
    failedIds: [1, 2, 3, 4, 5].map((number) => `A00000${number}: 503`),
    stoppedBy: "failures",
  });
  const marks = (await storedMembers()).map((member) => member.detailFailedAt);
  expect(marks).toEqual([...Array(5).fill(during120), ...Array(35).fill(null)]);
});
