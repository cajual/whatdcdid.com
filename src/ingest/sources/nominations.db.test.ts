import { readFileSync } from "node:fs";
import { asc, desc, eq } from "drizzle-orm";
import { afterAll, beforeEach, expect, test } from "vitest";
import { createCongressClient } from "../../congress/client";
import { NOMINATION_RULES_VERSION } from "../../congress/nomination-outcome";
import { nominationListPage } from "../../congress/nominations";
import { createDb } from "../../db/client";
import {
  ingestRuns,
  nominationActions,
  nominationPositions,
  nominations as nominationsTable,
} from "../../db/schema";
import { type RunDeps, runSource } from "../run";
import { nominations } from "./nominations";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

const now = new Date("2026-12-31T12:00:00Z");
const deadline = new Date("2026-12-31T12:20:00Z");
const in120th = new Date("2027-01-10T12:00:00Z");

type Entry = {
  citation: string;
  congress: number;
  number: number;
  partNumber: string;
  updateDate: string;
  [field: string]: unknown;
};
type Action = {
  actionCode: string;
  actionDate: string;
  text?: string | undefined;
  type: string;
};
type ListBody = {
  nominations: Entry[];
  pagination: { count: number; next?: string };
};

function fixture<T>(name: string): T {
  const file = new URL(
    `../../../test/fixtures/congress/${name}.json`,
    import.meta.url,
  );
  return JSON.parse(readFileSync(file, "utf8"));
}

const referred: Action = {
  actionCode: "S05120",
  actionDate: "2026-01-13",
  text: "Received in the Senate and referred to the Committee on Finance.",
  type: "IntroReferral",
};
const confirmed: Action = {
  actionCode: "S05310",
  actionDate: "2026-12-20",
  text: "Confirmed by the Senate by Yea-Nay Vote. 50 - 47. Record Vote Number: 331.",
  type: "Floor",
};

/** PN`number` in the list, updated in the minute of its number unless told otherwise. */
function listed(
  number: number,
  {
    part = 0,
    military = false,
    ...fields
  }: { part?: number; military?: boolean; [field: string]: unknown } = {},
): Entry {
  return {
    citation: `PN${number}${part ? `-${part}` : ""}`,
    congress: 119,
    number,
    partNumber: String(part).padStart(2, "0"),
    updateDate: `2026-12-01T10:${String(number).padStart(2, "0")}:00Z`,
    organization: "Department of State",
    receivedDate: "2026-01-13",
    latestAction: { actionDate: "2026-01-13", text: referred.text },
    nominationType: military ? { isMilitary: true } : { isCivilian: true },
    ...(!military && { description: `Person ${number}, to be a Post` }),
    ...fields,
  };
}

const pathOf = ({ citation, congress }: Entry) =>
  `/v3/nomination/${congress}/${citation.slice(2)}`;

/**
 * The API: its list filters on the update time, both ends included, puts the newest first, and
 * turns the order of nominations with one time round in every other request, as the real one
 * does. `overrides` has answers for single paths.
 */
function setUp(
  entries: Entry[],
  {
    actions = {},
    overrides = {},
    pageSize = 250,
    budget,
    at = now,
    clock = () => at,
    onList,
  }: {
    actions?: Record<string, Action[]>;
    overrides?: Record<string, unknown>;
    pageSize?: number;
    budget?: number;
    at?: Date;
    clock?: () => Date;
    /** Called before each answer of the list, with how many there were. */
    onList?: (index: number) => void;
  } = {},
) {
  const requests: string[] = [];
  let lists = 0;
  const answer = (url: URL): unknown => {
    const override = overrides[url.pathname];
    if (override !== undefined) return override;
    const congress = /^\/v3\/nomination\/(\d+)$/.exec(url.pathname)?.[1];
    if (congress) {
      onList?.(lists);
      const reversed = lists++ % 2 === 1;
      const from = url.searchParams.get("fromDateTime") ?? "";
      const to = url.searchParams.get("toDateTime") ?? "9";
      const offset = Number(url.searchParams.get("offset") ?? 0);
      const all = entries.filter(
        ({ updateDate, ...entry }) =>
          String(entry.congress) === congress &&
          updateDate >= from &&
          updateDate <= to,
      );
      if (reversed) all.reverse();
      all.sort((a, b) =>
        a.updateDate === b.updateDate
          ? 0
          : a.updateDate < b.updateDate
            ? 1
            : -1,
      );
      return {
        nominations: all.slice(offset, offset + pageSize),
        pagination: {
          count: all.length,
          ...(offset + pageSize < all.length && {
            next: `https://api.congress.gov${url.pathname}?offset=${offset + pageSize}`,
          }),
        },
      };
    }
    const entry = entries.find((one) =>
      [pathOf(one), `${pathOf(one)}/actions`].includes(url.pathname),
    );
    if (!entry) return undefined;
    const own = actions[entry.citation] ?? [referred];
    if (url.pathname.endsWith("/actions")) {
      return { actions: own, pagination: { count: own.length } };
    }
    return {
      nomination: {
        ...entry,
        nominees: [
          {
            ordinal: 1,
            positionTitle: `Title ${entry.number}`,
            organization: entry.organization,
            nomineeCount: 1,
          },
        ],
      },
    };
  };
  const fakeFetch: typeof fetch = async (input) => {
    const url = new URL(String(input));
    requests.push(url.pathname.replace("/v3/nomination/", "") + url.search);
    const body = answer(url);
    if (body === undefined) throw new Error(`unexpected request: ${url}`);
    return body instanceof Response ? body.clone() : Response.json(body);
  };
  const client = (sourceBudget: number) =>
    createCongressClient({
      fetch: fakeFetch,
      apiKey: "test-key",
      budget: budget ?? sourceBudget,
    });
  const deps: RunDeps = {
    db,
    clock,
    fetch: fakeFetch,
    createCongressClient: client,
    secrets: ["test-key"],
    deadline,
    detailConcurrency: 1,
  };
  return {
    requests,
    client,
    run: () => runSource(deps, nominations),
    details: () =>
      requests.flatMap(
        (path) => /^\d+\/([\d-]+)\?format=json$/.exec(path)?.[1] ?? [],
      ),
  };
}

const rows = () =>
  db
    .select()
    .from(nominationsTable)
    .orderBy(
      asc(nominationsTable.congress),
      asc(nominationsTable.number),
      asc(nominationsTable.partNumber),
    );

async function row(citation: string) {
  const found = (await rows()).find((one) => one.citation === citation);
  if (!found) throw new Error(`${citation} is not stored`);
  return found;
}

const actionsOf = async (citation: string) =>
  db
    .select()
    .from(nominationActions)
    .where(eq(nominationActions.nominationId, (await row(citation)).id))
    .orderBy(asc(nominationActions.position));

const positionsOf = async (citation: string) =>
  db
    .select()
    .from(nominationPositions)
    .where(eq(nominationPositions.nominationId, (await row(citation)).id))
    .orderBy(asc(nominationPositions.ordinal));

beforeEach(async () => {
  await db.execute("truncate table ingest_runs, nominations cascade");
});

afterAll(close);

const tied = "nomination-list.119.one-second";
const pages = ["offset0", "offset250"].map(
  (offset) => `nomination-list.119.${offset}.shortened`,
);

test("paging by offset loses nominations that share an update time", () => {
  const recorded = pages.map((name) => fixture<ListBody>(name));
  const entries = recorded.flatMap(({ nominations: items }) => items);
  const citations = new Set(entries.map(({ citation }) => citation));
  // As many entries as the list says it has, so that counting those would show no gap.
  expect(entries).toHaveLength(recorded[0]?.pagination.count ?? 0);
  expect(citations.size).toBe(16);
  const missed = fixture<ListBody>(tied).nominations.filter(
    ({ citation }) => !citations.has(citation),
  );
  expect(missed.map(({ citation }) => citation).sort()).toEqual([
    "PN1506",
    "PN1508",
  ]);
  const repeated = entries.filter(
    ({ citation }, index) =>
      entries.findIndex((one) => one.citation === citation) !== index,
  );
  expect(
    new Set([...missed, ...repeated].map(({ updateDate }) => updateDate)),
  ).toEqual(new Set(["2026-12-30T16:34:28Z"]));
});

test("a run stores every nomination of the recorded list, also those an offset loses", async () => {
  const all = new Map(
    [...pages, tied]
      .flatMap((name) => fixture<ListBody>(name).nominations)
      .map((entry) => [entry.citation, entry]),
  );
  const api = setUp([...all.values()], { pageSize: 9 });
  // The same list read by offset.
  const byOffset = await api.client(100).getAll(
    "/nomination/119",
    nominationListPage.transform((page) => ({ items: page.entries })),
  );
  expect(byOffset.length).toBeLessThan(18);

  const result = await api.run();
  expect(result).toMatchObject({
    status: "succeeded",
    summary: { listed: 18, rejected: 0, unlisted: 0 },
  });
  expect((await rows()).map(({ citation }) => citation).sort()).toEqual(
    [...all.keys()].sort(),
  );
});

test("a run fails, and stores nothing, if the list has fewer than it says", async () => {
  const entries = [listed(1), listed(2), listed(3)];
  // Each is short by one: by a repeated entry, by a count that is higher.
  const short: ListBody[] = [
    {
      nominations: [listed(3), listed(3), listed(1)],
      pagination: { count: 3 },
    },
    {
      nominations: [listed(3), listed(2), listed(1)],
      pagination: { count: 4 },
    },
  ];
  for (const body of short) {
    const result = await setUp(entries, {
      overrides: { "/v3/nomination/119": body },
    }).run();
    expect(result.status).toBe("failed");
    expect(await rows()).toEqual([]);
  }
});

test("a run fails on a list that is out of order, or has another Congress", async () => {
  for (const items of [
    [listed(1), listed(2)],
    [listed(2, { congress: 118 }), listed(1)],
  ]) {
    const result = await setUp([], {
      overrides: {
        "/v3/nomination/119": {
          nominations: items,
          pagination: { count: items.length },
        },
      },
    }).run();
    expect(result.status).toBe("failed");
    expect(result.error).toContain("out of order");
  }
});

test("a run fails if more nominations share one time than a page has", async () => {
  const updateDate = "2026-12-01T10:00:00Z";
  const entries = [1, 2, 3].map((number) => listed(number, { updateDate }));
  const result = await setUp(entries, { pageSize: 2 }).run();
  expect(result.status).toBe("failed");
  expect(result.error).toContain("does not reach past");
});

test("a run finds a nomination that changes while it reads the list", async () => {
  const entries = [1, 2, 3, 4, 5].map((number) => listed(number));
  const result = await setUp(entries, {
    pageSize: 2,
    onList: (index) => {
      if (index === 1) {
        entries[0] = listed(1, { updateDate: "2026-12-02T00:00:00Z" });
      }
    },
  }).run();
  expect(result).toMatchObject({ status: "succeeded", summary: { listed: 5 } });
  expect((await row("PN1")).listUpdateDate).toBe("2026-12-02T00:00:00Z");
});

test("a run fails on an empty list", async () => {
  expect((await setUp([]).run()).error).toContain("the list is empty");
  await setUp([listed(1)]).run();
  expect((await setUp([]).run()).status).toBe("failed");
  expect(await rows()).toHaveLength(1);
});

test("a new Congress can have none, until some are stored", async () => {
  const old = listed(1);
  const first = await setUp([old], { at: in120th }).run();
  expect(first).toMatchObject({ status: "succeeded", summary: { listed: 1 } });
  await setUp([old, listed(1, { congress: 120 })], { at: in120th }).run();
  expect(await rows()).toHaveLength(2);
  const emptied = await setUp([old], { at: in120th }).run();
  expect(emptied.error).toContain("the list of 120 is empty");
});

test("loads details only for civilian nominations, and actions not for lists", async () => {
  const list = listed(2, { description: undefined });
  const api = setUp([listed(1), list, listed(3, { military: true })], {
    actions: { PN1: [confirmed, referred] },
    overrides: {
      [pathOf(list)]: {
        nomination: {
          ...list,
          isList: true,
          nominees: [
            {
              ordinal: 1,
              introText: "The following-named:",
              nomineeCount: 139,
            },
          ],
        },
      },
    },
  });
  expect(await api.run()).toMatchObject({
    status: "succeeded",
    summary: {
      listed: 3,
      military: 1,
      fetched: 2,
      failed: 0,
      pending: 0,
      stoppedBy: null,
      requests: 4,
    },
  });
  expect(api.requests.map((path) => path.split("?")[0])).toEqual([
    "119",
    "119/2",
    "119/1",
    "119/1/actions",
  ]);
  expect(await row("PN1")).toMatchObject({
    isMilitary: false,
    isList: false,
    outcome: "confirmed",
    outcomeOn: "2026-12-20",
    outcomeVoteSession: 2,
    outcomeVoteNumber: 331,
    rulesVersion: NOMINATION_RULES_VERSION,
    needsDetail: false,
  });
  expect(await actionsOf("PN1")).toMatchObject([
    { position: 0, actionCode: "S05310", actedOn: "2026-12-20" },
    { position: 1, actionCode: "S05120" },
  ]);
  expect(await positionsOf("PN1")).toMatchObject([
    { ordinal: 1, positionTitle: "Title 1", nomineeCount: 1 },
  ]);
  expect(await row("PN2")).toMatchObject({
    isList: true,
    outcome: null,
    rulesVersion: null,
    needsDetail: false,
  });
  expect(await positionsOf("PN2")).toMatchObject([
    {
      positionTitle: null,
      introText: "The following-named:",
      nomineeCount: 139,
    },
  ]);
  expect(await row("PN3")).toMatchObject({
    isMilitary: true,
    isList: null,
    rulesVersion: null,
    needsDetail: false,
    description: null,
  });
});

test("stores every post of a nomination, and what the record leaves out as null", async () => {
  const entry = listed(1, { latestAction: undefined });
  const body = (titles: (string | number)[]) => ({
    [pathOf(entry)]: {
      nomination: {
        ...entry,
        nominees: titles.map((positionTitle, index) => ({
          ordinal: index + 1,
          positionTitle,
          organization: `Bank ${index + 1}`,
          nomineeCount: 1,
        })),
      },
    },
  });
  await setUp([entry], {
    actions: { PN1: [{ ...confirmed, text: undefined }] },
    overrides: body(["Governor", "Alternate Governor", "Director"]),
  }).run();
  expect(await row("PN1")).toMatchObject({
    latestActionOn: null,
    latestActionText: null,
    outcome: "confirmed",
    outcomeVoteSession: null,
    outcomeVoteNumber: null,
  });
  expect((await actionsOf("PN1"))[0]?.text).toBeNull();
  expect(
    (await positionsOf("PN1")).map(({ positionTitle }) => positionTitle),
  ).toEqual(["Governor", "Alternate Governor", "Director"]);

  // A malformed title keeps the stored one, and a post that is gone goes.
  entry.updateDate = "2026-12-02T00:00:00Z";
  const result = await setUp([entry], { overrides: body([7, "Deputy"]) }).run();
  expect(result.summary).toMatchObject({ malformedPositionFields: 1 });
  expect(
    (await positionsOf("PN1")).map(({ positionTitle }) => positionTitle),
  ).toEqual(["Governor", "Deputy"]);
});

test("a run that reaches its budget leaves the rest to the next one", async () => {
  const entries = [1, 2, 3].map((number) => listed(number));
  const first = setUp(entries, { budget: 4 });
  expect(await first.run()).toMatchObject({
    status: "succeeded",
    summary: { listed: 3, fetched: 1, pending: 2, stoppedBy: "budget" },
  });
  expect(first.details()).toEqual(["3"]);
  const second = setUp(entries);
  expect(await second.run()).toMatchObject({
    summary: { fetched: 2, pending: 0, stoppedBy: null },
  });
  expect(second.details()).toEqual(["2", "1"]);
  // With nothing changed, a run is the list.
  const third = setUp(entries);
  await third.run();
  expect(third.requests).toHaveLength(1);
});

test("a run past the deadline still stores the list", async () => {
  const result = await setUp([listed(1)], { clock: () => deadline }).run();
  expect(result).toMatchObject({
    status: "succeeded",
    summary: { listed: 1, fetched: 0, pending: 1, stoppedBy: "deadline" },
  });
  expect(await row("PN1")).toMatchObject({
    needsDetail: true,
    outcome: null,
    rulesVersion: null,
  });
});

test("loads a nomination again when its update time changes", async () => {
  await setUp([listed(1), listed(2)]).run();
  const changed = listed(1, { updateDate: "2026-12-20T00:00:00Z" });
  const api = setUp([listed(2), changed], {
    actions: { PN1: [confirmed, referred] },
  });
  await api.run();
  expect(api.details()).toEqual(["1"]);
  expect((await row("PN1")).outcome).toBe("confirmed");
  expect(await actionsOf("PN1")).toHaveLength(2);
});

test.each([
  ["an answer about another nomination", { number: 2 }],
  ["an answer older than the list", { updateDate: "2026-11-01T00:00:00Z" }],
])("does not store %s", async (_name, changes) => {
  const entry = listed(1);
  const result = await setUp([entry], {
    overrides: { [pathOf(entry)]: { nomination: { ...entry, ...changes } } },
  }).run();
  expect(result.summary).toMatchObject({
    fetched: 0,
    failed: 1,
    pending: 1,
    failedIds: ["119 PN1: mismatch"],
  });
  expect(await row("PN1")).toMatchObject({
    needsDetail: true,
    detailFailedAt: now,
    rulesVersion: null,
  });
});

test.each([
  ["no actions", { actions: [], pagination: { count: 0 } }],
  ["part of the actions", { actions: [referred], pagination: { count: 2 } }],
])("does not take a nomination with %s as unfinished", async (_name, body) => {
  const entry = listed(1);
  const result = await setUp([entry], {
    overrides: { [`${pathOf(entry)}/actions`]: body },
  }).run();
  expect(result.summary).toMatchObject({ failed: 1, pending: 1 });
  expect((await row("PN1")).rulesVersion).toBeNull();
});

test("an entry that cannot be read is counted, and leaves the stored one", async () => {
  await setUp([listed(1), listed(2)]).run();
  const before = await row("PN1");
  const result = await setUp([
    listed(1, { receivedDate: "?" }),
    listed(2),
  ]).run();
  expect(result).toMatchObject({
    status: "succeeded",
    summary: { listed: 2, rejected: 1, unlisted: 0 },
  });
  expect(await row("PN1")).toEqual(before);
  const none = await setUp([listed(1, { receivedDate: "?" })]).run();
  expect(none.error).toContain("none of the 1 listed");
});

test("a malformed field keeps the stored value, and an empty one replaces it", async () => {
  await setUp([listed(1), listed(2)]).run();
  const result = await setUp([
    listed(1, { organization: 7, description: 7, latestAction: 7 }),
    listed(2, { organization: null, description: "", latestAction: null }),
  ]).run();
  expect(result.summary).toMatchObject({
    malformedOrganizations: 1,
    malformedDescriptions: 1,
    malformedLatestActions: 1,
  });
  expect(await row("PN1")).toMatchObject({
    organization: "Department of State",
    description: "Person 1, to be a Post",
    latestActionOn: "2026-01-13",
  });
  expect(await row("PN2")).toMatchObject({
    organization: null,
    description: null,
    latestActionOn: null,
  });
});

test("counts stored nominations that the list no longer has, those split apart", async () => {
  await setUp([listed(1), listed(2), listed(3)]).run();
  const result = await setUp([
    listed(3),
    listed(1, { part: 1 }),
    listed(1, { part: 2 }),
  ]).run();
  expect(result.summary).toMatchObject({ listed: 3, split: 1, unlisted: 1 });
  expect(await rows()).toHaveLength(5);
});

test("a run reads stored outcomes again when the rules have changed", async () => {
  await setUp([listed(1)], { actions: { PN1: [confirmed] } }).run();
  await db
    .update(nominationsTable)
    .set({ outcome: "returned", rulesVersion: 0 });
  const api = setUp([listed(1)]);
  await api.run();
  expect(api.requests).toHaveLength(1);
  expect(await row("PN1")).toMatchObject({
    outcome: "confirmed",
    rulesVersion: NOMINATION_RULES_VERSION,
  });
});

test("a fault in most details fails the run", async () => {
  const entries = Array.from({ length: 12 }, (_, index) => listed(index + 1));
  const result = await setUp(entries, {
    overrides: Object.fromEntries(
      entries.map((entry) => [pathOf(entry), { nomination: {} }]),
    ),
  }).run();
  expect(result.status).toBe("failed");
  expect(await rows()).toEqual([]);
  const [run] = await db
    .select()
    .from(ingestRuns)
    .orderBy(desc(ingestRuns.id))
    .limit(1);
  expect(run?.status).toBe("failed");
});
