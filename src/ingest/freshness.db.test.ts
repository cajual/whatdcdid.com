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
  const votesRun = (
    finishedAt: string,
    summary = {},
    status: RunStatus = "succeeded",
  ) =>
    db.insert(ingestRuns).values({
      source: "votes",
      status,
      startedAt: new Date(finishedAt),
      finishedAt: new Date(finishedAt),
      summary,
    });
  const complete = {
    stoppedBy: null,
    pending: 0,
    listRejected: 0,
    senateStoppedBy: null,
    senatePending: 0,
    senateListRejected: 0,
  };
  const both = { chambers: ["house", "senate"], bills: false } as const;

  test("names the source of each chamber, and Congress.gov once with bills", async () => {
    await votesRun("2027-01-04T10:00:00Z", complete);
    await insertRun("bills", "succeeded", "2027-01-04T09:00:00Z");
    const updated = new Date("2027-01-04T10:00:00Z");
    expect(await votesFreshness(db, both)).toEqual({
      updated,
      sources: ["Congress.gov", "Senate.gov"],
      behind: [],
    });
    expect(
      await votesFreshness(db, { chambers: ["senate"], bills: false }),
    ).toEqual({ updated, sources: ["Senate.gov"], behind: [] });
    // The titles of the bills are from another source, whose time is older.
    expect(
      await votesFreshness(db, { chambers: ["senate"], bills: true }),
    ).toEqual({
      updated: new Date("2027-01-04T09:00:00Z"),
      sources: ["Congress.gov", "Senate.gov"],
      behind: [],
    });
  });

  test("a failed run is passed over, although its summary shows no stop", async () => {
    const stopped = { ...complete, stoppedBy: "budget" };
    await votesRun("2027-01-04T09:00:00Z", complete);
    await votesRun("2027-01-04T10:00:00Z", stopped);
    await votesRun("2027-01-04T11:00:00Z", complete, "failed");
    const since = new Date("2027-01-04T09:00:00Z");
    expect(await votesFreshness(db, both)).toMatchObject({
      updated: since,
      behind: [{ chamber: "house", since }],
    });
  });

  test("goes by the member's record too on a page that shows one", async () => {
    await votesRun("2027-01-04T10:00:00Z", complete);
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

  test.each(["cap", "deadline", "budget", "failures", "menu 119-2: 403"])(
    "a half that stopped by %s may have left votes for a later run",
    async (reason) => {
      await votesRun("2027-01-04T10:00:00Z", {
        stoppedBy: reason,
        senateStoppedBy: reason,
      });
      expect((await votesFreshness(db, both)).behind).toEqual([
        { chamber: "house", since: null },
        { chamber: "senate", since: null },
      ]);
    },
  );

  test.each([
    ["house", "pending", { pending: 12, rejected: 0 }],
    ["house", "listRejected", { pending: 0, rejected: 12 }],
    ["senate", "senatePending", { pending: 12, rejected: 0 }],
    ["senate", "senateListRejected", { pending: 0, rejected: 12 }],
  ])(
    "the %s has left some votes out while %s is above zero, which does not change the time",
    async (chamber, field, counts) => {
      const at = (hour: string) => new Date(`2027-01-04T${hour}:00:00Z`);
      await votesRun("2027-01-04T08:00:00Z", complete);
      await votesRun("2027-01-04T10:00:00Z", { ...complete, [field]: 12 });
      expect(await votesFreshness(db, both)).toMatchObject({
        updated: at("10"),
        behind: [{ chamber, ...counts }],
      });
      // A page without votes of the chamber says nothing about it.
      expect(
        await votesFreshness(db, { ...both, bills: true, found: [] }),
      ).toMatchObject({ behind: [] });
      // A later stop counts from the last run without one, although that left some out.
      await votesRun("2027-01-04T11:00:00Z", {
        ...complete,
        [field]: 12,
        [chamber === "house" ? "stoppedBy" : "senateStoppedBy"]: "deadline",
      });
      expect(await votesFreshness(db, both)).toMatchObject({
        updated: at("10"),
        behind: [{ chamber, since: at("10") }],
      });
    },
  );

  test("a vote that has failed for two weeks does not date a stop back to before it", async () => {
    await votesRun("2027-01-04T10:00:00Z", complete);
    for (let day = 5; day <= 18; day += 1) {
      const date = String(day).padStart(2, "0");
      await votesRun(`2027-01-${date}T10:00:00Z`, { ...complete, pending: 1 });
    }
    await votesRun("2027-01-18T10:30:00Z", {
      ...complete,
      stoppedBy: "deadline",
      pending: 40,
    });
    const since = new Date("2027-01-18T10:00:00Z");
    expect(await votesFreshness(db, both)).toMatchObject({
      updated: since,
      behind: [{ chamber: "house", since }],
    });
  });

  test("a half that stopped before it knew what is pending is behind", async () => {
    await votesRun("2027-01-04T10:00:00Z", {
      ...complete,
      senateStoppedBy: "member data: 403",
      senatePending: null,
    });
    expect((await votesFreshness(db, both)).behind).toEqual([
      { chamber: "senate", since: null },
    ]);
  });

  test("after a stop, the time is that of the last run in which that half had none", async () => {
    const at = (hour: string) => new Date(`2027-01-04T${hour}:00:00Z`);
    await votesRun("2027-01-04T07:00:00Z", complete);
    await votesRun("2027-01-04T08:00:00Z", {
      ...complete,
      stoppedBy: "deadline",
    });
    await votesRun("2027-01-04T09:00:00Z", {
      ...complete,
      senateStoppedBy: "cap",
    });
    await votesRun("2027-01-04T10:00:00Z", {
      stoppedBy: "budget",
      senateStoppedBy: "menu 119-2: 403",
    });
    const house = { chamber: "house", since: at("09") };
    const senate = { chamber: "senate", since: at("08") };
    expect(await votesFreshness(db, both)).toMatchObject({
      updated: at("08"),
      behind: [house, senate],
    });
    // A page says it only of the chambers whose votes it shows.
    expect(
      await votesFreshness(db, { chambers: ["house"], bills: false }),
    ).toEqual({
      updated: at("09"),
      sources: ["Congress.gov"],
      behind: [house],
    });
    expect(
      await votesFreshness(db, { chambers: ["senate"], bills: false }),
    ).toEqual({
      updated: at("08"),
      sources: ["Senate.gov"],
      behind: [senate],
    });
    // The next run has everything.
    await votesRun("2027-01-04T11:00:00Z", complete);
    expect(await votesFreshness(db, both)).toMatchObject({
      updated: at("11"),
      behind: [],
    });
  });

  test("without a run known to have had no stop, no time is given", async () => {
    // From before the Senate's votes were loaded.
    await votesRun("2027-01-04T08:00:00Z", { stoppedBy: null });
    await votesRun("2027-01-04T10:00:00Z", {
      stoppedBy: null,
      senateStoppedBy: "fault",
    });
    expect(await votesFreshness(db, both)).toMatchObject({
      updated: new Date("2027-01-04T10:00:00Z"),
      behind: [{ chamber: "senate", since: null }],
    });
  });

  test("nothing is said while votes were never loaded", async () => {
    expect(await votesFreshness(db, both)).toMatchObject({
      updated: null,
      behind: [],
    });
  });
});
