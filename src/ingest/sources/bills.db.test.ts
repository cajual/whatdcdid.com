import { readFileSync } from "node:fs";
import { asc, desc, eq, type SQL } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";
import { MILESTONES_VERSION } from "../../congress/bill-stage";
import { createCongressClient } from "../../congress/client";
import { createDb } from "../../db/client";
import {
  billActions,
  billCosponsors,
  billCostEstimates,
  billSummaries,
  bills as billsTable,
  ingestRuns,
  members as membersTable,
} from "../../db/schema";
import { displayStage } from "../../lib/stages";
import { type RunDeps, runSource } from "../run";
import type { SourceContext, Tx } from "../types";
import { bills } from "./bills";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

const during119 = new Date("2026-12-30T12:00:00Z");
const during120 = new Date("2027-01-04T12:00:00Z");
const deadline = new Date("2027-01-04T12:20:00Z");
const afterDeadline = new Date("2027-01-04T12:20:01Z");

const list119 = "/v3/bill/119";
const list120 = "/v3/bill/120";
const pathOf = (number: number) => `/v3/bill/119/hr/${number}`;

type Api = Record<string, unknown>;
type Action = {
  actionDate: string;
  text: string;
  type: string;
  actionCode?: string;
  sourceSystem?: { code?: number; name: string };
};
type Cosponsor = {
  bioguideId: string;
  sponsorshipDate: string;
  isOriginalCosponsor: boolean;
  sponsorshipWithdrawnDate?: string;
};
type Detail = {
  bill: {
    updateDate: string;
    sponsors: { bioguideId: string }[];
    actions?: { count: number };
    cosponsors?: { count: number; countIncludingWithdrawnCosponsors: number };
    summaries?: { count: number };
    cboCostEstimates?: ReturnType<typeof costEstimate>[];
  };
};
type List = { bills: unknown[]; pagination: { count: number; next?: string } };

function fixture<T>(name: string): T {
  const file = new URL(
    `../../../test/fixtures/congress/${name}`,
    import.meta.url,
  );
  return JSON.parse(readFileSync(file, "utf8"));
}

const referred: Action = {
  actionDate: "2025-01-04",
  text: "Referred to the House Committee on Ways and Means.",
  type: "IntroReferral",
  actionCode: "H11100",
  sourceSystem: { code: 2, name: "House floor actions" },
};
const introduced: Action = {
  actionDate: "2025-01-03",
  text: "Introduced in House",
  type: "IntroReferral",
  actionCode: "Intro-H",
  sourceSystem: { code: 9, name: "Library of Congress" },
};

function cosponsor(bioguideId: string): Cosponsor {
  return {
    bioguideId,
    sponsorshipDate: "2025-01-09",
    isOriginalCosponsor: false,
  };
}

/** The Budget Office's publication `id`, as a detail lists it. */
function costEstimate(id: number) {
  return {
    title: `Estimate ${id}`,
    description: "As introduced on January 3, 2025",
    pubDate: "2025-02-03T17:00:00Z",
    url: `https://www.cbo.gov/publication/${id}`,
  };
}

/** The entry of H.R. `number` in the list. */
function listed(number: number, updateDate = "2026-12-01") {
  return {
    congress: 119,
    type: "HR",
    number: String(number),
    title: `Bill ${number}`,
    originChamber: "House",
    introducedDate: "2025-01-03",
    latestAction: { actionDate: "2025-01-04", text: referred.text },
    updateDate,
  };
}

/** A page of the list. Only the count of the first page is read. */
function page(items: unknown[], next?: string, count = items.length): List {
  return {
    bills: items,
    pagination: {
      count,
      ...(next === undefined
        ? {}
        : { next: `https://api.congress.gov${next}` }),
    },
  };
}

/** Adds the answers for H.R. `number`, which takes four requests. */
function addBill(
  api: Api,
  number: number,
  {
    actions = [referred, introduced],
    cosponsors = [cosponsor("A000002")],
    updateDate = "2026-12-01T08:00:00Z",
  }: {
    actions?: Action[];
    cosponsors?: Cosponsor[];
    updateDate?: string;
  } = {},
): Detail {
  const path = pathOf(number);
  const detail = {
    bill: {
      ...listed(number, updateDate),
      sponsors: [{ bioguideId: "A000001" }],
      policyArea: { name: "Taxation" },
      legislationUrl: `https://www.congress.gov/bill/119th-congress/house-bill/${number}`,
      actions: { count: actions.length },
      cosponsors: {
        count: cosponsors.length,
        countIncludingWithdrawnCosponsors: cosponsors.length,
      },
      summaries: { count: 1 },
    },
  };
  api[path] = detail;
  api[`${path}/actions`] = { actions, pagination: {} };
  api[`${path}/cosponsors`] = { cosponsors, pagination: {} };
  api[`${path}/summaries`] = {
    summaries: [
      {
        versionCode: "00",
        actionDate: "2025-01-03",
        actionDesc: "Introduced in House",
        text: `<p>Summary of ${number}</p>`,
        updateDate: "2025-02-05T15:31:46Z",
      },
    ],
    pagination: {},
  };
  return detail;
}

/**
 * H.R. 1 to `count`, in the order they should be fetched. An `answers` entry replaces the
 * detail of the bill with that number.
 */
function manyBills(count: number, answers: Record<number, unknown> = {}): Api {
  const numbers = Array.from({ length: count }, (_, index) => index + 1);
  const api: Api = {
    [list119]: page(numbers.map((number) => listed(number))),
    [list120]: fixture<List>("bill-list.120.limit1.json"),
  };
  for (const number of numbers) {
    addBill(api, number);
    if (number in answers) api[pathOf(number)] = answers[number];
  }
  return api;
}

const status = (code: number) => new Response("", { status: code });
const invalid = { bill: {} };

/**
 * Deps whose client answers from `api` and records the path of each request. A key with an
 * `offset` answers that page of a list. A body is sent as JSON with status 200, and a
 * Response is sent as it is.
 */
function setUp(
  api: Api,
  {
    now = during119,
    budget,
    hold,
  }: {
    now?: Date;
    budget?: number | undefined;
    /** Delays the answer to a request until its promise resolves. */
    hold?: (key: string) => Promise<void>;
  } = {},
) {
  const requests: string[] = [];
  const urls: URL[] = [];
  const fakeFetch: typeof fetch = async (input) => {
    const url = new URL(String(input));
    const offset = url.searchParams.get("offset");
    const key = url.pathname + (offset === null ? "" : `?offset=${offset}`);
    requests.push(key);
    urls.push(url);
    await hold?.(key);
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
    // Most tests depend on one request following another.
    detailConcurrency: 1,
  };
  return { deps, requests, urls };
}

/** The requests for bill details, as bill numbers in the order they were made. */
function detailsIn(requests: string[]): number[] {
  return requests.flatMap((path) => {
    const number = /^\/v3\/bill\/119\/hr\/(\d+)$/.exec(path)?.[1];
    return number === undefined ? [] : [Number(number)];
  });
}

async function storedBills() {
  return db
    .select()
    .from(billsTable)
    .orderBy(
      asc(billsTable.congress),
      asc(billsTable.type),
      asc(billsTable.number),
    );
}

async function storedBill(number: number) {
  const bill = (await storedBills()).find((row) => row.number === number);
  if (!bill) throw new Error(`H.R. ${number} is not stored`);
  return bill;
}

/** The rows that hang off a bill, each list in order. */
async function rowsOf(number: number) {
  const { id } = await storedBill(number);
  return {
    actions: await db
      .select()
      .from(billActions)
      .where(eq(billActions.billId, id))
      .orderBy(asc(billActions.position)),
    cosponsors: await db
      .select()
      .from(billCosponsors)
      .where(eq(billCosponsors.billId, id))
      .orderBy(asc(billCosponsors.position)),
    summaries: await db
      .select()
      .from(billSummaries)
      .where(eq(billSummaries.billId, id))
      .orderBy(asc(billSummaries.position)),
    costEstimates: await db
      .select()
      .from(billCostEstimates)
      .where(eq(billCostEstimates.billId, id))
      .orderBy(asc(billCostEstimates.position)),
  };
}

const noMilestones = {
  passedHouseOn: null,
  passedSenateOn: null,
  becameLawOn: null,
  failedHouseOn: null,
  failedSenateOn: null,
  milestonesVersion: null,
};

const noRows = {
  actions: [],
  cosponsors: [],
  summaries: [],
  costEstimates: [],
};

/** The numbers of the bills whose detail is stored and up to date. */
async function completeNumbers() {
  return (await storedBills())
    .filter((bill) => bill.detailVersion !== null && !bill.needsDetail)
    .map((bill) => bill.number);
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
  source: "bills",
  status: "succeeded",
});

beforeEach(async () => {
  await db.execute("truncate table ingest_runs, members, bills cascade");
  // A000375 sponsored H.R. 1 and J000294 holds the reserved numbers, in the fixtures.
  await db.insert(membersTable).values(
    ["A000001", "A000002", "A000375", "J000294"].map((bioguideId) => ({
      bioguideId,
      invertedOrderName: bioguideId,
      sourceUrl: `https://bioguide.congress.gov/search/bio/${bioguideId}`,
      listUpdateDate: "2026-12-01T00:00:00Z",
    })),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(close);

test("a first run stores every listed bill in full", async () => {
  const api = manyBills(3);
  // H.R. 1 is the recorded law. It has no cosponsors, so they must not be requested.
  api[pathOf(1)] = fixture("bill.119.hr.1.json");
  const actions = fixture<{ actions: Action[] }>("bill.119.hr.1.actions.json");
  api[`${pathOf(1)}/actions`] = { ...actions, pagination: {} };
  api[`${pathOf(1)}/summaries`] = fixture("bill.119.hr.1.summaries.json");
  delete api[`${pathOf(1)}/cosponsors`];
  const { deps, requests, urls } = setUp(api);
  expect(await runSource(deps, bills)).toEqual(succeeded);

  expect(requests).toEqual([
    list119,
    pathOf(1),
    `${pathOf(1)}/actions`,
    `${pathOf(1)}/summaries`,
    ...[2, 3].flatMap((number) => [
      pathOf(number),
      `${pathOf(number)}/actions`,
      `${pathOf(number)}/cosponsors`,
      `${pathOf(number)}/summaries`,
    ]),
  ]);
  expect(urls[0]?.searchParams.has("fromDateTime")).toBe(false);
  expect(urls[0]?.searchParams.has("sort")).toBe(false);
  expect(await latestSummary()).toEqual({
    listed: 3,
    fetched: 3,
    unchanged: 0,
    failed: 0,
    newFailures: 0,
    failedIds: [],
    droppedEstimates: 0,
    droppedEstimateIds: [],
    pending: 0,
    requests: 12,
    stoppedBy: null,
  });

  expect(await storedBill(1)).toMatchObject({
    sponsorBioguideId: "A000375",
    laws: [{ type: "Public Law", number: "119-21" }],
    stage: "law",
    passedHouseOn: "2025-05-22",
    passedSenateOn: "2025-07-01",
    becameLawOn: "2025-07-04",
    failedHouseOn: null,
    failedSenateOn: null,
    milestonesVersion: MILESTONES_VERSION,
    sourceUrl: "https://www.congress.gov/bill/119th-congress/house-bill/1",
  });
  const law = await rowsOf(1);
  expect(law.actions.map(({ text }) => text)).toEqual(
    actions.actions.map(({ text }) => text),
  );
  expect(law.summaries).toHaveLength(5);
  expect(law.costEstimates).toHaveLength(9);
  expect(law.costEstimates[8]).toMatchObject({
    position: 8,
    description: "Public Law 119-21 as enacted on July 4, 2025",
    publishedAt: new Date("2025-07-21T18:29:00Z"),
    url: "https://www.cbo.gov/publication/61570",
  });

  const second = await storedBill(2);
  expect(second).toEqual({
    id: expect.any(Number),
    congress: 119,
    type: "hr",
    number: 2,
    title: "Bill 2",
    originChamber: "house",
    introducedDate: "2025-01-03",
    latestActionDate: "2025-01-04",
    latestActionText: referred.text,
    listUpdateDate: "2026-12-01",
    sponsorBioguideId: "A000001",
    policyArea: "Taxation",
    laws: [],
    stage: "in-committee",
    sourceUrl: "https://www.congress.gov/bill/119th-congress/house-bill/2",
    needsDetail: false,
    detailVersion: expect.any(String),
    detailFailedAt: null,
    ...noMilestones,
    milestonesVersion: MILESTONES_VERSION,
    newerDetailSeen: false,
    costEstimatesLoaded: true,
  });
  expect(await rowsOf(2)).toEqual({
    actions: [
      {
        billId: second.id,
        position: 0,
        actionDate: "2025-01-04",
        actionTime: null,
        text: referred.text,
        type: "IntroReferral",
        actionCode: "H11100",
        sourceSystemCode: 2,
        sourceSystemName: "House floor actions",
        recordedVotes: [],
      },
      expect.objectContaining({ position: 1, text: "Introduced in House" }),
    ],
    cosponsors: [
      {
        billId: second.id,
        position: 0,
        bioguideId: "A000002",
        sponsorshipDate: "2025-01-09",
        isOriginalCosponsor: false,
        withdrawnDate: null,
      },
    ],
    summaries: [
      {
        billId: second.id,
        position: 0,
        versionCode: "00",
        actionDate: "2025-01-03",
        actionDesc: "Introduced in House",
        textHtml: "<p>Summary of 2</p>",
        updateDate: "2025-02-05T15:31:46Z",
      },
    ],
    costEstimates: [],
  });
});

test("a run with nothing changed asks only for the lists, from an hour before the last success", async () => {
  const api = manyBills(1);
  const later = new Date("2027-01-05T12:00:00Z");
  const first = setUp(api, { now: new Date("2027-01-05T10:30:00.123Z") });
  await runSource({ ...first.deps, deadline: later }, bills);
  const before = await storedBills();

  api[list119] = page([]);
  const { deps, requests, urls } = setUp(api, {
    now: new Date("2027-01-05T11:00:00Z"),
  });
  expect(await runSource({ ...deps, deadline: later }, bills)).toEqual(
    succeeded,
  );
  expect(requests).toEqual([list119, list120]);
  expect(urls.map((url) => url.searchParams.get("fromDateTime"))).toEqual([
    "2027-01-05T09:30:00Z",
    "2027-01-05T09:30:00Z",
  ]);
  expect(await storedBills()).toEqual(before);
  expect(await latestSummary()).toMatchObject({
    listed: 0,
    fetched: 0,
    pending: 0,
  });
});

test("a bill whose detail is newer is fetched in full, although the list shows the same date", async () => {
  const api = manyBills(1);
  await runSource(setUp(api).deps, bills);

  // The new response has the same number of actions and no longer carries the referral.
  const reported = { ...referred, text: "Reported by the Committee." };
  addBill(api, 1, {
    actions: [reported, introduced],
    updateDate: "2026-12-01T17:00:00Z",
  });
  const { deps, requests } = setUp(api);
  expect(await runSource(deps, bills)).toEqual(succeeded);
  expect(requests).toHaveLength(5);
  const { actions } = await rowsOf(1);
  expect(actions.map(({ text }) => text)).toEqual([
    "Reported by the Committee.",
    "Introduced in House",
  ]);
});

const estimateTitles = async (number: number) =>
  (await rowsOf(number)).costEstimates.map(({ title }) => title);

test("a bill loaded again has the cost estimates of the new detail and no others", async () => {
  const api = manyBills(2);
  addBill(api, 1).bill.cboCostEstimates = [costEstimate(1), costEstimate(2)];
  addBill(api, 2).bill.cboCostEstimates = [costEstimate(3)];
  await runSource(setUp(api).deps, bills);
  expect(await estimateTitles(1)).toEqual(["Estimate 1", "Estimate 2"]);

  addBill(api, 1, {
    updateDate: "2026-12-02T08:00:00Z",
  }).bill.cboCostEstimates = [costEstimate(4)];
  api[list119] = page([listed(1, "2026-12-02")]);
  expect(await runSource(setUp(api).deps, bills)).toEqual(succeeded);
  expect(await estimateTitles(1)).toEqual(["Estimate 4"]);
  expect(await estimateTitles(2)).toEqual(["Estimate 3"]);
});

test("a bill stored before its cost estimates were gets them although nothing else changed", async () => {
  const api = manyBills(2);
  addBill(api, 1).bill.cboCostEstimates = [costEstimate(1)];
  addBill(api, 2).bill.cboCostEstimates = [costEstimate(2)];
  await runSource(setUp(api).deps, bills);
  await db.delete(billCostEstimates);
  await db.update(billsTable).set({ costEstimatesLoaded: false });

  api[list119] = page([listed(1, "2026-12-02")]);
  const { deps, requests } = setUp(api);
  expect(await runSource(deps, bills)).toEqual(succeeded);
  expect(requests).toEqual([list119, pathOf(1)]);
  expect(await estimateTitles(1)).toEqual(["Estimate 1"]);
  expect(await storedBill(1)).toMatchObject({ costEstimatesLoaded: true });
  // A bill that the list does not name is not asked about.
  expect(await estimateTitles(2)).toEqual([]);
  expect(await storedBill(2)).toMatchObject({ costEstimatesLoaded: false });
});

test("a cost estimate that cannot be read is left out and reported, and its bill still loads", async () => {
  const api = manyBills(3);
  addBill(api, 1).bill.cboCostEstimates = [
    costEstimate(1),
    { ...costEstimate(2), url: "https://elsewhere.example/2" },
  ];
  addBill(api, 2).bill.cboCostEstimates = [
    { ...costEstimate(3), pubDate: "February 3, 2025" },
  ];
  addBill(api, 3).bill.cboCostEstimates = [costEstimate(4)];
  expect(await runSource(setUp(api).deps, bills)).toEqual(succeeded);
  expect(await completeNumbers()).toEqual([1, 2, 3]);
  expect(await estimateTitles(1)).toEqual(["Estimate 1"]);
  expect(await estimateTitles(2)).toEqual([]);
  expect((await rowsOf(2)).actions).not.toEqual([]);
  // The list of a bill is not complete while one of its estimates is missing.
  expect(await storedBill(1)).toMatchObject({ costEstimatesLoaded: false });
  expect(await storedBill(2)).toMatchObject({ costEstimatesLoaded: false });
  expect(await storedBill(3)).toMatchObject({ costEstimatesLoaded: true });
  // The report names the bills and holds nothing of what was sent.
  const summary = await latestSummary();
  expect(summary).toMatchObject({
    fetched: 3,
    failed: 0,
    droppedEstimates: 2,
    droppedEstimateIds: ["119 hr 1: 1", "119 hr 2: 1"],
  });
  expect(JSON.stringify(summary)).not.toContain("elsewhere");

  // Once all can be read, the list is complete again, although nothing else changed.
  addBill(api, 1).bill.cboCostEstimates = [costEstimate(1), costEstimate(2)];
  api[list119] = page([listed(1, "2026-12-02")]);
  expect(await runSource(setUp(api).deps, bills)).toEqual(succeeded);
  expect(await estimateTitles(1)).toEqual(["Estimate 1", "Estimate 2"]);
  expect(await storedBill(1)).toMatchObject({ costEstimatesLoaded: true });
  expect(await latestSummary()).toMatchObject({
    droppedEstimates: 0,
    droppedEstimateIds: [],
  });
});

test("an unchanged bill whose cost estimate Postgres rejects is skipped, and the others are stored", async () => {
  const api = manyBills(3);
  addBill(api, 1).bill.cboCostEstimates = [costEstimate(1)];
  await runSource(setUp(api).deps, bills);

  // The schema accepts the year 0, and Postgres has none.
  const noSuchYear = {
    ...costEstimate(2),
    pubDate: "0000-01-01T00:00:00Z",
  };
  addBill(api, 1).bill.cboCostEstimates = [noSuchYear];
  addBill(api, 2).bill.cboCostEstimates = [costEstimate(3)];
  api[list119] = page([listed(1, "2026-12-02"), listed(2, "2026-12-02")]);
  expect(await runSource(setUp(api).deps, bills)).toEqual(succeeded);
  // Nothing of the rejected bill was changed, and it waits for another try.
  expect(await estimateTitles(1)).toEqual(["Estimate 1"]);
  expect(await storedBill(1)).toMatchObject({
    needsDetail: true,
    detailFailedAt: expect.any(Date),
  });
  expect(await estimateTitles(2)).toEqual(["Estimate 3"]);
  expect(await storedBill(2)).toMatchObject({
    needsDetail: false,
    detailFailedAt: null,
  });
  expect(await latestSummary()).toMatchObject({
    fetched: 0,
    unchanged: 1,
    failed: 1,
    failedIds: [expect.stringMatching(/^119 hr 1: not stored \(22\d{3}\)$/)],
    pending: 1,
  });
});

test("a listed bill whose detail is unchanged costs one request and is no longer pending", async () => {
  const api = manyBills(1);
  await runSource(setUp(api).deps, bills);
  const rows = await rowsOf(1);
  const { detailVersion } = await storedBill(1);

  // The mark of an earlier failure goes too.
  await db.update(billsTable).set({ detailFailedAt: during119 });
  api[list119] = page([listed(1, "2026-12-02")]);
  const { deps, requests } = setUp(api);
  expect(await runSource(deps, bills)).toEqual(succeeded);
  expect(requests).toEqual([list119, pathOf(1)]);
  expect(await storedBill(1)).toMatchObject({
    listUpdateDate: "2026-12-02",
    needsDetail: false,
    detailVersion,
    detailFailedAt: null,
  });
  expect(await rowsOf(1)).toEqual(rows);
  expect(await latestSummary()).toMatchObject({
    fetched: 0,
    unchanged: 1,
    pending: 0,
    requests: 2,
  });
});

test("a bill with the same update date and one more cosponsor is fetched in full", async () => {
  const api = manyBills(1);
  await runSource(setUp(api).deps, bills);

  addBill(api, 1, { cosponsors: [cosponsor("A000002"), cosponsor("A000375")] });
  const { deps, requests } = setUp(api);
  expect(await runSource(deps, bills)).toEqual(succeeded);
  expect(requests).toHaveLength(5);
  expect((await rowsOf(1)).cosponsors).toHaveLength(2);
});

test("an allowance that runs out inside a bill leaves the whole bill for the next run", async () => {
  const api = manyBills(3);
  const cosponsors = `${pathOf(2)}/cosponsors`;
  const secondPage = `${cosponsors}?offset=250`;
  addBill(api, 2, { cosponsors: [cosponsor("A000001"), cosponsor("A000002")] });
  api[cosponsors] = {
    cosponsors: [cosponsor("A000001")],
    pagination: {
      next: `https://api.congress.gov${secondPage}&limit=250&format=json`,
    },
  };
  api[secondPage] = { cosponsors: [cosponsor("A000002")], pagination: {} };

  // The list, four requests for H.R. 1, and H.R. 2 up to its first page of cosponsors. The
  // fourth request left when it starts is a second page of actions.
  const actions = `${pathOf(2)}/actions`;
  api[actions] = {
    actions: [referred],
    pagination: {
      next: `https://api.congress.gov${actions}?offset=250&limit=250&format=json`,
    },
  };
  api[`${actions}?offset=250`] = { actions: [introduced], pagination: {} };
  const first = setUp(api, { budget: 9 });
  expect(await runSource(first.deps, bills)).toEqual(succeeded);
  expect(first.requests.at(-1)).toBe(cosponsors);
  expect(await completeNumbers()).toEqual([1]);
  expect(await storedBill(2)).toMatchObject({
    needsDetail: true,
    detailVersion: null,
    detailFailedAt: null,
  });
  expect(await rowsOf(2)).toEqual(noRows);
  expect(await latestSummary()).toMatchObject({
    fetched: 1,
    failed: 0,
    pending: 2,
    requests: 9,
    stoppedBy: "budget",
  });

  api[list119] = page([]);
  const second = setUp(api);
  expect(await runSource(second.deps, bills)).toEqual(succeeded);
  expect(detailsIn(second.requests)).toEqual([2, 3]);
  expect(await completeNumbers()).toEqual([1, 2, 3]);
  expect((await rowsOf(2)).cosponsors).toHaveLength(2);
});

test("a bill that a full allowance cannot finish goes to the back of the queue", async () => {
  const api = manyBills(3);
  const actions = `${pathOf(1)}/actions`;
  const next = (offset: number) =>
    `https://api.congress.gov${actions}?offset=${offset}&limit=250&format=json`;
  api[actions] = { actions: [referred], pagination: { next: next(250) } };
  for (const offset of [250, 500, 750]) {
    api[`${actions}?offset=${offset}`] = {
      actions: [introduced],
      pagination: { next: next(offset + 250) },
    };
  }
  expect(await runSource(setUp(api, { budget: 5 }).deps, bills)).toEqual(
    succeeded,
  );
  expect(await latestSummary()).toMatchObject({
    fetched: 0,
    failed: 1,
    newFailures: 1,
    failedIds: ["119 hr 1: too large"],
    pending: 3,
    stoppedBy: "budget",
  });
  expect((await storedBill(1)).detailFailedAt).toEqual(during119);

  addBill(api, 1);
  const { deps, requests } = setUp(api);
  expect(await runSource(deps, bills)).toEqual(succeeded);
  expect(detailsIn(requests)).toEqual([2, 3, 1]);
});

test("a run that reaches the deadline stops fetching bills and succeeds", async () => {
  const { deps, requests } = setUp(manyBills(3));
  const clock = () =>
    requests.includes(pathOf(2)) ? afterDeadline : during119;
  expect(await runSource({ ...deps, clock }, bills)).toEqual(succeeded);
  expect(detailsIn(requests)).toEqual([1, 2]);
  expect(await completeNumbers()).toEqual([1, 2]);
  expect(await latestSummary()).toMatchObject({
    fetched: 2,
    pending: 1,
    stoppedBy: "deadline",
  });
});

test("a bill whose actions cannot be fetched is skipped, and the others are stored", async () => {
  const api = manyBills(3);
  api[`${pathOf(2)}/actions`] = status(503);
  expect(await runSource(setUp(api).deps, bills)).toEqual(succeeded);
  expect(await completeNumbers()).toEqual([1, 3]);
  expect(await storedBill(2)).toMatchObject({
    needsDetail: true,
    detailVersion: null,
    detailFailedAt: during119,
  });
  expect(await latestSummary()).toMatchObject({
    fetched: 2,
    failed: 1,
    newFailures: 1,
    failedIds: ["119 hr 2: 503"],
    pending: 1,
    stoppedBy: null,
  });
});

test("five temporary failures in a row stop the run", async () => {
  const down = status(503);
  const api = manyBills(7, { 2: down, 3: down, 4: down, 5: down, 6: down });
  const { deps, requests } = setUp(api);
  expect(await runSource(deps, bills)).toEqual(succeeded);
  expect(detailsIn(requests)).toEqual([1, 2, 3, 4, 5, 6]);
  expect(await latestSummary()).toMatchObject({
    fetched: 1,
    failed: 5,
    stoppedBy: "failures",
  });
});

test("missing, invalid, and mismatched details neither count towards the five nor reset them", async () => {
  const down = status(503);
  const api = manyBills(10, {
    1: down,
    2: down,
    3: status(404),
    4: invalid,
    5: down,
    7: down,
    8: down,
  });
  // H.R. 6 is answered with H.R. 9's detail.
  api[pathOf(6)] = api[pathOf(9)];
  const { deps, requests } = setUp(api);
  expect(await runSource(deps, bills)).toEqual(succeeded);
  expect(detailsIn(requests).at(-1)).toBe(8);
  expect(await latestSummary()).toMatchObject({
    failed: 8,
    failedIds: [
      "119 hr 1: 503",
      "119 hr 2: 503",
      "119 hr 3: 404",
      "119 hr 4: invalid",
      "119 hr 5: 503",
      "119 hr 6: mismatch",
      "119 hr 7: 503",
      "119 hr 8: 503",
    ],
    stoppedBy: "failures",
  });
});

/** `bad` bills with an invalid detail, then `good` ones. */
function invalidThenGood(bad: number, good: number) {
  const numbers = Array.from({ length: bad }, (_, index) => index + 1);
  return manyBills(
    bad + good,
    Object.fromEntries(numbers.map((number) => [number, invalid])),
  );
}

test("ten new failures and nine stored bills fail the run, which stores nothing", async () => {
  const result = await runSource(setUp(invalidThenGood(10, 9)).deps, bills);
  expect(result).toEqual({
    source: "bills",
    status: "failed",
    error:
      "bills: 10 bills failed for the first time and 9 details had no fault (119 hr 1: invalid, 119 hr 2: invalid, 119 hr 3: invalid, ...)",
  });
  expect(await storedBills()).toEqual([]);
});

test("unchanged bills count as good, so new failures that outnumber only the stored ones do not fail the run", async () => {
  const api = manyBills(167);
  await runSource(setUp(manyBills(150)).deps, bills);

  // 150 bills come back unchanged, 5 are new, and 12 have a cosponsor not yet in `members`.
  for (let number = 156; number <= 167; number++) {
    addBill(api, number, { cosponsors: [cosponsor("X000001")] });
  }
  expect(await runSource(setUp(api).deps, bills)).toEqual(succeeded);
  expect(await latestSummary()).toMatchObject({
    fetched: 5,
    unchanged: 150,
    failed: 12,
    newFailures: 12,
    pending: 12,
  });
  expect(await completeNumbers()).toHaveLength(155);
  const marked = (await storedBills()).filter((bill) => bill.detailFailedAt);
  expect(marked.map(({ number }) => number)).toEqual(
    Array.from({ length: 12 }, (_, index) => 156 + index),
  );
});

test("new failures that outnumber the stored and unchanged bills together fail the run", async () => {
  await runSource(setUp(manyBills(4)).deps, bills);
  const answers = Object.fromEntries(
    Array.from({ length: 10 }, (_, index) => [index + 10, invalid]),
  );
  // Four unchanged bills, five new ones, and ten with an invalid detail.
  const result = await runSource(setUp(manyBills(19, answers)).deps, bills);
  expect(result.status).toBe("failed");
  expect(await storedBills()).toHaveLength(4);
});

test("ten bills that failed in an earlier run do not fail the next one", async () => {
  const api = invalidThenGood(10, 10);
  expect(await runSource(setUp(api).deps, bills)).toEqual(succeeded);

  api[list119] = page([]);
  expect(await runSource(setUp(api).deps, bills)).toEqual(succeeded);
  expect(await latestSummary()).toMatchObject({
    fetched: 0,
    failed: 10,
    newFailures: 0,
    pending: 10,
  });
});

test("bills are fetched oldest change first, and those that failed come last, oldest failure first", async () => {
  const api = manyBills(5);
  api[list119] = page([
    listed(4, "2026-12-03"),
    listed(5, "2026-12-02"),
    listed(3, "2026-12-02"),
    listed(2, "2026-11-02"),
    listed(1, "2026-11-01"),
  ]);
  await runSource(setUp(api, { budget: 1 }).deps, bills);
  const failures = { 1: "2026-12-29T12:00:00Z", 2: "2026-12-28T12:00:00Z" };
  for (const [number, failedAt] of Object.entries(failures)) {
    await db
      .update(billsTable)
      .set({ detailFailedAt: new Date(failedAt) })
      .where(eq(billsTable.number, Number(number)));
  }

  const { deps, requests } = setUp(api);
  expect(await runSource(deps, bills)).toEqual(succeeded);
  expect(detailsIn(requests)).toEqual([3, 5, 4, 2, 1]);
  const marks = (await storedBills()).map((bill) => bill.detailFailedAt);
  expect(marks).toEqual([null, null, null, null, null]);
});

test("no table is locked while a request is in flight", async () => {
  const { deps } = setUp(manyBills(2));
  const lockErrors: unknown[] = [];
  let calls = 0;
  const client = deps.createCongressClient(20);
  // Runs on another connection, because the source's transaction holds its own.
  const lockTables = async () => {
    calls += 1;
    try {
      await db.transaction((tx) =>
        tx.execute(
          "lock table bills, bill_actions, bill_cosponsors, bill_summaries, members, ingest_runs in access exclusive mode nowait",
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
  expect(await runSource(locking, bills)).toEqual(succeeded);
  expect(calls).toBe(9);
  expect(lockErrors).toEqual([]);
});

test("a database error that no bad value explains fails the run", async () => {
  const { deps } = setUp(manyBills(1));
  const undo = new Error("undo the rename");
  let outcome: unknown;
  await db
    .transaction(async (tx) => {
      // Without this table no bill can be stored.
      await tx.execute(
        "alter table bill_summaries rename to renamed_summaries",
      );
      const ctx: SourceContext = {
        db,
        tx,
        now: during119,
        since: null,
        fetch: deps.fetch,
        congress: deps.createCongressClient(10),
        clock: deps.clock,
        deadline,
      };
      outcome = await bills.run(ctx).catch((error: unknown) => error);
      // Always thrown, so the rename is never committed, whatever the source did.
      throw undo;
    })
    .catch((error: unknown) => {
      if (error !== undo) throw error;
    });
  expect(outcome).toMatchObject({ cause: { code: "42P01" } });
});

test("a reserved number costs one request and is stored with its sponsor and no rows", async () => {
  const list = fixture<List>("bill-list.119.hr.reserved.limit3.json");
  // The third entry is an ordinary bill with no recorded detail.
  const { deps, requests } = setUp({
    [list119]: page(list.bills.slice(0, 2)),
    [pathOf(16)]: fixture("bill.119.hr.16.reserved.json"),
    [pathOf(19)]: fixture("bill.119.hr.19.reserved.json"),
  });
  expect(await runSource(deps, bills)).toEqual(succeeded);
  expect(requests).toEqual([list119, pathOf(16), pathOf(19)]);
  for (const number of [16, 19]) {
    expect(await storedBill(number)).toMatchObject({
      latestActionDate: null,
      latestActionText: null,
      sponsorBioguideId: "J000294",
      policyArea: null,
      needsDetail: false,
    });
    expect(await rowsOf(number)).toEqual(noRows);
    // Pages read the count of actions from the version stored here.
    expect(displayStage(await storedBill(number))).toBe("no-actions");
  }
});

test("a bill without a sponsor is stored with a null sponsor", async () => {
  const detail = fixture<Detail>("bill.119.hr.16.reserved.json");
  detail.bill.sponsors = [];
  const list = fixture<List>("bill-list.119.hr.reserved.limit3.json");
  const { deps } = setUp({
    [list119]: page(list.bills.slice(0, 1)),
    [pathOf(16)]: detail,
  });
  expect(await runSource(deps, bills)).toEqual(succeeded);
  expect(await storedBill(16)).toMatchObject({
    sponsorBioguideId: null,
    needsDetail: false,
  });
});

test("a bill that two list pages carry is stored and fetched once", async () => {
  const api = manyBills(3);
  const secondPage = `${list119}?offset=250`;
  api[list119] = page([listed(1), listed(2)], `${secondPage}&limit=250`, 3);
  api[secondPage] = page([listed(2), listed(3)]);
  const { deps, requests } = setUp(api);
  expect(await runSource(deps, bills)).toEqual(succeeded);
  expect(detailsIn(requests)).toEqual([1, 2, 3]);
  expect(await storedBills()).toHaveLength(3);
  expect(await latestSummary()).toMatchObject({ listed: 3, fetched: 3 });
});

test("a list with fewer different bills than its count fails the run, and the next run asks from the same time", async () => {
  const at = (time: string) => ({ now: new Date(`2026-12-30T${time}:00Z`) });
  const api = manyBills(4);
  const whole = api[list119];
  api[list119] = page([]);
  expect(await runSource(setUp(api, at("10:00")).deps, bills)).toEqual(
    succeeded,
  );

  // Bill 2 is on both pages and bill 4 on none.
  const secondPage = `${list119}?offset=250`;
  api[list119] = page([listed(1), listed(2)], secondPage, 4);
  api[secondPage] = page([listed(2), listed(3)]);
  const short = setUp(api, at("10:30"));
  expect(await runSource(short.deps, bills)).toEqual({
    source: "bills",
    status: "failed",
    error: "bills: the list /bill/119 has 3 of its 4 bills",
    summary: expect.objectContaining({ listed: 0, fetched: 0 }),
  });
  expect(short.requests).toEqual([list119, secondPage]);
  expect(await storedBills()).toEqual([]);

  api[list119] = whole;
  const { deps, urls } = setUp(api, at("11:00"));
  expect(await runSource(deps, bills)).toEqual(succeeded);
  expect(urls[0]?.searchParams.get("fromDateTime")).toBe(
    "2026-12-30T09:00:00Z",
  );
  expect(await completeNumbers()).toEqual([1, 2, 3, 4]);
});

test("a short list leaves the other Congress's bills and the bills waiting for a detail to be stored", async () => {
  const api = manyBills(9, { 9: status(500) });
  api[list119] = page([listed(8), listed(9)]);
  const first = setUp(api, { now: new Date("2027-01-02T10:00:00Z") });
  expect(await runSource(first.deps, bills)).toEqual(succeeded);
  const before = await storedBill(8);
  expect(before.stage).not.toBe("died");
  expect(await completeNumbers()).toEqual([8]);

  addBill(api, 9);
  const secondPage = `${list119}?offset=250`;
  const whole = page([listed(1)]);
  api[list119] = page([listed(1), listed(2)], secondPage, 4);
  api[secondPage] = page([listed(2), listed(3)]);
  const in120 = { ...listed(50), congress: 120 };
  api[list120] = page([in120]);
  api["/v3/bill/120/hr/50"] = {
    bill: {
      ...in120,
      sponsors: [],
      legislationUrl:
        "https://www.congress.gov/bill/120th-congress/house-bill/50",
    },
  };
  const short = setUp(api, { now: during120 });
  expect(await runSource(short.deps, bills)).toEqual({
    source: "bills",
    status: "failed",
    error: "bills: the list /bill/119 has 3 of its 4 bills",
    summary: expect.objectContaining({ listed: 1, fetched: 2 }),
  });
  // None of the bills on the short list is stored.
  expect(await completeNumbers()).toEqual([8, 9, 50]);
  expect(await storedBills()).toHaveLength(3);
  // The short list may have left out the action that settled the bill.
  expect(await storedBill(8)).toEqual(before);

  api[list119] = whole;
  const { deps, urls } = setUp(api, { now: during120 });
  expect(await runSource(deps, bills)).toEqual(succeeded);
  expect(urls[0]?.searchParams.get("fromDateTime")).toBe(
    "2027-01-02T09:00:00Z",
  );
  expect((await storedBill(8)).stage).toBe("died");
});

test.each([undefined, "2", -1])(
  "a list whose count is %j is not used, and the other Congress's bills are stored",
  async (count) => {
    const api = manyBills(1);
    const next = `https://api.congress.gov${list119}?offset=250`;
    api[list119] = { bills: [listed(1)], pagination: { count, next } };
    const in120 = { ...listed(50), congress: 120 };
    api[list120] = page([in120]);
    const { deps, requests } = setUp(api, { now: during120, budget: 3 });
    expect(await runSource(deps, bills)).toEqual({
      source: "bills",
      status: "failed",
      error: "bills: the list /bill/119 gave no count of its bills",
      summary: expect.objectContaining({ listed: 1, pending: 1 }),
    });
    expect(requests).toEqual([list119, list120]);
    expect(await storedBills()).toMatchObject([{ congress: 120, number: 50 }]);
  },
);

test("every short list is named", async () => {
  const short = page([listed(1)], undefined, 2);
  const api = { [list119]: short, [list120]: short };
  const { deps } = setUp(api, { now: during120 });
  expect(await runSource(deps, bills)).toMatchObject({
    status: "failed",
    error:
      "bills: the list /bill/119 has 1 of its 2 bills; bills: the list /bill/120 has 1 of its 2 bills",
  });
  expect(await storedBills()).toEqual([]);
});

test("a first list that is short is asked for in full again", async () => {
  const api = manyBills(1);
  api[list119] = page([listed(1)], undefined, 2);
  expect((await runSource(setUp(api).deps, bills)).status).toBe("failed");
  const { deps, urls } = setUp(api);
  expect((await runSource(deps, bills)).status).toBe("failed");
  expect(urls[0]?.searchParams.has("fromDateTime")).toBe(false);
  expect(await storedBills()).toEqual([]);
});

test("a bill that arrives while the list is read does not fail the run", async () => {
  const api = manyBills(3);
  const secondPage = `${list119}?offset=250`;
  api[list119] = page([listed(1), listed(2)], secondPage, 2);
  api[secondPage] = page([listed(2), listed(3)]);
  expect(await runSource(setUp(api).deps, bills)).toEqual(succeeded);
  expect(await completeNumbers()).toEqual([1, 2, 3]);
});

test("a run that uses up its budget keeps what it fetched, and the next run fetches the rest", async () => {
  const api = manyBills(3);
  // The list, one bill, and three requests that are too few to start another.
  const first = setUp(api, { budget: 8 });
  expect(await runSource(first.deps, bills)).toEqual(succeeded);
  expect(first.requests).toHaveLength(5);
  expect(await completeNumbers()).toEqual([1]);
  expect(await latestSummary()).toMatchObject({
    listed: 3,
    fetched: 1,
    failed: 0,
    pending: 2,
    requests: 5,
    stoppedBy: "budget",
  });

  api[list119] = page([]);
  const second = setUp(api);
  expect(await runSource(second.deps, bills)).toEqual(succeeded);
  expect(detailsIn(second.requests)).toEqual([2, 3]);
  expect(await completeNumbers()).toEqual([1, 2, 3]);
});

test("a Congress with no bills succeeds, and one that has not started is not requested", async () => {
  const empty = fixture<List>("bill-list.120.limit1.json");
  const api = { [list119]: empty, [list120]: empty };
  const before = setUp(api, { now: during119 });
  expect(await runSource(before.deps, bills)).toEqual(succeeded);
  expect(before.requests).toEqual([list119]);
  expect(await latestSummary()).toMatchObject({ listed: 0, pending: 0 });

  const after = setUp(api, { now: during120 });
  expect(await runSource(after.deps, bills)).toEqual(succeeded);
  expect(after.requests).toEqual([list119, list120]);
});

test("a list that cannot be read fails the run and stores nothing", async () => {
  const api = { ...manyBills(1), [list120]: status(503) };
  const { deps, requests } = setUp(api, { now: during120 });
  const result = await runSource(deps, bills);
  expect(result.status).toBe("failed");
  expect(result.error).toContain("503");
  expect(requests).toEqual([list119, list120]);
  expect(await storedBills()).toEqual([]);
});

test("a bill with an unknown cosponsor is skipped and keeps the rows stored before", async () => {
  const api = manyBills(3);
  await runSource(setUp(api).deps, bills);
  const before = await storedBill(1);
  const rows = await rowsOf(1);

  for (const number of [1, 2, 3]) {
    addBill(api, number, {
      actions: [introduced],
      cosponsors: [cosponsor(number === 1 ? "X000001" : "A000002")],
      updateDate: "2026-12-02T08:00:00Z",
    });
  }
  expect(await runSource(setUp(api).deps, bills)).toEqual(succeeded);
  expect(await latestSummary()).toMatchObject({
    fetched: 2,
    failed: 1,
    failedIds: ["119 hr 1: not stored (23503)"],
    pending: 1,
  });
  expect(await storedBill(1)).toEqual({
    ...before,
    needsDetail: true,
    newerDetailSeen: true,
    detailFailedAt: during119,
  });
  expect(await rowsOf(1)).toEqual(rows);
  expect(await completeNumbers()).toEqual([2, 3]);
  expect((await rowsOf(2)).actions).toHaveLength(1);
});

test("a cosponsor who withdrew is requested and stored, even when no other is left", async () => {
  const api = manyBills(1);
  const withdrawn = {
    ...cosponsor("A000002"),
    sponsorshipWithdrawnDate: "2025-02-03",
  };
  const detail = addBill(api, 1, { cosponsors: [withdrawn] });
  detail.bill.cosponsors = { count: 0, countIncludingWithdrawnCosponsors: 1 };
  const { deps, requests } = setUp(api);
  expect(await runSource(deps, bills)).toEqual(succeeded);
  expect(requests).toContain(`${pathOf(1)}/cosponsors`);
  expect((await rowsOf(1)).cosponsors).toEqual([
    expect.objectContaining({
      bioguideId: "A000002",
      withdrawnDate: "2025-02-03",
    }),
  ]);
});

test("unfinished bills die when their Congress ends, without a request", async () => {
  const passedHouse: Action = {
    actionDate: "2026-11-01",
    text: "Passed/agreed to in House: On motion to suspend the rules and pass the bill Agreed to by voice vote.",
    type: "Floor",
    actionCode: "8000",
    sourceSystem: { code: 9, name: "Library of Congress" },
  };
  const passedSenate: Action = {
    ...passedHouse,
    actionDate: "2026-12-01",
    text: "Passed/agreed to in Senate: Passed Senate without amendment by Unanimous Consent.",
    actionCode: "17000",
  };
  const presented: Action = {
    ...passedHouse,
    actionDate: "2026-12-20",
    text: "Presented to President.",
    type: "President",
    actionCode: "28000",
  };
  const reported: Action = {
    ...referred,
    text: "Placed on the Union Calendar, Calendar No. 1.",
    type: "Calendars",
    actionCode: "H12410",
  };
  const api = manyBills(5);
  addBill(api, 2, {
    actions: [presented, passedSenate, passedHouse, introduced],
  });
  addBill(api, 3, { actions: [passedSenate, passedHouse, introduced] });
  addBill(api, 4, { actions: [reported, introduced] });
  // Enough for the list and four bills, so H.R. 5 is only listed.
  await runSource(setUp(api, { budget: 17 }).deps, bills);
  const stages = async () => (await storedBills()).map((bill) => bill.stage);
  expect(await stages()).toEqual([
    "in-committee",
    "to-president",
    "passed-both",
    null,
    null,
  ]);

  api[list119] = page([]);
  const { deps, requests } = setUp(api, { now: during120, budget: 2 });
  expect(await runSource(deps, bills)).toEqual(succeeded);
  expect(requests).toEqual([list119, list120]);
  expect(await stages()).toEqual([
    "died",
    "to-president",
    "passed-both",
    "died",
    null,
  ]);
});

test("a bill with a change waiting keeps its stage after its Congress ends", async () => {
  const api = manyBills(1);
  await runSource(setUp(api).deps, bills);
  const { stage } = await storedBill(1);
  expect(stage).toBe("in-committee");

  api[list119] = page([listed(1, "2027-01-02")]);
  api[pathOf(1)] = status(404);
  await runSource(setUp(api, { now: during120 }).deps, bills);
  expect(await storedBill(1)).toMatchObject({ stage, needsDetail: true });

  addBill(api, 1, { updateDate: "2027-01-02T08:00:00Z" });
  await runSource(setUp(api, { now: during120 }).deps, bills);
  expect(await storedBill(1)).toMatchObject({
    stage: "died",
    needsDetail: false,
  });
});

describe("after its Congress ends, a bill that still needs its detail", () => {
  test("dies without being asked for if nothing shows a change, and never without a detail", async () => {
    const api = manyBills(2);
    api[pathOf(2)] = status(404);
    await runSource(setUp(api).deps, bills);
    // As a migration does to have the stored bills loaded once more. H.R. 2 was only ever listed.
    await db
      .update(billsTable)
      .set({ needsDetail: true, detailFailedAt: null });
    api[list119] = page([]);
    // The allowance is enough for the lists only.
    const { deps, requests } = setUp(api, { now: during120, budget: 2 });
    await runSource(deps, bills);
    expect(requests).toEqual([list119, list120]);
    expect(await storedBills()).toMatchObject([
      { stage: "died", needsDetail: true, detailFailedAt: null },
      { stage: null, needsDetail: true, detailVersion: null },
    ]);
  });

  test("dies although its detail fails if the list has shown no change since its detail was stored", async () => {
    const api = manyBills(1);
    await runSource(setUp(api).deps, bills);
    // As a migration does to have a stored bill loaded once more.
    await db.update(billsTable).set({ needsDetail: true });
    api[list119] = page([]);
    api[pathOf(1)] = status(404);
    expect(await runSource(setUp(api, { now: during120 }).deps, bills)).toEqual(
      succeeded,
    );
    expect(await storedBill(1)).toMatchObject({
      stage: "died",
      needsDetail: true,
      detailFailedAt: during120,
    });
    expect((await rowsOf(1)).actions).toHaveLength(2);

    // It is still asked for, and a detail that turns out to have changed corrects the stage.
    addBill(api, 1, {
      updateDate: "2027-01-02T08:00:00Z",
      actions: [
        {
          actionDate: "2027-01-02",
          text: "Presented to President.",
          type: "President",
          actionCode: "28000",
          sourceSystem: { code: 9, name: "Library of Congress" },
        },
        referred,
        introduced,
      ],
    });
    await runSource(setUp(api, { now: during120 }).deps, bills);
    expect(await storedBill(1)).toMatchObject({
      stage: "to-president",
      needsDetail: false,
    });
  });

  test.each([
    ["on a later day", "2026-12-02", {}],
    [
      // The list gives no time, so only the action shows the change.
      "later on the day of the stored detail",
      "2026-12-01",
      {
        latestAction: {
          actionDate: "2026-12-01",
          text: "Passed/agreed to in House.",
        },
      },
    ],
  ])(
    "keeps its stage if the list has shown a change %s",
    async (_, day, change) => {
      const api = manyBills(1);
      await runSource(setUp(api).deps, bills);
      api[list119] = page([{ ...listed(1, day), ...change }]);
      api[pathOf(1)] = status(404);
      await runSource(setUp(api).deps, bills);

      // The change may have been a passage, and no later list repeats it.
      api[list119] = page([]);
      for (let run = 0; run < 2; run += 1) {
        await runSource(setUp(api, { now: during120 }).deps, bills);
        expect(await storedBill(1)).toMatchObject({
          stage: "in-committee",
          needsDetail: true,
          detailFailedAt: during120,
        });
      }
    },
  );

  // The list shows nothing of these changes: the day and the latest action stay as they were.
  const changedLaterThatDay = "2026-12-01T20:00:00Z";
  test.each<[string, (api: Api) => void, string, number?]>([
    [
      "cannot be stored",
      (api) =>
        addBill(api, 1, {
          updateDate: changedLaterThatDay,
          cosponsors: [cosponsor("Z999999")],
        }),
      "not stored (23503)",
    ],
    [
      "has actions that cannot be fetched",
      (api) => {
        addBill(api, 1, { updateDate: changedLaterThatDay });
        api[`${pathOf(1)}/actions`] = status(404);
      },
      "404",
    ],
    [
      "is too large",
      (api) => {
        addBill(api, 1, { updateDate: changedLaterThatDay });
        const actions = `${pathOf(1)}/actions`;
        const next = `https://api.congress.gov${actions}&limit=250&format=json`;
        api[actions] = {
          actions: [referred],
          pagination: { next: next.replace("actions&", "actions?offset=250&") },
        };
        api[`${actions}?offset=250`] = {
          actions: [introduced],
          pagination: {
            next: next.replace("actions&", "actions?offset=500&"),
          },
        };
        api[`${actions}?offset=500`] = { actions: [], pagination: {} };
      },
      "too large",
      // The two lists, and four for the bill, which needs more.
      6,
    ],
    [
      "is for another bill",
      (api) => {
        api[pathOf(1)] = addBill({}, 7);
      },
      "mismatch",
    ],
  ])(
    "keeps its stage while a changed detail %s, also when a later run cannot ask",
    async (_, change, reason, budget) => {
      const api = manyBills(1);
      await runSource(setUp(api).deps, bills);
      await db.update(billsTable).set({ needsDetail: true });
      api[list119] = page([]);
      const original = api[pathOf(1)];
      change(api);
      await runSource(setUp(api, { now: during120, budget }).deps, bills);
      expect(await latestSummary()).toMatchObject({
        failedIds: [`119 hr 1: ${reason}`],
      });
      expect((await storedBill(1)).stage).toBe("in-committee");

      // Nothing is asked, so only what the run before stored can tell.
      await runSource(setUp(api, { now: during120, budget: 2 }).deps, bills);
      expect((await storedBill(1)).stage).toBe("in-committee");

      // The detail is the stored one again, so the stored actions are all of them.
      addBill(api, 1);
      expect(api[pathOf(1)]).toEqual(original);
      await runSource(setUp(api, { now: during120 }).deps, bills);
      expect(await storedBill(1)).toMatchObject({
        stage: "died",
        needsDetail: false,
      });
    },
  );

  test("dies although the cost estimates of an otherwise unchanged detail cannot be stored", async () => {
    const api = manyBills(1);
    await runSource(setUp(api).deps, bills);
    await db.update(billsTable).set({ needsDetail: true });
    api[list119] = page([]);
    addBill(api, 1).bill.cboCostEstimates = [
      { ...costEstimate(1), pubDate: "0000-01-01T00:00:00Z" },
    ];
    await runSource(setUp(api, { now: during120 }).deps, bills);
    expect(await storedBill(1)).toMatchObject({
      stage: "died",
      needsDetail: true,
      detailFailedAt: during120,
    });
  });

  test("keeps having no stage if it was only ever listed", async () => {
    const api = manyBills(1);
    api[pathOf(1)] = status(404);
    await runSource(setUp(api).deps, bills);
    api[list119] = page([]);
    await runSource(setUp(api, { now: during120 }).deps, bills);
    expect(await storedBill(1)).toMatchObject({
      stage: null,
      detailVersion: null,
      detailFailedAt: during120,
    });
  });
});

test("a list with more values than one Postgres statement can take is stored", async () => {
  const numbers = Array.from({ length: 10_000 }, (_, index) => index + 1);
  const api = { [list119]: page(numbers.map((number) => listed(number))) };
  expect(await runSource(setUp(api, { budget: 1 }).deps, bills)).toEqual(
    succeeded,
  );
  expect(await db.$count(billsTable)).toBe(10_000);
  expect(await latestSummary()).toMatchObject({
    listed: 10_000,
    pending: 10_000,
    stoppedBy: "budget",
  });
});

/**
 * Runs the source at its normal concurrency and answers one held request at a time. `pick`
 * gets the held requests, oldest first, and returns the index of the one to answer.
 */
async function runHeld(
  api: Api,
  pick: (held: string[]) => number,
  budget?: number,
) {
  const held: { key: string; release: () => void }[] = [];
  let mostInFlight = 0;
  const { deps, requests } = setUp(api, {
    budget,
    hold: (key) =>
      new Promise((release) => {
        held.push({ key, release });
        mostInFlight = Math.max(mostInFlight, held.length);
      }),
  });
  let isDone = false;
  const run = runSource(
    { ...deps, detailConcurrency: undefined },
    bills,
  ).finally(() => {
    isDone = true;
  });
  while (!isDone) {
    // Lets the source react to the last answer and send all it is going to send.
    for (let turn = 0; turn < 10; turn++) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    if (held.length === 0) continue;
    const [next] = held.splice(pick(held.map(({ key }) => key)), 1);
    next?.release();
  }
  return { result: await run, requests, mostInFlight };
}

const oldestFirst = () => 0;
const newestFirst = (held: string[]) => held.length - 1;

test("the order in which answers arrive changes nothing that is stored or reported", async () => {
  const api = manyBills(20, { 3: status(404), 15: invalid });
  api[`${pathOf(12)}/actions`] = status(503);
  addBill(api, 7, { cosponsors: [cosponsor("X000001")] });
  const outcomes: unknown[] = [];
  for (const pick of [oldestFirst, newestFirst]) {
    await db.execute(
      "truncate table ingest_runs, bills restart identity cascade",
    );
    const { result, mostInFlight } = await runHeld(api, pick);
    expect(result).toMatchObject({
      status: "succeeded",
      summary: {
        fetched: 16,
        failedIds: [
          "119 hr 3: 404",
          "119 hr 12: 503",
          "119 hr 15: invalid",
          "119 hr 7: not stored (23503)",
        ],
        stoppedBy: null,
      },
    });
    expect(mostInFlight).toBe(8);
    const stored = await storedBills();
    const rows = await Promise.all(stored.map(({ number }) => rowsOf(number)));
    outcomes.push({ result, stored, rows });
  }
  expect(outcomes[1]).toEqual(outcomes[0]);
});

test.each([
  ["oldest", oldestFirst],
  ["newest", newestFirst],
])(
  "bills in flight together do not start more than the allowance covers, %s answer first",
  async (_, pick) => {
    // The list and 12 more requests, which finish three bills.
    const { result, requests } = await runHeld(manyBills(6), pick, 13);
    expect(detailsIn(requests)).toHaveLength(3);
    expect(result.summary).toMatchObject({
      fetched: 3,
      failed: 0,
      pending: 3,
      requests: 13,
      stoppedBy: "budget",
    });
  },
);

test("five temporary failures at the front stop new bills and keep those in flight", async () => {
  const down = status(503);
  const api = manyBills(20, { 1: down, 2: down, 3: down, 4: down, 5: down });
  const { result, requests } = await runHeld(api, oldestFirst);
  // Bills 1 to 8 start together, and each of the first four failures lets in one more.
  const started = Array.from({ length: 12 }, (_, index) => index + 1);
  expect(detailsIn(requests)).toEqual(started);
  expect(await completeNumbers()).toEqual(started.slice(5));
  expect(result.summary).toMatchObject({
    fetched: 7,
    failed: 5,
    stoppedBy: "failures",
  });
});

/** `count` bills whose details are all answered with 503, except those in `answers`. */
function outage(count: number, answers: Record<number, unknown> = {}) {
  const down = Array.from({ length: count }, (_, index) => [
    index + 1,
    status(503),
  ]);
  return manyBills(count, { ...Object.fromEntries(down), ...answers });
}

const firstFiveDown = [1, 2, 3, 4, 5].map((number) => `119 hr ${number}: 503`);

/** Answers the first bill only when no other request is held. */
const firstBillLast = (held: string[]) =>
  Math.max(
    held.findIndex((key) => key !== pathOf(1)),
    0,
  );

test.each([
  ["oldest first", oldestFirst],
  ["newest first", newestFirst],
  ["the first bill last", firstBillLast],
])(
  "an outage records five failures and keeps the list, answers %s",
  async (_, pick) => {
    const { result, requests } = await runHeld(outage(40), pick);
    expect(result).toMatchObject({
      status: "succeeded",
      summary: {
        listed: 40,
        fetched: 0,
        failed: 5,
        newFailures: 5,
        failedIds: firstFiveDown,
        pending: 40,
        stoppedBy: "failures",
      },
    });
    // A slow first bill holds back all but the 15 after it.
    expect(detailsIn(requests).length).toBeLessThanOrEqual(16);
    const marked = (await storedBills()).filter((bill) => bill.detailFailedAt);
    expect(marked.map(({ number }) => number)).toEqual([1, 2, 3, 4, 5]);
  },
);

test.each([
  ["oldest", oldestFirst],
  ["newest", newestFirst],
])(
  "past the stop, a success and a missing bill count and a 503 does not, %s answer first",
  async (_, pick) => {
    const api = outage(40, { 7: status(404) });
    addBill(api, 8);
    const { result } = await runHeld(api, pick);
    expect(result.summary).toMatchObject({
      fetched: 1,
      failed: 6,
      failedIds: [...firstFiveDown, "119 hr 7: 404"],
      stoppedBy: "failures",
    });
    expect(await completeNumbers()).toEqual([8]);
    expect(await storedBill(6)).toMatchObject({
      needsDetail: true,
      detailFailedAt: null,
    });
  },
);

test("once a slow bill is finished, eight bills are in flight again", async () => {
  let isFirstFinished = false;
  let mostAfterFirst = 0;
  const { result } = await runHeld(manyBills(40), (held) => {
    if (isFirstFinished) mostAfterFirst = Math.max(mostAfterFirst, held.length);
    const index = firstBillLast(held);
    if (held[index] === `${pathOf(1)}/summaries`) isFirstFinished = true;
    return index;
  });
  expect(result.summary).toMatchObject({ fetched: 40, stoppedBy: null });
  expect(mostAfterFirst).toBe(8);
});

test("failures in a row are counted in the order of the bills, not of the answers", async () => {
  const down = status(503);
  const api = manyBills(10, { 1: down, 2: down, 4: down, 5: down, 6: down });
  // H.R. 3 succeeds between the failures, but its answers come last.
  const others = (held: string[]) =>
    Math.max(
      held.findIndex((key) => !key.startsWith(pathOf(3))),
      0,
    );
  const { result } = await runHeld(api, others);
  expect(result.summary).toMatchObject({
    fetched: 5,
    failed: 5,
    stoppedBy: null,
  });
});

test("when no bill is finished, the one that used most of the allowance is too large", async () => {
  const api = manyBills(3);
  const actions = `${pathOf(2)}/actions`;
  for (let offset = 0; offset < 20; offset++) {
    api[offset === 0 ? actions : `${actions}?offset=${offset}`] = {
      actions: [introduced],
      pagination: {
        next: `https://api.congress.gov${actions}?offset=${offset + 1}&limit=250&format=json`,
      },
    };
  }
  const secondBill = (held: string[]) =>
    Math.max(
      held.findIndex((key) => key.startsWith(pathOf(2))),
      0,
    );
  // All three bills start, and the second spends what the others need.
  const { result, requests } = await runHeld(api, secondBill, 17);
  expect(detailsIn(requests)).toEqual([1, 2, 3]);
  expect(result.summary).toMatchObject({
    fetched: 0,
    failed: 1,
    failedIds: ["119 hr 2: too large"],
    pending: 3,
    stoppedBy: "budget",
  });
});

test("one run stores 300 bills with their actions", async () => {
  const { deps } = setUp(manyBills(300));
  const run = { ...deps, detailConcurrency: undefined };
  expect(await runSource(run, bills)).toEqual(succeeded);
  expect(await latestSummary()).toMatchObject({ fetched: 300, pending: 0 });
  expect(await db.$count(billActions)).toBe(600);
});

test("a bill with more rows than one Postgres statement can take is stored", async () => {
  const api = manyBills(1);
  // 7,000 actions have 70,000 values, and 11,000 cosponsors 66,000.
  addBill(api, 1, {
    actions: Array(7_000).fill(introduced),
    cosponsors: Array(11_000).fill(cosponsor("A000002")),
  });
  expect(await runSource(setUp(api).deps, bills)).toEqual(succeeded);
  expect(await db.$count(billActions)).toBe(7_000);
  expect(await db.$count(billCosponsors)).toBe(11_000);
});

test("a run may send 6,000 requests", () => {
  expect(bills.requestBudget).toBe(6000);
});

test("the end of a Congress leaves the dates of a bill's milestones", async () => {
  const api = manyBills(1);
  addBill(api, 1, { actions: [passedHouseAction, introduced] });
  await runSource(setUp(api).deps, bills);
  const dates = { passedHouseOn: "2026-11-01", passedSenateOn: null };
  expect(await storedBill(1)).toMatchObject({
    stage: "passed-house",
    ...dates,
  });

  api[list119] = page([]);
  await runSource(setUp(api, { now: during120 }).deps, bills);
  expect(await storedBill(1)).toMatchObject({ stage: "died", ...dates });
});

const passedHouseAction: Action = {
  actionDate: "2026-11-01",
  text: "Passed/agreed to in House: On motion to suspend the rules and pass the bill Agreed to by voice vote.",
  type: "Floor",
  actionCode: "8000",
  sourceSystem: { code: 9, name: "Library of Congress" },
};

/**
 * Stores H.R. 1 to `count` as an ingest from before the milestones did. Every tenth bill
 * passed the House.
 */
async function storeWithoutMilestones(count: number) {
  const rows = await db
    .insert(billsTable)
    .values(
      Array.from({ length: count }, (_, index) => ({
        congress: 119,
        type: "hr" as const,
        number: index + 1,
        title: `Bill ${index + 1}`,
        originChamber: "house" as const,
        introducedDate: "2025-01-03",
        listUpdateDate: "2026-12-01",
        needsDetail: false,
        detailVersion: "2026-12-01T08:00:00Z|1|0|0",
      })),
    )
    .returning({ id: billsTable.id, number: billsTable.number });
  const { actionDate, text, type, actionCode } = passedHouseAction;
  await db.insert(billActions).values(
    rows
      .filter(({ number }) => number % 10 === 0)
      .map(({ id }) => ({
        billId: id,
        position: 0,
        actionDate,
        text,
        type,
        actionCode,
      })),
  );
}

const nothingListed: Api = {
  [list119]: page([]),
  [list120]: page([]),
};

/** How many bills have their milestones, and how many of those passed the House. */
async function filledCounts() {
  const filled = (await storedBills()).filter(
    (bill) => bill.milestonesVersion === MILESTONES_VERSION,
  );
  return {
    filled: filled.length,
    passed: filled.filter((bill) => bill.passedHouseOn === "2026-11-01").length,
  };
}

test("a run fills the milestones of bills stored before there were any, once", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  await storeWithoutMilestones(1010);
  // H.R. 1 was filled by other rules, and H.R. 2 was only listed.
  await db
    .update(billsTable)
    .set({
      milestonesVersion: MILESTONES_VERSION + 1,
      becameLawOn: "2026-01-01",
    })
    .where(eq(billsTable.number, 1));
  await db
    .update(billsTable)
    .set({ detailVersion: null })
    .where(eq(billsTable.number, 2));

  expect(await runSource(setUp(nothingListed).deps, bills)).toEqual(succeeded);
  expect(await filledCounts()).toEqual({ filled: 1009, passed: 101 });
  expect(await storedBill(1)).toMatchObject({
    ...noMilestones,
    milestonesVersion: MILESTONES_VERSION,
  });
  expect(await storedBill(2)).toMatchObject(noMilestones);
  expect(log.mock.calls).toEqual([["bills milestones filled for 1009 bills"]]);

  const before = await storedBills();
  expect(await runSource(setUp(nothingListed).deps, bills)).toEqual(succeeded);
  expect(await storedBills()).toEqual(before);
  expect(log).toHaveBeenCalledTimes(1);
});

test("filling stops at the deadline, and the next run continues", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  await storeWithoutMilestones(1010);
  // The clock is read before the first batch and passes the deadline before the second.
  const clock = vi.fn(() => afterDeadline).mockReturnValueOnce(during119);
  await runBills({ clock });
  expect(await filledCounts()).toEqual({ filled: 1000, passed: 100 });
  await runBills();
  expect(await filledCounts()).toEqual({ filled: 1010, passed: 101 });
});

test("milestones filled before a run fails are kept", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  await storeWithoutMilestones(10);
  const { deps } = setUp({ [list119]: status(404) });
  expect(await runSource(deps, bills)).toMatchObject({ status: "failed" });
  expect(await filledCounts()).toEqual({ filled: 10, passed: 1 });
});

/** Runs the source with `overrides` in its context, without a row in `ingest_runs`. */
function runBills(overrides: Partial<SourceContext> = {}) {
  const { deps } = setUp(nothingListed);
  return db.transaction((tx) =>
    bills.run({
      db,
      tx,
      now: during119,
      since: null,
      fetch: deps.fetch,
      congress: deps.createCongressClient(10),
      clock: deps.clock,
      deadline,
      ...overrides,
    }),
  );
}

test("the bills of a batch stay locked from the read to the write", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  await storeWithoutMilestones(10);
  const unlocked: number[] = [];
  // Looks for bills another connection could change, just before each write of a batch.
  const watched = new Proxy(db, {
    get(target, key) {
      if (key !== "transaction") return Reflect.get(target, key);
      return (fill: (batch: Tx) => Promise<unknown>) =>
        db.transaction((batch) =>
          fill(
            new Proxy(batch, {
              get(inner, name) {
                if (name !== "update") return Reflect.get(inner, name);
                return (table: typeof billsTable) => ({
                  set: (values: Partial<typeof billsTable.$inferInsert>) => ({
                    where: async (condition: SQL) => {
                      const free = await db
                        .select({ id: billsTable.id })
                        .from(billsTable)
                        .for("update", { skipLocked: true });
                      unlocked.push(free.length);
                      await batch.update(table).set(values).where(condition);
                    },
                  }),
                });
              },
            }),
          ),
        );
    },
  });
  await runBills({ db: watched });
  // One write for the bills without a date, and one for the bill that passed the House.
  expect(unlocked).toEqual([0, 0]);
  expect(await filledCounts()).toEqual({ filled: 10, passed: 1 });
});

test("a bill that is being written is left for the next run", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  await storeWithoutMilestones(1010);
  await db.transaction(async (other) => {
    await other
      .update(billsTable)
      .set({ title: "Being written" })
      .where(eq(billsTable.number, 1));
    await runBills();
    expect(await filledCounts()).toEqual({ filled: 1009, passed: 101 });
  });
  await runBills();
  expect(await filledCounts()).toEqual({ filled: 1010, passed: 101 });
});
