import { eq } from "drizzle-orm";
import { afterAll, beforeEach, expect, test, vi } from "vitest";
import {
  answer,
  apiError,
  explanation,
  fakeExplainerClient,
  timeOut,
  unreachable,
} from "../../../test/explainers";
import { createCongressClient } from "../../congress/client";
import { createDb } from "../../db/client";
import {
  courtJudgments,
  courtOpinionRevisions,
  courtOpinions,
  explainers,
  ingestRuns,
} from "../../db/schema";
import type {
  ExplainerClient,
  ExplainersSkipped,
} from "../../explainers/model";
import { courtsPage } from "../../queries/courts";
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
  api?: (caseName: string) => Response | Promise<Response>;
  /** Answers the request for a PDF. */
  court?: (address: string) => Response;
  /** The time, given how many requests to the model were sent. */
  clock?: (requests: number) => Date;
  /** Why there is no client. */
  skipped?: ExplainersSkipped;
  /** In place of the client that `api` answers. */
  client?: ExplainerClient;
}

async function run({
  at = now,
  api = () => answer(),
  court = (address) => new Response(`%PDF-1.6 ${address} </Type/Page>`),
  clock = () => at,
  skipped,
  client: otherClient,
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
      explainerClient: skipped ?? otherClient ?? client,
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

test.each(["off", "no key", "ANTHROPIC_CUSTOM_HEADERS is set"] as const)(
  "when it is skipped (%s) it asks nobody, succeeds, and says how many wait",
  async (skipped) => {
    await addOpinions(2);
    const { status, summary, fetched, requests } = await run({ skipped });
    expect(status).toBe("succeeded");
    expect(summary).toEqual({ skipped, waiting: 2 });
    expect([...fetched, ...requests]).toEqual([]);
    expect(await storedKeys()).toEqual([]);
  },
);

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
      timedOut: 0,
      rejected: 0,
      rejectedInferred: 0,
      unexpected: 0,
      requests: 5,
      inputTokens: 5500,
      outputTokens: 250,
      cacheReadTokens: 50,
      stoppedBy: "budget",
      stoppedAt: null,
      firstRejection: null,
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

const addJudgment = (rNumber: number) =>
  db.insert(courtJudgments).values({
    term: 2026,
    rNumber,
    entryOn: "2026-11-01",
    entryText: "Judgment VACATED.",
    docketUrl: "https://www.supremecourt.gov/docket/x",
    rulesVersion: 1,
    fetchedAt: now,
  });

test("stores what the page needs to say where the text came from", async () => {
  await addOpinions(1);
  const finished = new Date("2026-12-31T12:03:00Z");
  await run({ clock: (sent) => (sent ? finished : now) });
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

test("the docket's entry is not sent, and its arrival costs nothing", async () => {
  await addOpinions(2);
  await addJudgment(2);
  const first = await run();
  expect(JSON.stringify(first.requests)).not.toContain("VACATED");
  await addJudgment(1);
  const second = await run({ at: hoursLater(1) });
  expect(second.summary).toMatchObject({ candidates: 0, requests: 0 });
  expect(second.fetched).toEqual([]);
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

test("a second revision on the same day, which changes only the link, is noticed", async () => {
  await addOpinions(1);
  await db.insert(courtOpinionRevisions).values({
    term: 2026,
    rNumber: 1,
    revisedOn: "2026-12-30",
    diffUrl: "https://www.supremecourt.gov/opinions/26pdf/diff1.pdf",
    firstSeenAt: now,
  });
  await run();
  expect((await run({ at: hoursLater(1) })).summary).toMatchObject({
    candidates: 0,
  });
  await db.update(courtOpinionRevisions).set({
    diffUrl: "https://www.supremecourt.gov/opinions/26pdf/diff2.pdf",
  });
  const revised = await run({
    court: () => new Response("%PDF-1.6 revised"),
    at: hoursLater(2),
  });
  expect(revised.fetched).toEqual([addressOf(1)]);
  expect(revised.summary).toMatchObject({ candidates: 1, written: 1 });
});

test("writes it again when the file, a fact, or the instructions changed", async () => {
  await addOpinions(3);
  await run();
  // The fake file's content is its address.
  await change(1, { pdfUrl: addressOf(99) });
  await change(2, { courtSummary: "New words." });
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

test("the page shows what was written until the opinion is revised, and again once it is rewritten", async () => {
  const shown = async () =>
    (await courtsPage(db, 2026)).opinions[0]?.explainer?.generatedAt;
  await addOpinions(1);
  await run();
  expect(await shown()).toEqual(now);
  await db.insert(courtOpinionRevisions).values({
    term: 2026,
    rNumber: 1,
    revisedOn: "2026-12-30",
    diffUrl: "https://www.supremecourt.gov/opinions/26pdf/diff1.pdf",
    firstSeenAt: now,
  });
  expect(await shown()).toBeUndefined();
  // The opinion keeps failing, so the old text stays stored, and hidden.
  const court = () => new Response("%PDF-1.6 revised");
  await run({ court, api: () => answer("", "refusal"), at: hoursLater(1) });
  expect(await storedKeys()).toEqual(["2026-1"]);
  expect(await shown()).toBeUndefined();
  await change(1, { courtSummary: "New words." });
  await run({ court, at: hoursLater(2) });
  expect(await shown()).toEqual(hoursLater(2));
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

test("an answer that cannot be used is counted by reason, not stored, and not paid for twice", async () => {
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

  // All but the refusal can be chance, so each is tried once more.
  const second = await run({ api, at: hoursLater(0.5) });
  expect(second.asked.toSorted()).toEqual(["Case 1", "Case 2", "Case 4"]);
  expect(second.summary).toMatchObject({
    cutOff: 1,
    schemaFailed: 1,
    invalid: 1,
  });

  for (const hours of [1, 24, 24 * 60]) {
    const later = await run({ at: hoursLater(hours) });
    expect(later.fetched).toEqual([]);
    expect(later.summary).toMatchObject({
      candidates: 4,
      heldBack: 4,
      waiting: 4,
      requests: 0,
      stoppedBy: null,
    });
  }
  // A change of what is sent ends the wait for that one.
  await change(1, { courtSummary: "New words." });
  const changed = await run({ at: hoursLater(24 * 61) });
  expect(changed.asked).toEqual(["Case 1"]);
  expect(changed.summary).toMatchObject({ written: 1, heldBack: 3 });
});

test("a failed opinion with a new address of the same file is not sent again", async () => {
  await addOpinions(1);
  const court = () => new Response("%PDF-1.6 the same");
  await run({ court, api: () => answer("", "refusal") });
  await change(1, { pdfUrl: addressOf(99) });
  const second = await run({ court, at: hoursLater(1) });
  expect(second.fetched).toEqual([addressOf(99)]);
  expect(second.summary).toMatchObject({
    requests: 0,
    refused: 0,
    heldBack: 1,
    waiting: 1,
  });
  // The new address is known now, so the file is not downloaded again either.
  const third = await run({ court, at: hoursLater(2) });
  expect(third.fetched).toEqual([]);
  expect(third.summary).toMatchObject({ heldBack: 1 });
  // Another file is another opinion to explain.
  await change(1, { pdfUrl: addressOf(98) });
  expect((await run({ at: hoursLater(3) })).summary).toMatchObject({
    written: 1,
  });
});

test("a failed download does not make it forget what the API refused", async () => {
  await addOpinions(1);
  const same = () => new Response("%PDF-1.6 the same");
  await run({ court: same, api: () => answer("", "refusal") });
  await change(1, { pdfUrl: addressOf(99) });
  const down = await run({
    court: () => new Response("", { status: 503 }),
    at: hoursLater(1),
  });
  expect(down.summary).toMatchObject({ pdfFailed: 1, requests: 0 });
  const second = await run({ court: same, at: hoursLater(2) });
  expect(second.fetched).toEqual([addressOf(99)]);
  expect(second.summary).toMatchObject({ requests: 0, heldBack: 1 });
  expect((await run({ court: same, at: hoursLater(3) })).fetched).toEqual([]);

  // An address that is not there still waits for a day, and is then tried again.
  await change(1, { pdfUrl: addressOf(98) });
  const missing = () => new Response("", { status: 404 });
  await run({ court: missing, at: hoursLater(4) });
  expect((await run({ court: same, at: hoursLater(5) })).fetched).toEqual([]);
  const last = await run({ court: same, at: hoursLater(28) });
  expect(last.fetched).toEqual([addressOf(98)]);
  expect(last.summary).toMatchObject({ requests: 0, heldBack: 1 });
});

test("a second failure by chance of another kind holds the opinion back too", async () => {
  await addOpinions(1);
  await run({ api: () => answer('{"cut', "max_tokens") });
  await run({ api: timeOut, at: hoursLater(1) });
  expect((await run({ at: hoursLater(2) })).asked).toEqual([]);
});

test("a second try can succeed", async () => {
  await addOpinions(1);
  await run({ api: () => answer("{}") });
  const second = await run({ at: hoursLater(0.5) });
  expect(second.summary).toMatchObject({ written: 1, failures: [] });
});

test("an API that cannot be reached never holds an opinion back", async () => {
  await addOpinions(1);
  for (const hours of [0, 1, 2]) {
    const { status, summary } = await run({
      api: unreachable,
      at: hoursLater(hours),
    });
    expect(status).toBe("succeeded");
    expect(summary).toMatchObject({
      unavailable: 1,
      timedOut: 0,
      heldBack: 0,
      requests: 1,
    });
  }
  expect((await run({ at: hoursLater(3) })).summary).toMatchObject({
    written: 1,
  });
});

const minutesLater = (minutes: number) => hoursLater(minutes / 60);

test.each([
  // The deadline is after 20 minutes, a request can take 8, and the download gets 1.
  [5.5, 3, null],
  [5.6, 2, "deadline"],
])(
  "with %f minutes for each answer it writes %i, because one more must fit before the deadline",
  async (minutes, written, stoppedBy) => {
    await addOpinions(3);
    const { status, summary } = await run({
      clock: (sent) => minutesLater(sent * minutes),
    });
    expect(status).toBe("succeeded");
    expect(summary).toMatchObject({ written, requests: written, stoppedBy });
  },
);

test("a request gets no more than the time left, and running out of it then is not the opinion's fault", async () => {
  await addOpinions(1);
  const timeout = vi.spyOn(AbortSignal, "timeout");
  try {
    await run();
    expect(timeout).toHaveBeenLastCalledWith(8 * 60_000);
    await change(1, { courtSummary: "New words." });
    for (const hours of [1, 2]) {
      let now = hoursLater(hours);
      const late = await run({
        at: now,
        clock: () => now,
        court: () => {
          now = new Date(now.getTime() + 17 * 60_000);
          return new Response("%PDF-1.6");
        },
        api: timeOut,
      });
      expect(timeout).toHaveBeenLastCalledWith(3 * 60_000);
      expect(late.summary).toMatchObject({ unavailable: 1, timedOut: 0 });
    }
  } finally {
    timeout.mockRestore();
  }
});

test("a download that ends after the deadline is not followed by a request", async () => {
  await addOpinions(1);
  let time = now;
  const { status, summary, requests } = await run({
    clock: () => time,
    court: () => {
      time = minutesLater(20);
      return new Response("%PDF-1.6");
    },
  });
  expect(status).toBe("succeeded");
  expect(requests).toEqual([]);
  expect(summary).toMatchObject({
    requests: 0,
    waiting: 1,
    stoppedBy: "deadline",
    failures: [],
  });
});

test("an opinion that timed out twice is held back until it changes", async () => {
  await addOpinions(2);
  const api = (name: string) => (name === "Case 2" ? timeOut() : answer());
  const first = await run({ api });
  expect(first.status).toBe("succeeded");
  expect(first.summary).toMatchObject({
    written: 1,
    timedOut: 1,
    unavailable: 0,
    requests: 2,
  });
  // Neither a failed download nor an overloaded API in between starts the count again.
  await run({
    court: () => new Response("", { status: 503 }),
    at: hoursLater(1),
  });
  await run({
    api: () => apiError(529, "overloaded_error"),
    at: hoursLater(2),
  });
  const second = await run({ api, at: hoursLater(3) });
  expect(second.summary).toMatchObject({ timedOut: 1, requests: 1 });
  const third = await run({ api, at: hoursLater(72) });
  expect(third.fetched).toEqual([]);
  expect(third.summary).toMatchObject({ heldBack: 1, requests: 0 });
  // Another file starts at none.
  await change(2, { pdfUrl: addressOf(99) });
  await run({ api, at: hoursLater(73) });
  expect((await run({ at: hoursLater(74) })).summary).toMatchObject({
    written: 1,
  });
});

test("raising the version of the instructions ends the wait for all", async () => {
  await addOpinions(1);
  const { summary } = await run({ api: () => answer("", "refusal") });
  // The stored failure is as an older version would have left it.
  const failures = [summary?.failures ?? []]
    .flat()
    .map((entry) => String(entry).replace(" v1 ", " v0 "));
  await db.update(ingestRuns).set({ summary: { ...summary, failures } });
  expect((await run({ at: hoursLater(1) })).asked).toEqual(["Case 1"]);
});

/** A stored run of this source that ended `hours` after `now`. */
const addRun = (
  hours: number,
  values: Partial<typeof ingestRuns.$inferInsert>,
) =>
  db.insert(ingestRuns).values({
    source: "explainers",
    status: "succeeded",
    startedAt: hoursLater(hours),
    finishedAt: hoursLater(hours),
    ...values,
  });

test("sends at most 30 requests in 24 hours", async () => {
  await addOpinions(4);
  // These two are out of the window, or of another source.
  await addRun(-24, { summary: { requests: 30 } });
  await addRun(-1, { source: "bills", summary: { requests: 6000 } });
  await addRun(-23.9, { summary: { requests: 23 } });
  await addRun(-2, { status: "failed", summary: { requests: 5 } });
  await addRun(-1, { summary: { skipped: "no key", waiting: 4 } });
  const first = await run();
  expect(first.status).toBe("succeeded");
  expect(first.asked).toEqual(["Case 4", "Case 3"]);
  expect(first.fetched).toHaveLength(2);
  expect(first.summary).toMatchObject({
    written: 2,
    waiting: 2,
    requests: 2,
    stoppedBy: "daily cap",
  });
  // The next run has nothing left, and says so.
  expect(await run()).toMatchObject({
    status: "succeeded",
    fetched: [],
    summary: { waiting: 2, requests: 0, stoppedBy: "daily cap" },
  });
  // The 23 have left the window.
  expect((await run({ at: hoursLater(1) })).summary).toMatchObject({
    written: 2,
    stoppedBy: null,
  });
});

test("a run that left no summary counts as five requests", async () => {
  await addOpinions(1);
  // It may have sent them before it crashed.
  for (let index = 0; index < 5; index++)
    await addRun(-1, { status: "failed" });
  await addRun(-1, { status: "skipped" });
  expect((await run()).summary).toMatchObject({ requests: 1 });
  await addRun(-1, { status: "running", finishedAt: null });
  await change(1, { courtSummary: "New words." });
  expect((await run()).summary).toMatchObject({
    requests: 0,
    stoppedBy: "daily cap",
  });
});

test("a run that failed or had no key does not forget what was held back", async () => {
  await addOpinions(1);
  await run({ api: () => answer("", "refusal") });
  await run({ skipped: "off", at: hoursLater(1) });
  await db.insert(ingestRuns).values({
    source: "explainers",
    status: "failed",
    startedAt: hoursLater(1),
  });
  expect((await run({ at: hoursLater(48) })).asked).toEqual([]);
});

test("a bad key stops and fails the run, and what was written before stays", async () => {
  await addOpinions(3);
  const { status, error, summary, asked } = await run({
    api: (name) =>
      name === "Case 3" ? answer() : apiError(401, "authentication_error"),
  });
  expect(status).toBe("failed");
  expect(error).toBe(
    "explainers: the API refused the account or the request: 401 authentication_error: words of the API",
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

test("a document the API rejects is counted, the run succeeds, and it is not sent again", async () => {
  await addOpinions(3);
  const words = "The PDF could not be read.";
  const code = "media_processing_failed";
  const first = await run({
    api: (name) =>
      name === "Case 3"
        ? apiError(400, "invalid_request_error", words, code)
        : answer(),
  });
  expect(first.status).toBe("succeeded");
  expect(first.error).toBeUndefined();
  expect(first.summary).toMatchObject({
    written: 2,
    rejected: 1,
    waiting: 1,
    requests: 3,
    firstRejection: `2026-3: 400 invalid_request_error ${code}`,
  });
  const later = await run({ at: hoursLater(48) });
  expect(later.fetched).toEqual([]);
  expect(later.summary).toMatchObject({
    heldBack: 1,
    requests: 0,
    firstRejection: null,
  });
});

test("a 400 that does not name the document fails the run and leaves the opinions as they were", async () => {
  await addOpinions(3);
  const words = "Your credit balance is too low to access the Anthropic API.";
  const { status, error, summary, asked } = await run({
    api: () => apiError(400, "invalid_request_error", words),
  });
  expect(status).toBe("failed");
  expect(error).toBe(
    `explainers: the API refused the account or the request: 400 invalid_request_error: ${words}`,
  );
  expect(asked).toEqual(["Case 3"]);
  expect(summary).toMatchObject({
    rejected: 0,
    waiting: 3,
    stoppedBy: "account",
    // Without the API's words.
    stoppedAt: "2026-3 v1 400 invalid_request_error -",
    failures: [],
  });
  expect((await run({ at: hoursLater(0.5) })).summary).toMatchObject({
    written: 3,
    stoppedAt: null,
  });
});

const plain400 = () => apiError(400, "invalid_request_error", "words");

test("a 400 twice at the same opinion is the opinion's fault, and the run goes on", async () => {
  await addOpinions(3);
  const api = (name: string) => (name === "Case 3" ? plain400() : answer());
  expect((await run({ api })).status).toBe("failed");
  // A run that does not get to it in between changes nothing.
  await run({ skipped: "off", at: hoursLater(0.2) });
  await run({
    court: () => new Response("", { status: 503 }),
    at: hoursLater(0.3),
  });
  await run({ api: timeOut, at: hoursLater(0.4) });
  const second = await run({ api, at: hoursLater(0.5) });
  expect(second.status).toBe("succeeded");
  expect(second.summary).toMatchObject({
    written: 2,
    rejected: 1,
    rejectedInferred: 1,
    waiting: 1,
    stoppedAt: null,
    firstRejection: "2026-3: 400 invalid_request_error -",
    failures: [expect.stringMatching(/^2026-3 rejected .* inferred$/)],
  });
  const later = await run({ at: hoursLater(48) });
  expect(later.fetched).toEqual([]);
  expect(later.summary).toMatchObject({ heldBack: 1 });
});

test("a 400 twice at the only opinion asked about proves nothing, so each run fails", async () => {
  await addOpinions(1);
  await run({ api: plain400 });
  const second = await run({ api: plain400, at: hoursLater(0.5) });
  expect(second.status).toBe("failed");
  expect(second.error).toBe(
    "explainers: the API refused the account or the request: 400 invalid_request_error: words",
  );
  expect(second.summary).toMatchObject({
    rejected: 0,
    rejectedInferred: 0,
    stoppedBy: "account",
    stoppedAt: "2026-1 v1 400 invalid_request_error -",
    firstRejection: null,
    failures: [],
  });
  expect((await run({ at: hoursLater(1) })).summary).toMatchObject({
    written: 1,
  });
});

test("another answer at the same opinion is not a second stop", async () => {
  await addOpinions(1);
  await run({ api: plain400 });
  const second = await run({
    api: () =>
      apiError(400, "invalid_request_error", "words", "organization_on_hold"),
    at: hoursLater(0.5),
  });
  expect(second.status).toBe("failed");
  expect(second.summary).toMatchObject({ rejected: 0, failures: [] });
  // A bad key is never the document's fault, however often it stops a run.
  const badKey = () => apiError(401, "authentication_error");
  await run({ api: badKey, at: hoursLater(1) });
  const fourth = await run({ api: badKey, at: hoursLater(1.5) });
  expect(fourth.status).toBe("failed");
  expect(fourth.summary).toMatchObject({ rejected: 0, failures: [] });
});

test("a 400 for every opinion still fails each run, and what it marked is tried again once it is over", async () => {
  await addOpinions(4);
  await run({ api: plain400 });
  const second = await run({ api: plain400, at: hoursLater(0.5) });
  expect(second.status).toBe("failed");
  expect(second.error).toMatch(/rejected the first two documents/);
  expect(second.asked).toEqual(["Case 4", "Case 3"]);
  expect(second.summary).toMatchObject({
    stoppedBy: "rejections",
    stoppedAt: "2026-3 v1 400 invalid_request_error -",
    failures: [expect.stringMatching(/^2026-4 rejected /)],
  });
  const third = await run({ api: plain400, at: hoursLater(1) });
  expect(third.status).toBe("failed");
  expect(third.asked).toEqual(["Case 3", "Case 2"]);
  // The opinion it stopped at is accepted now, so the fault was never in the documents.
  const fixed = await run({ at: hoursLater(1.5) });
  expect(fixed.status).toBe("succeeded");
  expect(fixed.asked).toEqual(["Case 2", "Case 1"]);
  expect(fixed.summary).toMatchObject({ waiting: 2, failures: [] });
  expect((await run({ at: hoursLater(2) })).asked).toEqual([
    "Case 4",
    "Case 3",
  ]);
});

const rejection = () =>
  apiError(400, "invalid_request_error", "words", "media_processing_failed");

test.each([
  ["accepts", () => answer()],
  ["rejects by its code", () => rejection()],
])(
  "what an account fault marked is free once the API %s any opinion",
  async (_how, clear) => {
    await addOpinions(3);
    await run({ api: plain400 });
    // Marks Case 3 and stops at Case 2, which is then too large and never asked about again.
    await run({ api: plain400, at: hoursLater(0.5) });
    const tooLarge = (name: string) =>
      name === "Case 2" ? apiError(413, "request_too_large") : clear();
    const third = await run({ api: tooLarge, at: hoursLater(1) });
    expect(third.asked).toEqual(["Case 2", "Case 1"]);
    expect(third.summary).toMatchObject({ tooLarge: 1, stoppedAt: null });
    expect(JSON.stringify(third.summary?.failures)).not.toContain("2026-3");
    expect((await run({ at: hoursLater(1.5) })).asked).toEqual(["Case 3"]);
  },
);

test("a later answer does not free an opinion that was refused beside one that was accepted", async () => {
  await addOpinions(2);
  const api = (name: string) => (name === "Case 2" ? plain400() : answer());
  await run({ api });
  await run({ api, at: hoursLater(0.5) });
  await change(1, { courtSummary: "New words." });
  const third = await run({ api, at: hoursLater(1) });
  expect(third.summary).toMatchObject({ written: 1, heldBack: 1 });
  expect((await run({ api, at: hoursLater(1.5) })).asked).toEqual([]);
});

test("two rejected documents at the start of a run stop and fail it", async () => {
  await addOpinions(4);
  const first = await run({ api: rejection });
  expect(first.status).toBe("failed");
  expect(first.error).toBe(
    "explainers: the API rejected the first two documents, so the fault is probably in the account or the request: 400 invalid_request_error media_processing_failed: words",
  );
  expect(first.asked).toEqual(["Case 4", "Case 3"]);
  expect(first.summary).toMatchObject({
    rejected: 2,
    waiting: 4,
    stoppedBy: "rejections",
    failures: [expect.stringMatching(/^2026-4 rejected /)],
  });
  // Only the first is held back.
  const second = await run({ at: hoursLater(0.5) });
  expect(second.status).toBe("succeeded");
  expect(second.asked).toEqual(["Case 3", "Case 2", "Case 1"]);
});

test("no words of the API reach the summary, so none can make Postgres refuse it", async () => {
  await addOpinions(3);
  // A NUL and, at the place where a message is cut, a character of two halves.
  const words = `\u0000${"a".repeat(298)}\u{1f600} private words`;
  const code = "media_processing_failed";
  const first = await run({
    api: (name) =>
      name === "Case 3"
        ? apiError(400, "invalid_request_error", words, code)
        : name === "Case 1"
          ? apiError(400, "invalid_request_error", words)
          : answer(),
  });
  // The words are only in the error, which the framework cleans.
  expect(first.status).toBe("failed");
  expect(first.error).toContain("400 invalid_request_error: \ufffdaaa");
  expect(first.summary).toMatchObject({
    written: 1,
    rejected: 1,
    firstRejection: `2026-3: 400 invalid_request_error ${code}`,
  });
  expect(JSON.stringify(first.summary)).not.toMatch(/aaa|private/);
  const [stored] = await db.select().from(ingestRuns);
  expect(stored).toMatchObject({ status: "failed", summary: first.summary });
});

test("two rejected documents after one that was accepted are the documents' fault", async () => {
  await addOpinions(3);
  const { status, summary } = await run({
    api: (name) => (name === "Case 3" ? answer() : rejection()),
  });
  expect(status).toBe("succeeded");
  expect(summary).toMatchObject({ written: 1, rejected: 2, stoppedBy: null });
});

test("stores each answer before it asks for the next", async () => {
  await addOpinions(3);
  const stored: string[][] = [];
  await run({
    api: async () => {
      stored.push(await storedKeys());
      return answer();
    },
  });
  expect(stored).toEqual([[], ["2026-3"], ["2026-2", "2026-3"]]);
});

test("an answer that cannot be stored fails the run, whose summary counts what was", async () => {
  await addOpinions(3);
  await db.execute(
    "alter table explainers add constraint test_refuses check (subject_key <> '2026-2')",
  );
  try {
    const { status, error, summary } = await run();
    expect(status).toBe("failed");
    expect(error).toMatch(
      /^explainers: could not store 2026-2: .*test_refuses"$/,
    );
    expect(summary).toMatchObject({
      written: 1,
      unexpected: 1,
      waiting: 2,
      requests: 2,
      outputTokens: 100,
      stoppedBy: "error",
    });
    expect(await storedKeys()).toEqual(["2026-3"]);
  } finally {
    await db.execute("alter table explainers drop constraint test_refuses");
  }
  // It was paid for, so it waits for a day.
  expect((await run({ at: hoursLater(1) })).asked).toEqual(["Case 1"]);
});

test("a fault in our own code fails the run, keeps its work, and waits a day", async () => {
  await addOpinions(2);
  const clock = { calls: 0 };
  const { client } = fakeExplainerClient(() => answer());
  const broken = {
    messages: {
      stream: (...args: Parameters<typeof client.messages.stream>) => {
        clock.calls += 1;
        if (clock.calls === 2) throw new TypeError("private words");
        return client.messages.stream(...args);
      },
    } as typeof client.messages,
  };
  const first = await run({ client: broken });
  expect(first.status).toBe("failed");
  expect(first.error).toBe("explainers: unexpected TypeError for 2026-1");
  expect(first.summary).toMatchObject({
    written: 1,
    requests: 2,
    unexpected: 1,
    stoppedBy: "error",
  });
  expect((await run({ at: hoursLater(1) })).asked).toEqual([]);
  expect((await run({ at: hoursLater(24) })).asked).toEqual(["Case 1"]);
});

test("a file over the limits is not sent, now or later", async () => {
  await addOpinions(2);
  const options = {
    court: (address: string) =>
      new Response(
        `%PDF-1.6 ${"/Type/Page ".repeat(address === addressOf(2) ? 121 : 120)}`,
      ),
  };
  const { status, summary, asked } = await run(options);
  expect(status).toBe("succeeded");
  expect(asked).toEqual(["Case 1"]);
  expect(summary).toMatchObject({ tooLarge: 1, written: 1, requests: 1 });
  expect((await run({ ...options, at: hoursLater(48) })).fetched).toEqual([]);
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
  // Neither will be there in half an hour, so both wait for a day. Trying again is free.
  expect((await run({ at: hoursLater(0.5) })).fetched).toEqual([]);
  expect((await run({ at: hoursLater(24) })).fetched).toEqual([addressOf(2)]);
});

test("the summary holds no text of the documents or of the model", async () => {
  await addOpinions(2);
  const { summary } = await run({
    api: (name) => (name === "Case 2" ? answer("private words") : answer()),
  });
  expect(summary?.failures).toEqual([
    expect.stringMatching(
      /^2026-2 invalid 2026-12-31T12:00:00\.000Z v1 [0-9a-f]{12} [0-9a-f]{12} invalid$/,
    ),
  ]);
  expect(JSON.stringify(summary)).not.toMatch(/private|Case|Court/);
});
