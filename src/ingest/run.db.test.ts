import { and, desc, eq } from "drizzle-orm";
import { afterAll, beforeEach, expect, test } from "vitest";
import { z } from "zod";
import { createCongressClient } from "../congress/client";
import { createDb } from "../db/client";
import { ingestRuns, type RunStatus } from "../db/schema";
import { RequestError } from "./fetch";
import { latestSuccesses } from "./freshness";
import {
  describeError,
  describeResult,
  type RunDeps,
  runAll,
  runSource,
  sanitizeError,
} from "./run";
import {
  IncompleteRun,
  type Source,
  type SourceContext,
  type Tx,
} from "./types";

// test/db/setup.ts has already checked that this is set and names a test database.
const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? "";
const { db, close } = createDb(testDatabaseUrl);

const now = new Date("2027-01-04T12:00:00Z");
const apiKey = "test-key-value";
const noNetwork: typeof fetch = () => {
  throw new Error("tests must not use the network");
};
const deps: RunDeps = {
  db,
  clock: () => now,
  fetch: noNetwork,
  createCongressClient: (budget) =>
    createCongressClient({ fetch: noNetwork, apiKey, budget }),
  secrets: [apiKey],
  deadline: new Date("2027-01-04T12:20:00Z"),
};

beforeEach(async () => {
  await db.execute("truncate table ingest_runs");
});

afterAll(close);

// The fake sources write rows for a source named "probe" to ingest_runs, so a test can
// see whether a source's writes were committed without needing another table.
async function insertProbe(tx: Tx) {
  await tx
    .insert(ingestRuns)
    .values({ source: "probe", status: "succeeded", startedAt: now });
}

function writesProbe(id: string): Source {
  return {
    id,
    async run({ tx }) {
      await insertProbe(tx);
      return { written: 1 };
    },
  };
}

function throwsAfterProbe(id: string, error: Error): Source {
  return {
    id,
    async run({ tx }) {
      await insertProbe(tx);
      throw error;
    },
  };
}

function writesProbeThenThrows(id: string, message: string): Source {
  return throwsAfterProbe(id, new Error(message));
}

function recordsSince(id: string, seen: (Date | null)[]): Source {
  return {
    id,
    async run({ since }) {
      seen.push(since);
      return {};
    },
  };
}

function waitsFor(
  id: string,
  started: PromiseWithResolvers<void>,
  gate: Promise<void>,
): Source {
  return {
    id,
    async run() {
      started.resolve();
      await gate;
      return {};
    },
  };
}

function violatesStatusConstraint(id: string): Source {
  return {
    id,
    async run({ tx }) {
      await tx
        .insert(ingestRuns)
        .values({ source: "probe", status: "done" as never, startedAt: now });
      return {};
    },
  };
}

async function countRows(source: string): Promise<number> {
  return db.$count(ingestRuns, eq(ingestRuns.source, source));
}

async function latestRun(source: string) {
  const [row] = await db
    .select()
    .from(ingestRuns)
    .where(eq(ingestRuns.source, source))
    .orderBy(desc(ingestRuns.id))
    .limit(1);
  if (!row) throw new Error(`no run recorded for ${source}`);
  return row;
}

async function runStartedAt(source: string, startedAt: string) {
  const [row] = await db
    .select()
    .from(ingestRuns)
    .where(
      and(
        eq(ingestRuns.source, source),
        eq(ingestRuns.startedAt, new Date(startedAt)),
      ),
    );
  if (!row) throw new Error(`no run of ${source} started at ${startedAt}`);
  return row;
}

async function insertRun(
  source: string,
  status: RunStatus,
  finishedAt: string | null,
  startedAt: string,
) {
  await db.insert(ingestRuns).values({
    source,
    status,
    startedAt: new Date(startedAt),
    finishedAt: finishedAt === null ? null : new Date(finishedAt),
  });
}

test("a successful source commits its writes and records succeeded", async () => {
  const result = await runSource(deps, writesProbe("a"));
  expect(result).toEqual({
    source: "a",
    status: "succeeded",
    summary: { written: 1 },
  });
  expect(await countRows("probe")).toBe(1);
  const run = await latestRun("a");
  expect(run.status).toBe("succeeded");
  expect(run.summary).toEqual({ written: 1 });
  expect(run.finishedAt).not.toBeNull();
});

test("a source that throws rolls back its writes and records the failure", async () => {
  const result = await runSource(
    deps,
    writesProbeThenThrows("a", "bad response from feed"),
  );
  expect(result.status).toBe("failed");
  expect(result.error).toContain("bad response from feed");
  expect(await countRows("probe")).toBe(0);
  expect((await latestRun("a")).status).toBe("failed");
  expect((await latestRun("a")).error).toContain("bad response from feed");
});

test("a source that returns an IncompleteRun keeps its writes, and its run is failed and moves nothing on", async () => {
  const seen: (Date | null)[] = [];
  const incomplete: Source = {
    id: "a",
    async run({ tx, since }) {
      seen.push(since);
      await insertProbe(tx);
      return new IncompleteRun(`no feed, ${apiKey}`, { written: 1 });
    },
  };
  for (const _ of [1, 2]) {
    expect(await runSource(deps, incomplete)).toEqual({
      source: "a",
      status: "failed",
      error: "no feed, REDACTED",
      summary: { written: 1 },
    });
  }
  expect(await countRows("probe")).toBe(2);
  expect(await latestRun("a")).toMatchObject({
    status: "failed",
    error: "no feed, REDACTED",
    summary: { written: 1 },
    finishedAt: expect.any(Date),
  });
  expect(seen).toEqual([null, null]);
});

test("a source that throws a transient request error, wrapped or not, is marked so, and its record is as for any failure", async () => {
  const unavailable = new RequestError("GET /bill: no response", {
    status: null,
    isTransient: true,
  });
  for (const error of [
    unavailable,
    new Error("the list", { cause: unavailable }),
  ]) {
    const result = await runSource(deps, throwsAfterProbe("a", error));
    expect(result).toMatchObject({ status: "failed", isTransient: true });
    expect(await latestRun("a")).toMatchObject({
      status: "failed",
      error: result.error,
      finishedAt: now,
    });
  }
});

test("a source that throws any other error is not marked as transient", async () => {
  const refused = new RequestError("GET /bill: 403", {
    status: 403,
    isTransient: false,
  });
  for (const error of [refused, new Error("x")]) {
    const result = await runSource(deps, throwsAfterProbe("a", error));
    expect(result.status).toBe("failed");
    expect(result).not.toHaveProperty("isTransient");
  }
});

test("an IncompleteRun is marked as transient only if its source says so", async () => {
  const incomplete = (isTransient?: boolean): Source => ({
    id: "a",
    run: async () => new IncompleteRun("no feed", {}, isTransient),
  });
  expect(await runSource(deps, incomplete(true))).toMatchObject({
    status: "failed",
    isTransient: true,
  });
  expect(await runSource(deps, incomplete())).not.toHaveProperty("isTransient");
});

test("a note is at the end of a result's line", () => {
  const result = {
    source: "a",
    status: "failed" as const,
    error: "x\n  y",
    summary: { failed: 3 },
  };
  expect(describeResult(result, "it was\nunavailable")).toBe(
    'a failed: x y, 3 failed {"failed":3}; it was unavailable',
  );
});

test.each([
  [
    { status: "succeeded" as const, summary: { failed: 3 } },
    'a succeeded, 3 failed {"failed":3}',
  ],
  [
    { status: "succeeded" as const, summary: { failed: 0, pending: 12 } },
    'a succeeded {"failed":0,"pending":12}',
  ],
  [{ status: "succeeded" as const, summary: {} }, "a succeeded"],
  [{ status: "skipped" as const }, "a skipped"],
  [{ status: "failed" as const, error: "x\n  y" }, "a failed: x y"],
  [
    { status: "failed" as const, error: "x", summary: { failed: 3 } },
    'a failed: x, 3 failed {"failed":3}',
  ],
])("a result is described on one line: %j", (result, line) => {
  expect(describeResult({ source: "a", ...result })).toBe(line);
});

test("one failing source does not stop the others", async () => {
  const results = await runAll(deps, [
    writesProbeThenThrows("a", "x"),
    writesProbe("b"),
  ]);
  expect(results.map((r) => r.status)).toEqual(["failed", "succeeded"]);
  expect(await countRows("probe")).toBe(1);
});

test("since is the start of the last successful run, and null before one", async () => {
  // Every call returns a later time, so a run's start and finish differ.
  let calls = 0;
  const advancing: RunDeps = {
    ...deps,
    clock: () => new Date(now.getTime() + calls++ * 60_000),
  };
  const seen: (Date | null)[] = [];
  await runSource(advancing, recordsSince("a", seen));
  await runSource(advancing, writesProbeThenThrows("a", "x"));
  await runSource(advancing, recordsSince("a", seen));
  // The first run started at the clock's first time.
  expect(seen).toEqual([null, now]);
});

test("the latest success of each source asked for, by the clock of its run", async () => {
  const runAt = (time: string, source: Source) =>
    runSource({ ...deps, clock: () => new Date(time) }, source);
  await runAt("2027-01-02T05:35:00Z", recordsSince("a", []));
  await runAt("2027-01-02T06:05:00Z", recordsSince("a", []));
  await runAt("2027-01-02T06:35:00Z", writesProbeThenThrows("a", "x"));
  await runAt("2027-01-02T06:35:00Z", writesProbeThenThrows("b", "x"));
  await runAt("2027-01-02T06:35:00Z", recordsSince("c", []));
  expect(await latestSuccesses(db, ["a", "b"])).toEqual([
    { source: "a", finishedAt: new Date("2027-01-02T06:05:00Z") },
  ]);
});

test("a run that overlaps another run of the same source is skipped", async () => {
  const started = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  // The fake resolves `started` from inside run(), so the lock is already held.
  const first = runSource(deps, waitsFor("a", started, gate.promise));
  await started.promise;
  const second = await runSource(deps, writesProbe("a"));
  gate.resolve();
  await first;
  expect(second.status).toBe("skipped");
  expect((await latestRun("a")).status).toBe("skipped");
  expect(await countRows("probe")).toBe(0);
});

test("the recorded error is redacted and cut to 2,000 characters", async () => {
  const message = `GET https://api.congress.gov/v3/bill?api_key=abc123&limit=250 failed ${"x".repeat(5000)}`;
  await runSource(deps, writesProbeThenThrows("a", message));
  const error = (await latestRun("a")).error ?? "";
  expect(error).toContain("api_key=REDACTED");
  expect(error).not.toContain("abc123");
  expect(error.length).toBe(2000);
});

test.each([
  ["a query parameter", "GET /v3/bill?api_key=abc123&limit=250 failed"],
  ["a quoted value", 'api_key="abc123" was rejected'],
  ["a percent-encoded parameter", "next=%2Fbill%3Fapi_key%3Dabc123 failed"],
  ["JSON", '{"api_key":"abc123","limit":250}'],
  ["a header", "X-Api-Key: abc123"],
  ["a lowercase name with no separator", "apikey=abc123"],
  ["a camel-case name with no separator", "apiKey=abc123"],
])("the API key is redacted from %s", (_form, message) => {
  const sanitized = sanitizeError(message);
  expect(sanitized).not.toContain("abc123");
  expect(sanitized).toContain("REDACTED");
});

test("a secret is redacted wherever its value appears", () => {
  expect(sanitizeError("x abc123 y abc123", ["abc123"])).toBe(
    "x REDACTED y REDACTED",
  );
});

test("a secret that the length limit would cut in two is redacted whole", () => {
  const sanitized = sanitizeError(`${"x".repeat(1997)}abc123`, ["abc123"]);
  expect(sanitized).not.toContain("abc");
});

test("a secret that contains another secret is redacted whole", () => {
  expect(sanitizeError("key abcdef here", ["abc", "abcdef"])).toBe(
    "key REDACTED here",
  );
});

test("two secrets that overlap in the text are both redacted whole", () => {
  expect(sanitizeError("x abcde y", ["abc", "cde"])).toBe("x REDACTED y");
});

test("an empty secret changes nothing", () => {
  expect(sanitizeError("x y", [""])).toBe("x y");
});

test("the returned error is the sanitized one", async () => {
  const result = await runSource(
    deps,
    writesProbeThenThrows(
      "a",
      "GET https://api.congress.gov/v3/bill?api_key=abc123 failed",
    ),
  );
  expect(result.error).toContain("api_key=REDACTED");
  expect(result.error).not.toContain("abc123");
});

test("a secret in an error is redacted even without a name in front of it", async () => {
  const result = await runSource(
    deps,
    writesProbeThenThrows("a", `invalid header value ${apiKey}`),
  );
  expect(result.error).toBe("invalid header value REDACTED");
  expect((await latestRun("a")).error).toBe("invalid header value REDACTED");
});

test("a source gets the clock, the deadline, and a client with its budget", async () => {
  const seen: SourceContext[] = [];
  const source: Source = {
    id: "a",
    requestBudget: 7,
    async run(ctx) {
      seen.push(ctx);
      return {};
    },
  };
  await runSource(deps, source);
  expect(seen[0]?.congress.remaining).toBe(7);
  expect(seen[0]?.db).toBe(db);
  expect(seen[0]?.clock).toBe(deps.clock);
  expect(seen[0]?.deadline).toBe(deps.deadline);
});

test("a source without a request budget cannot make a request", async () => {
  const source: Source = {
    id: "a",
    async run({ congress }) {
      await congress.get("/member/H001082", z.unknown());
      return {};
    },
  };
  const result = await runSource(deps, source);
  expect(result.status).toBe("failed");
  expect(result.error).toContain("no requests left");
});

test("a database error is recorded by its cause, not by the SQL", async () => {
  await runSource(deps, violatesStatusConstraint("a"));
  const error = (await latestRun("a")).error ?? "";
  expect(error.indexOf("violates check constraint")).toBeGreaterThanOrEqual(0);
  expect(error.indexOf("violates check constraint")).toBeLessThan(200);
});

test("a cause with an empty message is recorded by its code", async () => {
  // Node reports a refused connection to a host with several addresses this way.
  const cause = Object.assign(new AggregateError([]), { code: "ECONNREFUSED" });
  await runSource(
    deps,
    throwsAfterProbe("a", new Error("fetch failed", { cause })),
  );
  expect((await latestRun("a")).error).toBe("ECONNREFUSED: fetch failed");
});

test("an error containing a NUL character is still recorded", async () => {
  // Postgres text cannot hold NUL, so storing the message unchanged would fail.
  await runSource(deps, writesProbeThenThrows("a", "bad byte \u0000 in feed"));
  const run = await latestRun("a");
  expect(run.status).toBe("failed");
  expect(run.error).toBe("bad byte \uFFFD in feed");
});

test("a cycle of causes is described once", () => {
  const inner = new Error("inner");
  const outer = new Error("outer", { cause: inner });
  inner.cause = outer;
  expect(describeError(outer)).toBe("inner: outer");
});

test("a run whose success cannot be recorded after the commit is failed", async () => {
  // jsonb cannot hold NUL, so this summary makes only the final write fail.
  const source: Source = {
    id: "a",
    async run({ tx }) {
      await insertProbe(tx);
      return { "\u0000": 1 };
    },
  };
  const result = await runSource(deps, source);
  expect(result.status).toBe("failed");
  expect((await latestRun("a")).status).toBe("failed");
  expect(await countRows("probe")).toBe(1);
});

test("a running row left by a killed process is closed as interrupted", async () => {
  await insertRun("a", "running", null, "2027-01-04T09:00:00Z");
  await runSource(deps, writesProbe("a"));
  const stale = await runStartedAt("a", "2027-01-04T09:00:00Z");
  expect(stale.status).toBe("failed");
  expect(stale.error).toBe("interrupted");
});

test("an interrupted row stays closed when the source then fails", async () => {
  await insertRun("a", "running", null, "2027-01-04T09:00:00Z");
  await runSource(deps, writesProbeThenThrows("a", "x"));
  const stale = await runStartedAt("a", "2027-01-04T09:00:00Z");
  expect(stale.status).toBe("failed");
});

test("a running row younger than an hour is left alone", async () => {
  await insertRun("a", "running", null, "2027-01-04T11:50:00Z");
  await runSource(deps, writesProbe("a"));
  expect((await runStartedAt("a", "2027-01-04T11:50:00Z")).status).toBe(
    "running",
  );
});

test("returns failed without throwing when the run record cannot be written", async () => {
  const closed = createDb(testDatabaseUrl);
  await closed.close();
  const result = await runSource({ ...deps, db: closed.db }, writesProbe("a"));
  expect(result.status).toBe("failed");
});
