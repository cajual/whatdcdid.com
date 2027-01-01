import { afterAll, beforeEach, expect, test } from "vitest";
import { addSeveral, addVote, cast } from "../../test/db/votes";
import { createDb } from "../db/client";
import { ingestRuns } from "../db/schema";
import { votesPage } from "./votes-page";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

beforeEach(async () => {
  await db.execute(
    "truncate table votes, members, bills, ingest_runs restart identity cascade",
  );
});

afterAll(close);

const now = new Date("2026-12-15T12:00:00Z");
const all = { congress: 119, page: 1 };

/** In ten House votes D1 misses two, and R3 votes against the party in all of them. */
async function addHouseVotes() {
  for (let number = 1; number <= 10; number++) {
    await addVote(db, number, [
      ...cast("D", 1, number > 2 ? "yea" : "not-voting"),
      ...cast("D", 4, "yea", 2),
      ...cast("R", 2, "nay"),
      ...cast("R", 1, "yea", 3),
    ]);
  }
}

test("each chamber has those furthest from its median, out of every vote it held", async () => {
  await addHouseVotes();
  const { overview } = await votesPage(db, all, now);
  expect(overview?.norms).toMatchObject({
    missed: [
      {
        chamber: "house",
        held: 10,
        median: 0,
        members: [{ member: { bioguideId: "D000001" }, value: 2 }],
        others: 0,
      },
    ],
    "with-party": [
      {
        chamber: "house",
        median: 1,
        members: [{ member: { bioguideId: "R000003" }, value: 0 }],
      },
    ],
  });
});

test("a list of one chamber shows that chamber alone", async () => {
  await addHouseVotes();
  const house = await votesPage(db, { ...all, chamber: "house" }, now);
  expect(house.overview?.norms.missed).toHaveLength(1);
});

test("a chamber without votes has no overview, and the foot names it alone", async () => {
  await addHouseVotes();
  const senate = await votesPage(db, { ...all, chamber: "senate" }, now);
  expect(senate).toMatchObject({
    hasVotes: true,
    votes: { total: 0 },
    overview: null,
    sources: ["Senate.gov"],
  });
});

test("the tallies add up to every vote of the Congress", async () => {
  await addSeveral(db);
  const { overview, votes } = await votesPage(db, all, now);
  const sum = overview?.tallies.reduce((total, each) => total + each.votes, 0);
  expect(sum).toBe(votes.total);
  expect(sum).toBe(7);
});

test("a filter, a later page, and a Congress without votes have no overview", async () => {
  await addHouseVotes();
  for (const request of [
    { ...all, page: 2 },
    { ...all, kind: "passage" as const },
    { ...all, outcome: "failed" as const },
    { ...all, member: "D000001" },
    { ...all, congress: 120 },
  ]) {
    expect((await votesPage(db, request, now)).overview).toBeNull();
  }
});

test("the foot of a list of one chamber names both while the stickers count both", async () => {
  await addSeveral(db);
  const since = new Date("2026-12-14T10:00:00Z");
  const finishedAt = new Date("2026-12-15T10:00:00Z");
  for (const [time, senateStoppedBy] of [
    [since, null],
    [finishedAt, "deadline"],
  ] as const) {
    await db.insert(ingestRuns).values({
      source: "votes",
      status: "succeeded",
      startedAt: time,
      finishedAt: time,
      summary: { stoppedBy: null, senateStoppedBy },
    });
  }
  const house = { ...all, chamber: "house" } as const;
  const whole = await votesPage(db, house, now);
  expect(whole.overview).not.toBeNull();
  expect(whole.sources).toEqual(["Congress.gov", "Senate.gov"]);
  expect(whole.behind).toEqual([{ chamber: "senate", since }]);

  // Without the stickers, nothing on the page is about the Senate.
  const filtered = await votesPage(db, { ...house, kind: "passage" }, now);
  expect(filtered.sources).toEqual(["Congress.gov"]);
  expect(filtered.behind).toEqual([]);
});
