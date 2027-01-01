import { eq } from "drizzle-orm";
import { afterAll, beforeEach, expect, test } from "vitest";
import {
  answer,
  apiError,
  explanation,
  fakeExplainerClient,
} from "../../../test/explainers";
import { createCongressClient } from "../../congress/client";
import { createDb } from "../../db/client";
import {
  courtJudgments,
  courtOpinions,
  explainers,
  ingestRuns,
} from "../../db/schema";
import { runSource } from "../run";
import { explainers as source } from "./explainers";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

const now = new Date("2026-12-31T12:00:00Z");
const hoursLater = (hours: number) =>
  new Date(now.getTime() + hours * 3600_000);

const addressOf = (rNumber: number) =>
  `https://www.supremecourt.gov/opinions/26pdf/r${rNumber}.pdf`;

/** Stores opinions R-1 to R-`count` of 2026, each decided a day after the one before. */
async function addOpinions(count: number) {
  await db.insert(courtOpinions).values(
    Array.from({ length: count }, (_, index) => ({
      term: 2026,
      rNumber: index + 1,
      decidedOn: `2026-11-${String(index + 1).padStart(2, "0")}`,
      docketNumber: `25-${index + 1}`,
      caseName: `Case ${index + 1}`,
      authorCode: "G",
      courtSummary: "The Court's words.",
      pdfUrl: addressOf(index + 1),
      firstSeenAt: now,
      updatedAt: now,
    })),
  );
}

const change = (
  rNumber: number,
  values: Partial<typeof courtOpinions.$inferInsert>,
) =>
  db
    .update(courtOpinions)
    .set(values)
    .where(eq(courtOpinions.rNumber, rNumber));

interface Options {
  at?: Date;
  /** Answers the request about the case with this name. */
  api?: (caseName: string) => Response;
  /** Answers the request for a PDF. */
  court?: (address: string) => Response;
  /** The time, given how many requests to the model were sent. */
  clock?: (requests: number) => Date;
  hasKey?: boolean;
}

async function run({
  at = now,
  api = () => answer(),
  court = (address) => new Response(`%PDF-1.6 ${address} </Type/Page>`),
  clock = () => at,
  hasKey = true,
}: Options = {}) {
  const fetched: string[] = [];
  const waits: number[] = [];
  const { client, requests } = fakeExplainerClient((body) =>
    api(/Case name: (Case \d+)/.exec(body)?.[1] ?? ""),
  );
  const result = await runSource(
    {
      db,
      clock: () => clock(requests.length),
      fetch: async (input) => {
        fetched.push(String(input));
        return court(String(input));
      },
      delay: async (ms) => {
        waits.push(ms);
      },
      createCongressClient: (budget) =>
        createCongressClient({ fetch, apiKey: "unused", budget }),
      explainerClient: hasKey ? client : null,
      secrets: [],
      deadline: new Date(at.getTime() + 20 * 60_000),
    },
    source,
  );
  const asked = requests.map(
    ({ body }) =>
      /Case name: (.*)/.exec(body.messages[0].content[1].text)?.[1] ?? "",
  );
  return { ...result, fetched, waits, requests, asked };
}

const storedKeys = async () =>
  (
    await db
      .select({ key: explainers.subjectKey })
      .from(explainers)
      .orderBy(explainers.subjectKey)
  ).map(({ key }) => key);

const storedRow = async (key: string) =>
  (await db.select().from(explainers).where(eq(explainers.subjectKey, key)))[0];

beforeEach(async () => {
  await db.execute(
    "truncate table court_opinions, court_opinion_revisions, court_judgments, court_justice_positions, explainers, ingest_runs",
  );
});

afterAll(close);

test("without a key it asks nobody, succeeds, and says how many wait", async () => {
  await addOpinions(2);
  const { status, summary, fetched, requests } = await run({ hasKey: false });
  expect(status).toBe("succeeded");
  expect(summary).toEqual({ skipped: "no key", waiting: 2 });
  expect([...fetched, ...requests]).toEqual([]);
  expect(await storedKeys()).toEqual([]);
});

test("writes five in a run, the newest decision first, and the rest in the next", async () => {
  await addOpinions(7);
  const first = await run();
  expect(first).toMatchObject({
    status: "succeeded",
    asked: ["Case 7", "Case 6", "Case 5", "Case 4", "Case 3"],
    waits: [1100, 1100, 1100, 1100, 1100],
    summary: {
      candidates: 7,
      written: 5,
      unchanged: 0,
      waiting: 2,
      heldBack: 0,
      refused: 0,
      cutOff: 0,
      schemaFailed: 0,
      invalid: 0,
      tooLarge: 0,
      pdfFailed: 0,
      unavailable: 0,
      rejected: 0,
      requests: 5,
      inputTokens: 5500,
      outputTokens: 250,
      cacheReadTokens: 50,
      stoppedBy: "budget",
      failures: [],
    },
  });
  const second = await run();
  expect(second.asked).toEqual(["Case 2", "Case 1"]);
  expect(second.summary).toMatchObject({ waiting: 0, stoppedBy: null });
  const third = await run();
  expect(third.summary).toMatchObject({ candidates: 0, requests: 0 });
  expect(third.fetched).toEqual([]);
});

test("stores what the page needs to say where the text came from", async () => {
  await addOpinions(1);
  await db.insert(courtJudgments).values({
    term: 2026,
    rNumber: 1,
    entryOn: "2026-11-01",
    entryText: "Judgment VACATED.",
    docketUrl: "https://www.supremecourt.gov/docket/x",
    rulesVersion: 1,
    fetchedAt: now,
  });
  const finished = new Date("2026-12-31T12:03:00Z");
  const { requests } = await run({ clock: (sent) => (sent ? finished : now) });
  expect(requests[0]?.body.messages[0].content[1].text).toContain(
    "judgment: Judgment VACATED.",
  );
  expect(await storedRow("2026-1")).toEqual({
    subjectKind: "court-opinion",
    subjectKey: "2026-1",
    body: explanation,
    model: "claude-opus-5-6",
    promptVersion: 1,
    sourceHash: expect.stringMatching(/^[0-9a-f]{64}\.[0-9a-f]{64}$/),
    generatedAt: finished,
  });
});

test("a new address of the same file costs one download and no request", async () => {
  await addOpinions(1);
  const court = () => new Response("%PDF-1.6 the same");
  await run({ court });
  const before = await storedRow("2026-1");
  await change(1, { pdfUrl: addressOf(99) });
  const second = await run({ court, at: hoursLater(1) });
  expect(second.fetched).toEqual([addressOf(99)]);
  expect(second.summary).toMatchObject({
    candidates: 1,
    unchanged: 1,
    written: 0,
    waiting: 0,
    requests: 0,
  });
  const after = await storedRow("2026-1");
  expect(after?.generatedAt).toEqual(before?.generatedAt);
  expect((await run({ court })).fetched).toEqual([]);
});

test("writes it again when the file, a fact, or the instructions changed", async () => {
  await addOpinions(3);
  await run();
  // The fake file's content is its address.
  await change(1, { pdfUrl: addressOf(99) });
  await db.insert(courtJudgments).values({
    term: 2026,
    rNumber: 2,
    entryOn: "2026-11-02",
    entryText: "Judgment REVERSED.",
    docketUrl: "https://www.supremecourt.gov/docket/x",
    rulesVersion: 1,
    fetchedAt: now,
  });
  await db
    .update(explainers)
    .set({ promptVersion: 0 })
    .where(eq(explainers.subjectKey, "2026-3"));
  const second = await run({ at: hoursLater(1) });
  expect(second.asked).toEqual(["Case 3", "Case 2", "Case 1"]);
  expect(second.summary).toMatchObject({ written: 3, unchanged: 0 });
  expect(await storedRow("2026-3")).toMatchObject({
    promptVersion: 1,
    generatedAt: hoursLater(1),
  });
});

test("stops at the deadline and keeps what it has", async () => {
  await addOpinions(3);
  const { status, summary } = await run({
    clock: (sent) => (sent === 0 ? now : hoursLater(1)),
  });
  expect(status).toBe("succeeded");
  expect(summary).toMatchObject({
    written: 1,
    waiting: 2,
    stoppedBy: "deadline",
  });
  expect(await storedKeys()).toEqual(["2026-3"]);
});

test("three failures in a row stop the run, which succeeds, and come last in the next", async () => {
  await addOpinions(5);
  const first = await run({ api: () => apiError(529, "overloaded_error") });
  expect(first).toMatchObject({
    status: "succeeded",
    asked: ["Case 5", "Case 4", "Case 3"],
    summary: {
      written: 0,
      unavailable: 3,
      waiting: 5,
      heldBack: 0,
      requests: 3,
      stoppedBy: "failures",
    },
  });
  const second = await run({ at: hoursLater(0.5) });
  expect(second.asked).toEqual([
    "Case 2",
    "Case 1",
    "Case 5",
    "Case 4",
    "Case 3",
  ]);
  expect(second.summary).toMatchObject({ written: 5, failures: [] });
});

test("a success between failures starts the count again", async () => {
  await addOpinions(5);
  const { summary } = await run({
    api: (name) => (name === "Case 3" ? answer() : apiError(500, "api_error")),
  });
  expect(summary).toMatchObject({
    written: 1,
    unavailable: 4,
    stoppedBy: null,
  });
});

test("an answer that cannot be used is counted by reason, not stored, and tried once a day", async () => {
  await addOpinions(5);
  const api = (name: string) => {
    if (name === "Case 5") return answer("", "refusal");
    if (name === "Case 4") return answer('{"cut', "max_tokens");
    if (name === "Case 2") return answer('{"cut', "schema_enforcement_failed");
    if (name === "Case 1") return answer("{}");
    return answer();
  };
  const first = await run({ api });
  expect(first.status).toBe("succeeded");
  expect(first.summary).toMatchObject({
    written: 1,
    refused: 1,
    cutOff: 1,
    schemaFailed: 1,
    invalid: 1,
    waiting: 4,
    // What was discarded was paid for too.
    outputTokens: 250,
  });
  expect(await storedKeys()).toEqual(["2026-3"]);

  const second = await run({ api, at: hoursLater(1) });
  expect(second.fetched).toEqual([]);
  expect(second.summary).toMatchObject({
    candidates: 4,
    heldBack: 4,
    waiting: 4,
    requests: 0,
    stoppedBy: null,
  });
  // A change of the record ends the wait for that one.
  await change(1, { courtSummary: "New words." });
  expect((await run({ at: hoursLater(2) })).asked).toEqual(["Case 1"]);

  const nextDay = await run({ at: hoursLater(24) });
  expect(nextDay.asked).toEqual(["Case 5", "Case 4", "Case 2"]);
  expect(nextDay.summary).toMatchObject({ written: 3, failures: [] });
});

test("a run that failed or had no key does not forget what was held back", async () => {
  await addOpinions(1);
  await run({ api: () => answer("", "refusal") });
  await run({ hasKey: false, at: hoursLater(1) });
  await db.insert(ingestRuns).values({
    source: "explainers",
    status: "failed",
    startedAt: hoursLater(1),
  });
  expect((await run({ at: hoursLater(2) })).asked).toEqual([]);
});

test("a bad key stops and fails the run, and what was written before stays", async () => {
  await addOpinions(3);
  const { status, error, summary, asked } = await run({
    api: (name) =>
      name === "Case 3" ? answer() : apiError(401, "authentication_error"),
  });
  expect(status).toBe("failed");
  expect(error).toBe(
    "explainers: the API refused the account: 401 authentication_error: words of the API",
  );
  expect(asked).toEqual(["Case 3", "Case 2"]);
  expect(summary).toMatchObject({
    written: 1,
    waiting: 2,
    requests: 2,
    stoppedBy: "account",
    failures: [],
  });
  expect(await storedKeys()).toEqual(["2026-3"]);
});

test("a request the API rejects fails the run, which still does the others", async () => {
  await addOpinions(3);
  const { status, error, summary } = await run({
    api: (name) =>
      name === "Case 3" ? apiError(400, "invalid_request_error") : answer(),
  });
  expect(status).toBe("failed");
  expect(error).toBe(
    "explainers: 1 of 3 requests were rejected, the first for 2026-3: 400 invalid_request_error: words of the API",
  );
  expect(summary).toMatchObject({ written: 2, rejected: 1, waiting: 1 });
  expect(await storedKeys()).toEqual(["2026-1", "2026-2"]);
});

test("a file over the limits is not sent", async () => {
  await addOpinions(2);
  const { status, summary, asked } = await run({
    court: (address) =>
      new Response(
        `%PDF-1.6 ${address === addressOf(2) ? "/Type/Page ".repeat(601) : ""}`,
      ),
  });
  expect(status).toBe("succeeded");
  expect(asked).toEqual(["Case 1"]);
  expect(summary).toMatchObject({ tooLarge: 1, written: 1, requests: 1 });
});

test("a PDF that cannot be had is counted, and one on another host is never asked for", async () => {
  await addOpinions(3);
  await change(3, { pdfUrl: "https://example.test/opinions/a.pdf" });
  const { status, summary, fetched, asked } = await run({
    court: (address) =>
      address === addressOf(2)
        ? new Response("", { status: 404 })
        : new Response("%PDF-1.6"),
  });
  expect(status).toBe("succeeded");
  expect(fetched).toEqual([addressOf(2), addressOf(1)]);
  expect(asked).toEqual(["Case 1"]);
  expect(summary).toMatchObject({ pdfFailed: 2, written: 1, requests: 1 });
  // Neither will be there in half an hour, so both wait for a day.
  expect((await run({ at: hoursLater(0.5) })).fetched).toEqual([]);
});

test("the summary holds no text of the documents or of the model", async () => {
  await addOpinions(2);
  const { summary } = await run({
    api: (name) => (name === "Case 2" ? answer("private words") : answer()),
  });
  expect(summary?.failures).toEqual([
    expect.stringMatching(
      /^2026-2 invalid 2026-12-31T12:00:00\.000Z v1 [0-9a-f]{12}$/,
    ),
  ]);
  expect(JSON.stringify(summary)).not.toMatch(/private|Case|Court/);
});
