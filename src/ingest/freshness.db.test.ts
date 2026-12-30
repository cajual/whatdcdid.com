import { afterAll, beforeEach, expect, test } from "vitest";
import { createDb } from "../db/client";
import { ingestRuns, type RunStatus } from "../db/schema";
import { lastUpdated } from "./freshness";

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
