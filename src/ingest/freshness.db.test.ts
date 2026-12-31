import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { createDb } from "../db/client";
import { ingestRuns, type RunStatus } from "../db/schema";
import { lastUpdated, votesFreshness } from "./freshness";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

beforeEach(async () => {
  await db.execute("truncate table ingest_runs");
});

afterAll(close);

async function insertRun(
  source: string,
  status: RunStatus,
  finishedAt: string,
) {
  const finished = new Date(finishedAt);
  await db
    .insert(ingestRuns)
    .values({ source, status, startedAt: finished, finishedAt: finished });
}

test("null when a source has never succeeded", async () => {
  await insertRun("a", "succeeded", "2027-01-04T10:00:00Z");
  expect(await lastUpdated(db, ["a", "b"])).toBeNull();
});

test("the oldest of the latest successes", async () => {
  await insertRun("a", "succeeded", "2027-01-04T10:00:00Z");
  await insertRun("a", "succeeded", "2027-01-04T12:00:00Z");
  await insertRun("b", "succeeded", "2027-01-04T11:00:00Z");
  expect((await lastUpdated(db, ["a", "b"]))?.toISOString()).toBe(
    "2027-01-04T11:00:00.000Z",
  );
});

test("a later failed or skipped run does not move the time", async () => {
  await insertRun("a", "succeeded", "2027-01-04T10:00:00Z");
  await insertRun("a", "failed", "2027-01-04T14:00:00Z");
  await insertRun("a", "skipped", "2027-01-04T15:00:00Z");
  expect((await lastUpdated(db, ["a"]))?.toISOString()).toBe(
    "2027-01-04T10:00:00.000Z",
  );
});

describe("the freshness of votes", () => {
  const votesRun = (finishedAt: string, senateStoppedBy?: string | null) =>
    db.insert(ingestRuns).values({
      source: "votes",
      status: "succeeded",
      startedAt: new Date(finishedAt),
      finishedAt: new Date(finishedAt),
      summary: senateStoppedBy === undefined ? {} : { senateStoppedBy },
    });
  const both = { chambers: ["house", "senate"], bills: false } as const;

  test("names the source of each chamber, and Congress.gov once with bills", async () => {
    await votesRun("2027-01-04T10:00:00Z", null);
    await insertRun("bills", "succeeded", "2027-01-04T09:00:00Z");
    const updated = new Date("2027-01-04T10:00:00Z");
    expect(await votesFreshness(db, both)).toEqual({
      updated,
      sources: ["Congress.gov", "Senate.gov"],
      senateBehind: null,
    });
    expect(
      await votesFreshness(db, { chambers: ["senate"], bills: false }),
    ).toEqual({ updated, sources: ["Senate.gov"], senateBehind: null });
    // The titles of the bills are from another source, whose time is older.
    expect(
      await votesFreshness(db, { chambers: ["senate"], bills: true }),
    ).toEqual({
      updated: new Date("2027-01-04T09:00:00Z"),
      sources: ["Congress.gov", "Senate.gov"],
      senateBehind: null,
    });
  });

  test("goes by the member's record too on a page that shows one", async () => {
    await votesRun("2027-01-04T10:00:00Z", null);
    await insertRun("bills", "succeeded", "2027-01-04T09:00:00Z");
    await insertRun("members", "succeeded", "2027-01-04T08:00:00Z");
    expect(
      await votesFreshness(db, {
        chambers: ["senate"],
        bills: true,
        members: true,
      }),
    ).toMatchObject({
      updated: new Date("2027-01-04T08:00:00Z"),
      sources: ["Congress.gov", "Senate.gov"],
    });
  });

  test("a run that reached its cap is not a stop", async () => {
    await votesRun("2027-01-04T10:00:00Z", "cap");
    expect((await votesFreshness(db, both)).senateBehind).toBeNull();
  });

  test("after a stop, the time is that of the last run without one", async () => {
    await votesRun("2027-01-04T08:00:00Z", null);
    await votesRun("2027-01-04T09:00:00Z", "cap");
    await votesRun("2027-01-04T10:00:00Z", "menu 119-2: 403");
    const since = new Date("2027-01-04T08:00:00Z");
    expect(await votesFreshness(db, both)).toMatchObject({
      updated: since,
      senateBehind: { since },
    });
    // The House's half of the same run finished.
    expect(
      await votesFreshness(db, { chambers: ["house"], bills: false }),
    ).toEqual({
      updated: new Date("2027-01-04T10:00:00Z"),
      sources: ["Congress.gov"],
      senateBehind: null,
    });
  });

  test("without a run known to have had no stop, no time is given", async () => {
    // From before the Senate's votes were loaded.
    await votesRun("2027-01-04T08:00:00Z");
    await votesRun("2027-01-04T10:00:00Z", "fault");
    expect(await votesFreshness(db, both)).toMatchObject({
      updated: new Date("2027-01-04T10:00:00Z"),
      senateBehind: { since: null },
    });
  });

  test("nothing is said while votes were never loaded", async () => {
    expect(await votesFreshness(db, both)).toMatchObject({
      updated: null,
      senateBehind: null,
    });
  });
});
