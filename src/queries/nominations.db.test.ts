import { afterAll, beforeEach, expect, test } from "vitest";
import { addVote, cast } from "../../test/db/votes";
import { createDb } from "../db/client";
import {
  ingestRuns,
  nominationActions,
  nominationPositions,
  nominations,
} from "../db/schema";
import { nominationStates, nominationsPage } from "./nominations";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

type Fields = Partial<typeof nominations.$inferInsert> & {
  codes?: (string | null)[];
  titles?: string[];
};

/** A civilian nomination of one person, loaded and without an outcome unless `fields` say more. */
async function add(
  number: number,
  { codes = ["S05120"], titles = ["Judge"], ...fields }: Fields = {},
) {
  const part = fields.partNumber ?? 0;
  const [row] = await db
    .insert(nominations)
    .values({
      congress: 119,
      number,
      partNumber: part,
      citation: `PN${number}${part ? `-${part}` : ""}`,
      isMilitary: false,
      isList: false,
      organization: "The Judiciary",
      receivedOn: "2026-02-01",
      rulesVersion: 1,
      listUpdateDate: "2026-12-01T00:00:00Z",
      needsDetail: false,
      ...fields,
    })
    .returning({ id: nominations.id });
  if (!row) throw new Error("not stored");
  const nominationId = row.id;
  for (const [position, actionCode] of codes.entries()) {
    await db.insert(nominationActions).values({
      nominationId,
      position,
      actionCode,
      actedOn: "2026-02-01",
    });
  }
  for (const [index, positionTitle] of titles.entries()) {
    await db
      .insert(nominationPositions)
      .values({ nominationId, ordinal: index + 1, positionTitle });
  }
}

const military = { isMilitary: true, isList: null, rulesVersion: null };
const listedOnly = { isList: null, rulesVersion: null, needsDetail: true };
const confirmed = {
  outcome: "confirmed",
  outcomeOn: "2026-12-20",
} as const;

const show = (
  filters: Partial<Parameters<typeof nominationsPage>[1]> = {},
  congress = 119,
) => nominationsPage(db, { congress, page: 1, ...filters });

const citations = (page: Awaited<ReturnType<typeof show>>) =>
  page.list.items.map(({ citation }) => citation);

beforeEach(async () => {
  await db.execute("truncate table ingest_runs, nominations, votes cascade");
});

afterAll(close);

async function addOneOfEach() {
  await add(1, confirmed);
  await add(2, { outcome: "rejected", outcomeOn: "2026-12-20" });
  await add(3, { outcome: "withdrawn", outcomeOn: "2026-12-20" });
  await add(4, { outcome: "returned", outcomeOn: "2026-01-03" });
  await add(5, { organization: "Peace Corps" });
  await add(6, { isList: true, rulesVersion: null, organization: null });
  await add(7, { ...listedOnly, organization: "Peace Corps" });
  await add(8, military);
  await add(9, { ...confirmed, congress: 120 });
}

test("every nomination is counted once, and every number is that of its list", async () => {
  await addOneOfEach();
  const all = await show();
  expect(all.stateCounts).toEqual(
    nominationStates.map((state) => ({ state, count: 1 })),
  );
  expect(all).toMatchObject({
    civilian: 7,
    military: 1,
    withoutOrganization: 1,
    organizations: ["Peace Corps", "The Judiciary"],
    list: { total: 7, pages: 1 },
  });
  expect(citations(all)).toHaveLength(7);
  for (const organization of [undefined, ...all.organizations]) {
    const { stateCounts, list } = await show({ organization });
    expect(stateCounts.reduce((sum, { count }) => sum + count, 0)).toBe(
      list.total,
    );
    for (const { state, count } of stateCounts) {
      const filtered = await show({ organization, state });
      expect(filtered.list.total).toBe(count);
      expect(filtered.list.items).toHaveLength(count);
      expect(filtered.list.items.every((row) => row.state === state)).toBe(
        true,
      );
      expect(filtered.stateCounts).toEqual(stateCounts);
    }
  }
});

test("the newest comes first, and every one is on exactly one page", async () => {
  await add(60, { receivedOn: "2026-03-01" });
  for (let number = 1; number <= 51; number++) await add(number);
  await add(51, { partNumber: 2 });
  // Whole, and so not counted beside its part.
  const first = await show();
  const second = await show({ page: 2 });
  expect(citations(first).slice(0, 3)).toEqual(["PN60", "PN51-2", "PN50"]);
  expect(first.list).toMatchObject({ total: 52, pages: 2 });
  expect(citations(first)).toHaveLength(50);
  expect(new Set([...citations(first), ...citations(second)]).size).toBe(52);
  expect(await show({ page: 3 })).toMatchObject({
    list: { items: [], total: 52, page: 3 },
  });
});

test("a nomination that was split gives way to its parts", async () => {
  await add(1);
  await add(1, { partNumber: 1 });
  await add(1, { partNumber: 2 });
  await add(1, { congress: 120 });
  expect(citations(await show())).toEqual(["PN1-1", "PN1-2"]);
  expect(citations(await show({}, 120))).toEqual(["PN1"]);
});

test("names the vote, and says if this site has it from that day", async () => {
  const decided = { ...confirmed, outcomeVoteSession: 2 };
  await add(1, { ...decided, outcomeVoteNumber: 331 });
  await add(2, { ...decided, outcomeVoteNumber: 332 });
  await add(3, { ...decided, outcomeVoteNumber: 333 });
  await add(4, confirmed);
  const senate = { chamber: "senate", session: 2 } as const;
  await addVote(db, 331, cast("R", 1, "yea"), {
    ...senate,
    votedOn: "2026-12-20",
  });
  await addVote(db, 332, cast("R", 1, "yea"), {
    ...senate,
    votedOn: "2026-12-19",
  });
  await addVote(db, 333, cast("R", 1, "yea"), {
    votedOn: "2026-12-20",
    session: 2,
  });
  const { list } = await show();
  expect(list.items.map(({ vote }) => vote)).toEqual([
    null,
    { session: 2, number: 333, isStored: false },
    { session: 2, number: 332, isStored: false },
    { session: 2, number: 331, isStored: true },
  ]);
});

test("gives every post of a nomination, in order", async () => {
  await add(1, { titles: ["Governor", "Alternate Governor"] });
  await add(2, { titles: [] });
  const { list } = await show();
  expect(
    list.items.map(({ posts }) => posts.map((post) => post.positionTitle)),
  ).toEqual([[], ["Governor", "Alternate Governor"]]);
});

test("counts what may have another outcome than it shows", async () => {
  await add(1, { ...confirmed, needsDetail: true });
  await add(2, listedOnly);
  await add(3, { codes: ["S05120", "S09999"] });
  await add(4, { codes: [null] });
  await add(5, { ...confirmed, codes: ["S05310", "S09999"] });
  const page = await show();
  expect(page).toMatchObject({ updatesWaiting: 1, unknownActions: 2 });
  expect(
    page.list.items
      .filter(({ updateWaiting }) => updateWaiting)
      .map(({ citation }) => citation),
  ).toEqual(["PN1"]);
});

test("an unknown filter or Congress gives an empty list and not everything", async () => {
  await add(1);
  expect((await show({ organization: "None" })).list.total).toBe(0);
  // @ts-expect-error a value the type rules out
  expect((await show({ state: "vacant" })).list.total).toBe(0);
  for (const congress of [120, 1.5, -1]) {
    expect(await show({}, congress)).toMatchObject({
      civilian: 0,
      military: 0,
      list: { total: 0 },
    });
  }
});

test("takes the time and the gaps from the last run that succeeded", async () => {
  expect(await show()).toMatchObject({
    updated: null,
    gaps: { rejected: 0, malformedOrganizations: 0, unlisted: 0 },
  });
  const finishedAt = new Date("2026-12-30T00:00:00Z");
  const run = { source: "nominations", startedAt: finishedAt };
  await db.insert(ingestRuns).values([
    {
      ...run,
      status: "succeeded",
      finishedAt: new Date("2026-12-29T00:00:00Z"),
      summary: { rejected: 9 },
    },
    {
      ...run,
      status: "succeeded",
      finishedAt,
      summary: { rejected: 2, malformedOrganizations: 1, unlisted: 3 },
    },
    { ...run, status: "failed", finishedAt: new Date("2026-12-31T00:00:00Z") },
  ]);
  expect(await show()).toMatchObject({
    updated: finishedAt,
    gaps: { rejected: 2, malformedOrganizations: 1, unlisted: 3 },
  });
});
