import { readFileSync } from "node:fs";
import { asc, desc, eq } from "drizzle-orm";
import { afterAll, beforeEach, expect, test } from "vitest";
import { z } from "zod";
import { createCongressClient } from "../../congress/client";
import { NOMINATION_RULES_VERSION } from "../../congress/nomination-outcome";
import {
  nominationCitation,
  nominationListPage,
} from "../../congress/nominations";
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
    /** By citation. A function gives those that pages of a size have. */
    actions?: Record<string, Action[] | ((limit: number) => Action[])>;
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
    const limit = Number(url.searchParams.get("limit") ?? 250);
    const given = actions[entry.citation] ?? [referred];
    const own = typeof given === "function" ? given(limit) : given;
    if (url.pathname.endsWith("/actions")) {
      const offset = Number(url.searchParams.get("offset") ?? 0);
      return {
        actions: own.slice(offset, offset + limit),
        pagination: { count: own.length },
      };
    }
    return {
      nomination: {
        ...entry,
        actions: { count: own.length },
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
    z
      .object({ pagination: z.object({ next: z.string().optional() }) })
      .transform(({ pagination: { next } }) => (next ? { next } : {}))
      .and(nominationListPage.transform(({ entries }) => ({ items: entries }))),
  );
  // As many entries as there are nominations, so that counting those would show no gap.
  expect(byOffset).toHaveLength(18);
  expect(
    new Set(byOffset.map(({ key }) => nominationCitation(key))).size,
  ).toBeLessThan(18);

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

test("a run reads all nominations of one time, also if a page does not hold them", async () => {
  const updateDate = "2026-12-01T10:05:00Z";
  const tiedOnes = [11, 12, 13, 14, 15, 16, 17].map((number) =>
    listed(number, { updateDate }),
  );
  const [older, newer] = [
    [1, 2, 3, 4].map((number) => listed(number)),
    listed(20),
  ];
  // At the end of the list, at its start, and with others on both sides.
  for (const entries of [
    tiedOnes,
    [...tiedOnes, ...older],
    [newer, ...tiedOnes, ...older],
  ]) {
    await db.execute("truncate table nominations cascade");
    const result = await setUp(entries, { pageSize: 3 }).run();
    expect(result).toMatchObject({
      status: "succeeded",
      summary: { listed: entries.length },
    });
    expect(await rows()).toHaveLength(entries.length);
  }
});

test("a run fails if one time never gives all it counts", async () => {
  const updateDate = "2026-12-01T10:00:00Z";
  const api = setUp([], {
    overrides: {
      "/v3/nomination/119": {
        nominations: [3, 2, 1].map((number) => listed(number, { updateDate })),
        pagination: { count: 4 },
      },
    },
  });
  const result = await api.run();
  expect(result.status).toBe("failed");
  expect(result.error).toContain(updateDate);
  expect(api.requests.length).toBeLessThan(20);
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

const later = (minute: number) =>
  `2026-12-02T00:${String(minute).padStart(2, "0")}:00Z`;

test("new nominations cannot hide one that moves while a run reads the list", async () => {
  const entries = [1, 2, 3, 4, 5, 6].map((number) => listed(number));
  await setUp(entries).run();
  const result = await setUp(entries, {
    pageSize: 3,
    onList: (index) => {
      if (index !== 1) return;
      entries[0] = listed(1, { updateDate: later(1) });
      for (const number of [11, 12, 13]) {
        entries.push(listed(number, { updateDate: later(number) }));
      }
    },
  }).run();
  expect(result).toMatchObject({
    status: "succeeded",
    summary: { listed: 9, unlisted: 0 },
  });
  expect((await row("PN1")).listUpdateDate).toBe(later(1));
});

test("a run finds what changes while it pages through the changes", async () => {
  const entries = [1, 2, 3, 4, 5].map((number) => listed(number));
  const move = (number: number, minute: number) => {
    entries[number - 1] = listed(number, { updateDate: later(minute) });
  };
  const api = setUp(entries, {
    pageSize: 2,
    onList: (index) => {
      if (index === 1) for (const number of [1, 2, 3]) move(number, number);
      // Between the two pages of the changes.
      if (index === 3) move(1, 4);
    },
  });
  expect(await api.run()).toMatchObject({
    status: "succeeded",
    summary: { listed: 5 },
  });
  expect((await row("PN1")).listUpdateDate).toBe(later(4));
});

test("a run fails if a page has one nomination twice", async () => {
  const result = await setUp([], {
    overrides: {
      "/v3/nomination/119": {
        nominations: [listed(2), listed(2), listed(1)],
        pagination: { count: 2 },
      },
    },
  }).run();
  expect(result.error).toContain("twice");
});

test("a run fails on an empty list", async () => {
  expect((await setUp([]).run()).error).toContain("the list is empty");
  await setUp([listed(1)]).run();
  expect((await setUp([]).run()).status).toBe("failed");
  expect(await rows()).toHaveLength(1);
});

test.each([
  ["the recorded answer", () => fixture("nomination-list.120.empty")],
  ["a 404", () => Response.json({ error: "Not found" }, { status: 404 })],
])("a Congress without nominations can answer with %s", async (_, answer) => {
  const old = listed(1);
  const overrides = { "/v3/nomination/120": answer() };
  const api = setUp([old], { at: in120th, overrides });
  expect(await api.run()).toMatchObject({
    status: "succeeded",
    summary: { listed: 1 },
  });
  // Not once some are stored.
  await setUp([old, listed(1, { congress: 120 })], { at: in120th }).run();
  const result = await setUp([old], { at: in120th, overrides }).run();
  expect(result.error).toContain("the list of 120 is empty");
  expect(await rows()).toHaveLength(2);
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
    "119/1",
    "119/1/actions",
    "119/2",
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
        actions: { count: 1 },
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

  // The first post can now be another one, so a malformed title does not keep the stored one.
  entry.updateDate = "2026-12-02T00:00:00Z";
  const result = await setUp([entry], { overrides: body([7, "Deputy"]) }).run();
  expect(result.summary).toMatchObject({ malformedPositionFields: 1 });
  expect(
    (await positionsOf("PN1")).map(({ positionTitle }) => positionTitle),
  ).toEqual([null, "Deputy"]);
});

test("a run that reaches its budget leaves the rest to the next one", async () => {
  const entries = [1, 2, 3].map((number) => listed(number));
  const first = setUp(entries, { budget: 4 });
  expect(await first.run()).toMatchObject({
    status: "succeeded",
    summary: { listed: 3, fetched: 1, pending: 2, stoppedBy: "budget" },
  });
  expect(first.details()).toEqual(["1"]);
  const second = setUp(entries);
  expect(await second.run()).toMatchObject({
    summary: { fetched: 2, pending: 0, stoppedBy: null },
  });
  expect(second.details()).toEqual(["2", "3"]);
  // With nothing changed, a run is the list.
  const third = setUp(entries);
  await third.run();
  expect(third.requests).toHaveLength(1);
});

test("newer changes cannot hold up the oldest ones", async () => {
  const entries = [1, 2, 3, 4, 5].map((number) => listed(number));
  const loaded: string[][] = [];
  for (let run = 0; run < 3; run++) {
    // The list and two nominations.
    const api = setUp(entries, { budget: 5 });
    await api.run();
    loaded.push(api.details());
    for (const number of [1, 2]) {
      entries[number - 1] = listed(number, {
        updateDate: later(10 * run + number),
      });
    }
  }
  expect(loaded).toEqual([
    ["1", "2"],
    ["3", "4"],
    ["5", "1"],
  ]);
});

test("names only the first nominations that the list no longer has", async () => {
  const entries = Array.from({ length: 13 }, (_, index) => listed(index + 1));
  await setUp(entries).run();
  const { summary } = await setUp(entries.slice(0, 1)).run();
  expect(summary).toMatchObject({ unlisted: 12 });
  expect(summary?.unlistedIds).toEqual(
    [2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((number) => `119 PN${number}`),
  );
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
  ["day", { actionDate: "2026-12-20", text: referred.text }],
  ["text", { actionDate: "2026-01-13", text: "Other words." }],
])(
  "loads a nomination again when only the %s of its latest action changes",
  async (_, latestAction) => {
    await setUp([listed(1), listed(2)]).run();
    const api = setUp([listed(1, { latestAction }), listed(2)]);
    await api.run();
    expect(api.details()).toEqual(["1"]);
  },
);

test("a nomination that becomes military keeps nothing of its detail", async () => {
  await setUp([listed(1), listed(2)], {
    actions: { PN1: [confirmed, referred] },
  }).run();
  const api = setUp([listed(1, { military: true }), listed(2)]);
  expect((await api.run()).summary).toMatchObject({
    military: 1,
    outcomesRead: 1,
  });
  expect(await row("PN1")).toMatchObject({
    isMilitary: true,
    isList: null,
    outcome: null,
    outcomeOn: null,
    outcomeVoteSession: null,
    outcomeVoteNumber: null,
    rulesVersion: null,
    needsDetail: false,
  });
  expect(await actionsOf("PN1")).toEqual([]);
  expect(await positionsOf("PN1")).toEqual([]);
  // And back again.
  const back = setUp([listed(1), listed(2)]);
  await back.run();
  expect(back.details()).toEqual(["1"]);
});

test("counts what the rules may have read wrongly, where the outcome is current", async () => {
  const unknown = {
    ...referred,
    actionCode: "S09999",
    actionDate: "2026-12-21",
  };
  const final = { actionDate: "2026-12-21", text: confirmed.text };
  const list = listed(4, { latestAction: final });
  const entries = [
    listed(1),
    listed(2, { latestAction: final }),
    listed(3),
    list,
    // It waits, because its actions do not have the latest one yet.
    listed(5, { latestAction: final }),
  ];
  const { summary } = await setUp(entries, {
    actions: {
      PN1: [unknown, confirmed, referred],
      PN2: [{ ...unknown, text: final.text }],
      PN3: [confirmed, { ...unknown, actionDate: "2026-12-19" }, referred],
    },
    overrides: {
      [pathOf(list)]: { nomination: { ...list, isList: true } },
    },
  }).run();
  expect(summary).toMatchObject({
    outcomesRead: 3,
    unknownAfterOutcome: 1,
    outcomeOnlyInText: 1,
  });
});

test("does not store an answer about another nomination", async () => {
  const entry = listed(1);
  const result = await setUp([entry], {
    overrides: { [pathOf(entry)]: { nomination: { ...entry, number: 2 } } },
  }).run();
  expect(result.summary).toMatchObject({
    fetched: 0,
    failed: 1,
    lagging: 0,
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
  ["fewer than their own page counts", 2, 1],
  ["fewer than the detail counts", 1, 2],
  ["of which the detail says nothing", 1, undefined],
])(
  "waits for a nomination with actions that are %s",
  async (_, count, inDetail) => {
    const entry = listed(1);
    const result = await setUp([entry], {
      overrides: {
        [pathOf(entry)]: {
          nomination: {
            ...entry,
            ...(inDetail !== undefined && { actions: { count: inDetail } }),
          },
        },
        [`${pathOf(entry)}/actions`]: {
          actions: [referred],
          pagination: { count },
        },
      },
    }).run();
    expect(result.summary).toMatchObject({
      fetched: 0,
      failed: 0,
      lagging: 1,
      laggingIds: ["119 PN1: other number of actions"],
      pending: 1,
    });
    expect(await row("PN1")).toMatchObject({
      needsDetail: true,
      rulesVersion: null,
    });
  },
);

const news = { actionDate: "2026-12-20", text: "News." };
const newsAction: Action = { ...confirmed, text: news.text };

test("a detail without the action that the list has waits, and is not a failure", async () => {
  const [old, empty, good] = [
    listed(1, { latestAction: news }),
    listed(2),
    listed(3),
  ];
  const result = await setUp([old, empty, good], {
    actions: { PN2: [] },
  }).run();
  expect(result.summary).toMatchObject({
    fetched: 1,
    failed: 0,
    lagging: 2,
    laggingIds: ["119 PN1: without the latest action", "119 PN2: no actions"],
    pending: 2,
  });
  for (const citation of ["PN1", "PN2"]) {
    expect(await row(citation)).toMatchObject({
      needsDetail: true,
      detailFailedAt: now,
      rulesVersion: null,
    });
  }
  // They come after a nomination that changed, so that they cannot hold it up.
  const changed = listed(3, { updateDate: "2026-12-30T00:00:00Z" });
  const next = setUp([old, empty, changed], {
    actions: { PN1: [newsAction, referred] },
  });
  expect((await next.run()).summary).toMatchObject({ fetched: 3, lagging: 0 });
  expect(next.details()[0]).toBe("3");
});

test("stores a complete detail whose own update time is behind the list", async () => {
  const before = listed(1);
  await setUp([before]).run();
  const moved = listed(1, {
    updateDate: "2026-12-30T16:34:28Z",
    latestAction: news,
  });
  const api = setUp([moved], {
    actions: { PN1: [newsAction, referred] },
    overrides: {
      [pathOf(moved)]: { nomination: { ...before, actions: { count: 2 } } },
    },
  });
  expect((await api.run()).summary).toMatchObject({
    fetched: 1,
    lagging: 0,
    pending: 0,
  });
  expect(await row("PN1")).toMatchObject({
    outcome: "confirmed",
    listUpdateDate: "2026-12-30T16:34:28Z",
  });
  // It is not asked for again until the list moves.
  await api.run();
  expect(api.details()).toEqual(["1"]);
});

test("reads all actions of a nomination that has more than a page", async () => {
  const many = Array.from({ length: 251 }, (_, index) => ({
    ...referred,
    text: index === 250 ? referred.text : `Words ${index}.`,
  }));
  const result = await setUp([listed(1)], { actions: { PN1: many } }).run();
  expect(result.summary).toMatchObject({ fetched: 1, lagging: 0, requests: 4 });
  expect((await actionsOf("PN1")).map(({ text }) => text)).toEqual(
    many.map(({ text }) => text),
  );
});

const manyActions = (last: string) =>
  Array.from({ length: 251 }, (_, index) => ({
    ...referred,
    text: { 249: referred.text, 250: last }[index] ?? `Words ${index}.`,
  }));

test("a detail waits if its pages repeat an action that another reading has once", async () => {
  const result = await setUp([listed(1)], {
    actions: {
      // Pages of 250 give one action of the first again, in place of the last one.
      PN1: (limit) => manyActions(limit === 250 ? "Words 7." : "Words 250."),
    },
  }).run();
  expect(result.summary).toMatchObject({
    fetched: 0,
    failed: 0,
    lagging: 1,
    laggingIds: ["119 PN1: an action on two pages"],
    pending: 1,
  });
});

test("stores two equal actions on different pages that another reading has too", async () => {
  const result = await setUp([listed(1)], {
    actions: { PN1: manyActions("Words 7.") },
  }).run();
  expect(result.summary).toMatchObject({ fetched: 1, lagging: 0, requests: 6 });
  const texts = (await actionsOf("PN1")).map(({ text }) => text);
  expect(texts).toHaveLength(251);
  expect(texts.filter((text) => text === "Words 7.")).toHaveLength(2);
});

test("without words in the list, a new update time alone leaves nothing waiting", async () => {
  const latestAction = { actionDate: confirmed.actionDate };
  const actions = { PN1: [confirmed, referred] };
  await setUp([listed(1, { latestAction })], { actions }).run();
  const moved = listed(1, { latestAction, updateDate: later(1) });
  // One with fewer actions than are stored is still behind.
  const short = await setUp([moved], { actions: { PN1: [confirmed] } }).run();
  expect(short.summary).toMatchObject({ fetched: 0, lagging: 1 });
  const result = await setUp([moved], { actions }).run();
  expect(result.summary).toMatchObject({
    fetched: 1,
    lagging: 0,
    pending: 0,
    outcomesRead: 1,
  });
  expect(await row("PN1")).toMatchObject({
    needsDetail: false,
    outcome: "confirmed",
    listUpdateDate: later(1),
  });
});

test("without words in the list, a detail must have news of that day", async () => {
  const day = confirmed.actionDate;
  const cloture = {
    ...referred,
    actionCode: "S05240",
    actionDate: day,
    text: "Cloture invoked.",
  };
  const before = [cloture, referred];
  await setUp([listed(1, { latestAction: cloture })], {
    actions: { PN1: before },
  }).run();
  // Confirmed on the day of the cloture vote, and the detail does not have it yet.
  const entry = listed(1, {
    updateDate: later(1),
    latestAction: { actionDate: day },
  });
  // Not in a later run either, when the list has nothing new any more.
  for (let run = 0; run < 2; run++) {
    const stale = await setUp([entry], { actions: { PN1: before } }).run();
    expect(stale.summary).toMatchObject({
      fetched: 0,
      failed: 0,
      lagging: 1,
      laggingIds: ["119 PN1: without the latest action"],
    });
    expect(await row("PN1")).toMatchObject({
      needsDetail: true,
      outcome: null,
      listUpdateDate: later(1),
      latestActionText: cloture.text,
    });
  }

  const fresh = await setUp([entry], {
    actions: { PN1: [confirmed, ...before] },
  }).run();
  expect(fresh.summary).toMatchObject({ fetched: 1, lagging: 0 });
  expect(await row("PN1")).toMatchObject({
    needsDetail: false,
    outcome: "confirmed",
    latestActionOn: day,
    latestActionText: null,
  });
});

test("without words in the list, the newest action must be of that day", async () => {
  const latestAction = { actionDate: referred.actionDate };
  const entries = [listed(1, { latestAction }), listed(2, { latestAction })];
  const result = await setUp(entries, {
    actions: { PN1: [confirmed, referred] },
  }).run();
  // PN2 has none stored yet, so that its actions are news.
  expect(result.summary).toMatchObject({
    fetched: 1,
    laggingIds: ["119 PN1: without the latest action"],
  });
});

test("a bulk update that the details have not caught up with keeps the list", async () => {
  const before = Array.from({ length: 265 }, (_, index) =>
    listed(index + 1, { updateDate: "2026-12-01T10:00:00Z" }),
  );
  const options = { pageSize: 300, budget: 1000 };
  await setUp(before, options).run();
  const moved = before.map((entry) => ({
    ...entry,
    updateDate: "2026-12-30T16:34:28Z",
    latestAction: news,
  }));
  const api = setUp(moved, options);
  for (let run = 0; run < 2; run++) {
    expect(await api.run()).toMatchObject({
      status: "succeeded",
      summary: {
        listed: 265,
        fetched: 0,
        failed: 0,
        lagging: 265,
        pending: 265,
        stoppedBy: null,
      },
    });
  }
  const stored = await rows();
  expect(new Set(stored.map(({ listUpdateDate }) => listUpdateDate))).toEqual(
    new Set(["2026-12-30T16:34:28Z"]),
  );
  // What was loaded before stays.
  expect(stored.every(({ rulesVersion }) => rulesVersion !== null)).toBe(true);
});

test("ten failures among more details that lag do not fail the run", async () => {
  const broken = Array.from({ length: 10 }, (_, index) => listed(index + 1));
  const behind = Array.from({ length: 11 }, (_, index) =>
    listed(index + 11, { latestAction: news }),
  );
  const result = await setUp([...broken, ...behind], {
    overrides: Object.fromEntries(
      broken.map((entry) => [pathOf(entry), { nomination: {} }]),
    ),
  }).run();
  expect(result).toMatchObject({
    status: "succeeded",
    summary: { listed: 21, failed: 10, newFailures: 10, lagging: 11 },
  });
  expect(await rows()).toHaveLength(21);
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
  expect(result.summary).toMatchObject({
    listed: 3,
    split: 1,
    unlisted: 1,
    unlistedIds: ["119 PN2"],
  });
  expect(await rows()).toHaveLength(5);
});

test("a run reads stored outcomes again when the rules have changed", async () => {
  await setUp([listed(1)], { actions: { PN1: [confirmed, referred] } }).run();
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
