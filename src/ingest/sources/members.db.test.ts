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
type List = { members: ListItem[]; pagination: { next?: string } };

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
  return { ...list, pagination: {} };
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
 * Deps whose client answers from `api` and records the path of each request. A body is sent
 * as JSON with status 200, and a Response is sent as it is.
 */
function setUp(
  api: Record<string, unknown>,
  { now = during120, budget }: { now?: Date; budget?: number } = {},
) {
  const requests: string[] = [];
  const fakeFetch: typeof fetch = async (input) => {
    const { pathname } = new URL(String(input));
    requests.push(pathname);
    const body = api[pathname];
    if (body === undefined) throw new Error(`unexpected request: ${pathname}`);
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

async function latestSummary() {
  const [run] = await db
    .select({ summary: ingestRuns.summary })
    .from(ingestRuns)
    .orderBy(desc(ingestRuns.id))
    .limit(1);
  return run?.summary;
}

const succeeded = { source: "members", status: "succeeded" };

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
    requests: 4,
    stoppedBy: null,
    stoppedAt: null,
    stoppedStatus: null,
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
      pagination: {},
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
    requests: 2,
    stoppedBy: null,
    stoppedAt: null,
    stoppedStatus: null,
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
    requests: 4,
    stoppedBy: null,
    stoppedAt: null,
    stoppedStatus: null,
  });
});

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
    requests: 3,
    stoppedBy: "budget",
    stoppedAt: null,
    stoppedStatus: null,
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
    requests: 3,
    stoppedBy: "deadline",
    stoppedAt: null,
    stoppedStatus: null,
  });
});

test("a transient failure on a detail keeps what was fetched, and the next run fetches the rest", async () => {
  const api = recordedApi();
  const first = setUp({ ...api, [tedford]: new Response("", { status: 503 }) });
  expect(await runSource(first.deps, members)).toEqual(succeeded);
  expect(first.requests).toEqual([list119, list120, hern, tedford]);
  const stored = await storedMembers();
  expect(stored.map((m) => m.detailSyncedUpdateDate)).toEqual([
    "2026-12-29T18:25:59Z",
    null,
  ]);
  expect(await termsOf("H001082")).toHaveLength(2);
  expect(await latestSummary()).toEqual({
    listed: 2,
    fetched: 1,
    requests: 4,
    stoppedBy: "api-error",
    stoppedAt: "T000493",
    stoppedStatus: 503,
  });

  const second = setUp(api);
  expect(await runSource(second.deps, members)).toEqual(succeeded);
  expect(second.requests).toEqual([list119, list120, tedford]);
  expect((await storedMembers())[1]?.detailSyncedUpdateDate).toBe(
    "2026-12-29T08:40:24Z",
  );
  expect(await latestSummary()).toEqual({
    listed: 2,
    fetched: 1,
    requests: 3,
    stoppedBy: null,
    stoppedAt: null,
    stoppedStatus: null,
  });
});

test("a detail that gets no response is recorded without a status", async () => {
  const api: Record<string, unknown> = recordedApi();
  // The fake fetch throws for a path it has no body for.
  delete api[tedford];
  expect(await runSource(setUp(api).deps, members)).toEqual(succeeded);
  expect(await latestSummary()).toMatchObject({
    stoppedBy: "api-error",
    stoppedAt: "T000493",
    stoppedStatus: null,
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

test("a failure on a detail that is not transient fails the run and leaves no rows", async () => {
  const api = {
    ...recordedApi(),
    [tedford]: new Response("", { status: 404 }),
  };
  const result = await runSource(setUp(api).deps, members);
  expect(result.status).toBe("failed");
  expect(result.error).toContain("404");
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

test("an invalid detail fails the run and leaves none of its rows", async () => {
  const api = { ...recordedApi(), [tedford]: { member: {} } };
  const { deps, requests } = setUp(api);
  const result = await runSource(deps, members);
  expect(result.status).toBe("failed");
  expect(result.error).toContain("/member/T000493");
  // The first member's detail had been stored when the second one failed.
  expect(requests).toEqual([list119, list120, hern, tedford]);
  expect(await storedMembers()).toEqual([]);
  expect(await termsOf("H001082")).toEqual([]);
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
    requests: 2,
    stoppedBy: null,
    stoppedAt: null,
    stoppedStatus: null,
  });
});

test("a run may send 500 requests", () => {
  expect(members.requestBudget).toBe(500);
});
