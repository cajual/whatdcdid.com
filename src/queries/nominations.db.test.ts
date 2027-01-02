import { afterAll, beforeEach, expect, test } from "vitest";
import { addVote, cast } from "../../test/db/votes";
import { createDb } from "../db/client";
import {
  ingestRuns,
  nominationActions,
  nominationPositions,
  nominations,
} from "../db/schema";
import {
  hasNominationsUnder,
  hasNominationVotes,
  nominationStates,
  nominationsPage,
  nominationsSummary,
} from "./nominations";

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

const addRun = (summary: Record<string, unknown>) =>
  db.insert(ingestRuns).values({
    source: "nominations",
    status: "succeeded",
    startedAt: new Date("2026-12-30T00:00:00Z"),
    finishedAt: new Date("2026-12-30T00:00:00Z"),
    summary,
  });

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
  await add(10, { ...confirmed, needsDetail: true });
  await addRun({ unlisted: 1, unlistedIds: ["119 PN10"] });
}

test("the home page's numbers are those of the page of nominations", async () => {
  expect(await nominationsSummary(db, 119)).toEqual({
    stateCounts: [],
    updated: null,
  });
  await addOneOfEach();
  const { stateCounts, updated } = await nominationsSummary(db, 119);
  expect(updated).toEqual(new Date("2026-12-30T00:00:00Z"));
  const shown = (await show()).stateCounts;
  expect(stateCounts).toHaveLength(shown.length);
  expect(stateCounts).toEqual(expect.arrayContaining(shown));
  expect(await nominationsSummary(db, 2_147_483_648)).toMatchObject({
    stateCounts: [],
  });
});

test("every nomination is counted once, and every number is that of its list", async () => {
  await addOneOfEach();
  const all = await show();
  expect(all.stateCounts).toEqual(
    nominationStates.map((state) => ({ state, count: 1 })),
  );
  expect(all).toMatchObject({
    civilian: 8,
    military: 1,
    withoutOrganization: 1,
    organizations: ["Peace Corps", "The Judiciary"],
    list: { total: 8, pages: 1 },
  });
  expect(citations(all)).toHaveLength(8);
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
  await add(3, { codes: ["S05120", "S09999"] });
  await add(4, { codes: [null] });
  await add(5, { ...confirmed, codes: ["S05310", "S09999"] });
  expect(await show()).toMatchObject({ unknownActions: 2 });
});

test("shows nothing of an outcome that is not current", async () => {
  const waiting = { needsDetail: true };
  const vote = { outcomeVoteSession: 2, outcomeVoteNumber: 331 };
  await add(1, { ...confirmed, ...vote, ...waiting });
  await add(2, listedOnly);
  // Without an outcome, it must not look as if nothing had become of it.
  await add(3, waiting);
  await add(4, { ...waiting, isList: true, rulesVersion: null });
  const page = await show();
  expect(page.stateCounts).toEqual([{ state: "waiting", count: 4 }]);
  expect(page.confirmedDays).toEqual([]);
  expect(page.list.items).toHaveLength(4);
  for (const row of page.list.items) {
    expect(row).toMatchObject({
      state: "waiting",
      outcomeOn: null,
      vote: null,
    });
  }
});

test("counts the days from each receipt to its confirmation", async () => {
  const on = (receivedOn: string, outcomeOn: string) => ({
    ...confirmed,
    receivedOn,
    outcomeOn,
  });
  await add(1, on("2026-01-01", "2026-01-31"));
  await add(2, on("2026-02-01", "2026-03-03"));
  await add(3, on("2026-01-01", "2026-01-01"));
  await add(4, { ...on("2026-01-01", "2026-01-09"), organization: "Navy" });
  // Not confirmed, not current, not possible, not civilian.
  await add(5, { outcome: "returned", outcomeOn: "2026-03-01" });
  await add(6, { ...on("2026-01-01", "2026-01-05"), needsDetail: true });
  await add(7, on("2026-01-05", "2026-01-01"));
  await add(8, military);
  expect((await show()).confirmedDays).toEqual([
    { days: 0, count: 1 },
    { days: 8, count: 1 },
    { days: 30, count: 2 },
  ]);
  // Whatever the list shows, but only for the organization.
  const { confirmedDays } = await show({
    state: "returned",
    organization: "Navy",
  });
  expect(confirmedDays).toEqual([{ days: 8, count: 1 }]);
});

test("counts the organizations as their lists do, the largest first", async () => {
  await addOneOfEach();
  const all = await show();
  expect(all.organizationCounts).toEqual([
    { organization: "The Judiciary", count: 5 },
    { organization: "Peace Corps", count: 2 },
  ]);
  for (const filters of [{}, { state: "waiting" }] as const) {
    const { organizationCounts } = await show(filters);
    for (const { organization, count } of organizationCounts) {
      const { list } = await show({ ...filters, organization });
      expect(list.total).toBe(count);
    }
  }
  expect(
    (await show({ state: "waiting", organization: "Peace Corps" }))
      .organizationCounts,
  ).toEqual([{ organization: "Peace Corps", count: 1 }]);
});

test("a chosen outcome and organization stay, also when nothing matches them", async () => {
  await add(1, { organization: "Peace Corps" });
  await add(2, confirmed);
  const empty = await show({ state: "confirmed", organization: "Peace Corps" });
  expect(empty.list.total).toBe(0);
  expect(empty.stateCounts).toEqual([
    { state: "confirmed", count: 0 },
    { state: "no-final-action", count: 1 },
  ]);
  expect(empty.organizationCounts).toEqual([
    { organization: "The Judiciary", count: 1 },
    { organization: "Peace Corps", count: 0 },
  ]);
  // One that only another Congress or the military has.
  await add(3, { organization: "Navy", congress: 120 });
  await add(4, { ...military, organization: "Army" });
  expect((await show({ organization: "Army" })).organization).toBe("Army");
  const unknown = await show({ organization: "Navy" });
  expect(unknown).toMatchObject({
    organization: "Navy",
    hasUnknownOrganization: false,
    list: { total: 0 },
  });
  expect(unknown.organizations).toEqual([
    "Navy",
    "Peace Corps",
    "The Judiciary",
  ]);
  expect(unknown.organizationCounts.at(-1)).toEqual({
    organization: "Navy",
    count: 0,
  });
  expect(unknown.stateCounts).toEqual([]);
});

test("an organization that no nomination has is no filter, and is not repeated", async () => {
  await add(1);
  await add(2, confirmed);
  for (const organization of ["Buy now", "the judiciary", "The Judiciary "]) {
    const { hasUnknownOrganization, ...page } = await show({ organization });
    expect(hasUnknownOrganization).toBe(true);
    expect(page).toEqual({
      ...(await show()),
      hasUnknownOrganization: undefined,
    });
  }
  expect((await show()).hasUnknownOrganization).toBe(false);
});

test("one that left the list while it waited is not waiting", async () => {
  await add(1, { ...confirmed, needsDetail: true });
  await add(1, { ...listedOnly, partNumber: 2 });
  await add(2, listedOnly);
  // Its outcome was read, so that stays.
  await add(3, confirmed);
  await add(1, { ...listedOnly, congress: 120 });
  await addRun({
    unlisted: 15,
    unlistedIds: ["118 PN2", "119 PN1-2", "119 PN3"],
  });
  const page = await show();
  expect(page.stateCounts).toEqual([
    { state: "confirmed", count: 1 },
    { state: "waiting", count: 1 },
    { state: "unlisted", count: 1 },
  ]);
  const unlisted = await show({ state: "unlisted" });
  expect(citations(unlisted)).toEqual(["PN1-2"]);
  expect(unlisted.list.items[0]).toMatchObject({ outcomeOn: null, vote: null });
  // The run names only some of them.
  expect(page.gaps.unnamed).toBe(12);
  expect((await show({}, 120)).stateCounts).toEqual([
    { state: "waiting", count: 1 },
  ]);
});

test("shows no outcome of one that is no longer listed", async () => {
  await add(1, {
    ...confirmed,
    outcomeVoteSession: 2,
    outcomeVoteNumber: 331,
    needsDetail: true,
  });
  await addRun({ unlisted: 1, unlistedIds: ["119 PN1"] });
  const page = await show();
  expect(page.stateCounts).toEqual([{ state: "unlisted", count: 1 }]);
  expect(page.confirmedDays).toEqual([]);
  expect(page.list.items[0]).toMatchObject({ outcomeOn: null, vote: null });
});

test("an unknown filter or Congress gives an empty list and not everything", async () => {
  await add(1);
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
    gaps: {
      rejected: 0,
      malformedOrganizations: 0,
      unlisted: 0,
      unlistedIds: [],
      unnamed: 0,
      lagging: 0,
      unknownAfterOutcome: 0,
      outcomeOnlyInText: 0,
    },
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
      summary: {
        rejected: 2,
        malformedOrganizations: 1,
        unlisted: 3,
        unlistedIds: ["118 PN7", "119 PN2", "119 PN3-1"],
        lagging: 4,
        unknownAfterOutcome: 5,
        outcomeOnlyInText: 6,
      },
    },
    { ...run, status: "failed", finishedAt: new Date("2026-12-31T00:00:00Z") },
  ]);
  expect(await show()).toMatchObject({
    updated: finishedAt,
    gaps: {
      rejected: 2,
      malformedOrganizations: 1,
      // Of this Congress, as far as the run names them all.
      unlisted: 2,
      unlistedIds: ["PN2", "PN3-1"],
      unnamed: 0,
      lagging: 4,
      unknownAfterOutcome: 5,
      outcomeOnlyInText: 6,
    },
  });
  await db.update(ingestRuns).set({
    summary: { unlisted: 30, unlistedIds: ["118 PN7", "119 PN2"] },
  });
  expect((await show()).gaps).toMatchObject({
    unlisted: 30,
    unlistedIds: ["PN2"],
    unnamed: 28,
  });
});

test("a Congress has nominations under an organization if their list shows one", async () => {
  const judges = (congress = 119) =>
    hasNominationsUnder(db, congress, "The Judiciary");
  expect(await judges()).toBe(false);
  // Others, a military one, one of another Congress, and one whose parts stand for it.
  await add(1, { organization: "Peace Corps" });
  await add(2, military);
  await add(3, { congress: 120 });
  await add(4);
  await add(4, { partNumber: 1, organization: "Peace Corps" });
  expect(await judges()).toBe(false);
  expect((await show({ organization: "The Judiciary" })).list.total).toBe(0);
  expect(await judges(120)).toBe(true);
  await add(5);
  expect(await judges()).toBe(true);
});

test("names the one vote that confirmed the most, and none on a tie", async () => {
  const by = (outcomeVoteNumber: number, outcomeOn = "2026-12-20") => ({
    ...confirmed,
    outcomeOn,
    outcomeVoteSession: 2,
    outcomeVoteNumber,
  });
  await add(1, by(7));
  await add(2, confirmed);
  await add(3, confirmed);
  await add(4, confirmed);
  // One confirmed alone is not many, and a voice vote has no number.
  expect((await show()).largestVote).toBeNull();
  await add(5, by(7));
  await add(6, by(8));
  // The same number in the session before is another vote.
  await add(7, by(7, "2025-12-20"));
  await add(8, { ...by(8), needsDetail: true });
  await add(9, { ...by(8), isMilitary: true });
  await add(10, { ...by(8), congress: 120 });
  expect((await show()).largestVote).toEqual({
    number: 7,
    votedOn: "2026-12-20",
    count: 2,
  });
  for (const filters of [
    { page: 2 },
    { state: "confirmed" },
    { organization: "The Judiciary" },
  ] as const) {
    expect((await show(filters)).largestVote).toBeNull();
  }
  await add(11, by(8));
  expect((await show()).largestVote).toBeNull();
});

test("a Congress has votes on nominations if the Senate held one", async () => {
  expect(await hasNominationVotes(db, 119)).toBe(false);
  await addVote(db, 1, cast("R", 1, "yea"));
  expect(await hasNominationVotes(db, 119)).toBe(false);
  await addVote(db, 2, cast("R", 1, "yea"), {
    chamber: "senate",
    question: "On the Nomination",
  });
  expect(await hasNominationVotes(db, 119)).toBe(true);
  expect(await hasNominationVotes(db, 120)).toBe(false);
});
