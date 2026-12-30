import { afterAll, beforeEach, expect, test } from "vitest";
import { createDb } from "./client";
import { ingestRuns } from "./schema";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

beforeEach(async () => {
  await db.execute("truncate table ingest_runs");
});

afterAll(close);

test("stores and reads back a run", async () => {
  const started = new Date("2027-01-04T12:00:00Z");
  const [row] = await db
    .insert(ingestRuns)
    .values({ source: "heartbeat", status: "running", startedAt: started })
    .returning();
  if (!row) throw new Error("insert returned no row");
  expect(row.summary).toEqual({});
  expect(row.finishedAt).toBeNull();
  expect(row.startedAt.toISOString()).toBe("2027-01-04T12:00:00.000Z");
});

test("rejects a status outside the four allowed values", async () => {
  await expect(
    db
      .insert(ingestRuns)
      .values({ source: "x", status: "done" as never, startedAt: new Date(0) }),
  ).rejects.toMatchObject({
    cause: { constraint_name: "ingest_runs_status_check" },
  });
});
