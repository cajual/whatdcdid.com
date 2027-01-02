import { and, desc, eq, lt, sql } from "drizzle-orm";
import type { CongressClient } from "../congress/client";
import type { Db } from "../db/client";
import { ingestRuns } from "../db/schema";
import { isTransientFailure } from "./fetch";
import {
  IncompleteRun,
  type RunResult,
  type RunSummary,
  type Source,
  type SourceContext,
} from "./types";

export type RunDeps = {
  db: Db;
  clock: () => Date;
  fetch: typeof fetch;
  createCongressClient: (budget: number) => CongressClient;
  /** Values removed from every error that is stored or returned. */
  secrets: string[];
  /** The same for every source, so it limits the whole command. */
  deadline: Date;
  /** Set by tests that need one request to follow another. */
  detailConcurrency?: number | undefined;
  /** Set by tests, so that they do not wait. */
  delay?: SourceContext["delay"];
  explainerClient?: SourceContext["explainerClient"];
};

const maxErrorLength = 2000;
const interruptedAfterMs = 60 * 60 * 1000;

// Matches the name, the separator, and the value of a key in a URL (plain or
// percent-encoded), in JSON, or in a header, with or without quotes around either part.
// It does not try to cover generic names such as `key=` or `token=`. A caller that knows the
// real key passes it in `secrets`, which removes it wherever it appears.
const apiKeyPattern = /(api[_-]?key["'\\]*\s*(?:=|:|%3D)\s*["'\\]*)[^&#\s"]+/gi;

/**
 * Replaces every stretch of `text` covered by a secret. Matches are found in the original
 * text and merged, so a secret that contains or overlaps another leaves nothing behind.
 */
function redactSecrets(text: string, secrets: string[]): string {
  const covered = new Array<boolean>(text.length).fill(false);
  for (const secret of secrets) {
    // An empty secret would match everywhere.
    if (!secret) continue;
    for (
      let at = text.indexOf(secret);
      at !== -1;
      at = text.indexOf(secret, at + 1)
    ) {
      covered.fill(true, at, at + secret.length);
    }
  }
  let redacted = "";
  for (let index = 0; index < text.length; index++) {
    if (!covered[index]) redacted += text[index];
    else if (!covered[index - 1]) redacted += "REDACTED";
  }
  return redacted;
}

export function sanitizeError(text: string, secrets: string[] = []): string {
  // Redact before cutting, so a cut can never leave part of a key unrecognised.
  // NUL is replaced because Postgres text cannot hold it and would reject the run record.
  return redactSecrets(text, secrets)
    .replace(apiKeyPattern, "$1REDACTED")
    .replaceAll("\u0000", "\uFFFD")
    .slice(0, maxErrorLength);
}

/**
 * Puts the deepest cause first. Drizzle's own message is the SQL and its parameters, and
 * the reason Postgres gave is on `cause`. The Postgres error's `detail` is left out because
 * it holds row data.
 */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  let deepest = error;
  const seen = new Set([error]);
  // Stop at a repeated cause, so a cycle cannot loop forever.
  while (deepest.cause instanceof Error && !seen.has(deepest.cause)) {
    deepest = deepest.cause;
    seen.add(deepest);
  }
  if (deepest === error) return error.message;
  // A refused connection can be an AggregateError with an empty message and only a code.
  const reason =
    deepest.message ||
    ("code" in deepest ? String(deepest.code) : deepest.name);
  return `${reason}: ${error.message}`;
}

/** Runs one source in one transaction and records the outcome. Never throws. */
export async function runSource(
  deps: RunDeps,
  source: Source,
): Promise<RunResult> {
  const { db, clock } = deps;
  let runId: number | undefined;

  // Writes through `db`, not the source's transaction, so a rollback cannot erase it.
  async function finish(
    id: number,
    outcome: Pick<
      typeof ingestRuns.$inferInsert,
      "status" | "error" | "summary"
    >,
  ) {
    await db
      .update(ingestRuns)
      .set({ ...outcome, finishedAt: clock() })
      .where(eq(ingestRuns.id, id));
  }

  try {
    const now = clock();
    const [run] = await db
      .insert(ingestRuns)
      .values({ source: source.id, status: "running", startedAt: now })
      .returning({ id: ingestRuns.id });
    if (!run) throw new Error("the run record was not created");
    runId = run.id;

    const outcome = await runInTransaction(deps, source, now);
    if (outcome === null) {
      await finish(run.id, { status: "skipped" });
      return { source: source.id, status: "skipped" };
    }
    if (outcome instanceof IncompleteRun) {
      const { summary } = outcome;
      const error = sanitizeError(outcome.error, deps.secrets);
      await finish(run.id, { status: "failed", error, summary });
      return {
        source: source.id,
        status: "failed",
        error,
        summary,
        ...(outcome.isTransient && { isTransient: true }),
      };
    }
    await finish(run.id, { status: "succeeded", summary: outcome });
    return { source: source.id, status: "succeeded", summary: outcome };
  } catch (cause) {
    const error = sanitizeError(describeError(cause), deps.secrets);
    if (runId !== undefined) {
      try {
        await finish(runId, { status: "failed", error });
      } catch {
        // This hides every reason the write can fail, most likely an unreachable database.
        // The caller still gets the first error, and a later run closes the row as
        // interrupted.
      }
    }
    return {
      source: source.id,
      status: "failed",
      error,
      ...(isTransientFailure(cause) && { isTransient: true }),
    };
  }
}

/** Returns what the source returned, or null if another run of the source holds the lock. */
function runInTransaction(
  {
    db,
    clock,
    fetch,
    createCongressClient,
    deadline,
    detailConcurrency,
    delay,
    explainerClient,
  }: RunDeps,
  source: Source,
  now: Date,
): Promise<RunSummary | IncompleteRun | null> {
  return db.transaction(async (tx) => {
    const [lock] = await tx.execute<{ acquired: boolean }>(
      sql`select pg_try_advisory_xact_lock(hashtext(${source.id})) as acquired`,
    );
    if (!lock?.acquired) return null;

    // A killed process leaves its row at `running`. Holding the lock does not prove that a
    // row is dead, because a run writes its final status just after its transaction
    // releases the lock. An hour's margin does, since runs start every 30 minutes. This
    // goes through `db` so that it stands even if the source then fails.
    await db
      .update(ingestRuns)
      .set({ status: "failed", error: "interrupted", finishedAt: clock() })
      .where(
        and(
          eq(ingestRuns.source, source.id),
          eq(ingestRuns.status, "running"),
          lt(
            ingestRuns.startedAt,
            new Date(clock().getTime() - interruptedAfterMs),
          ),
        ),
      );

    // Through `db`, because a read through `tx` would keep `ingest_runs` locked against a
    // migration until the source finishes.
    const [lastSuccess] = await db
      .select({ startedAt: ingestRuns.startedAt })
      .from(ingestRuns)
      .where(
        and(
          eq(ingestRuns.source, source.id),
          eq(ingestRuns.status, "succeeded"),
        ),
      )
      .orderBy(desc(ingestRuns.startedAt))
      .limit(1);

    return source.run({
      db,
      tx,
      now,
      since: lastSuccess?.startedAt ?? null,
      fetch,
      congress: createCongressClient(source.requestBudget ?? 0),
      clock,
      deadline,
      detailConcurrency,
      delay,
      explainerClient,
    });
  });
}

/**
 * One line for the log, with `note` at its end. The error in a result has already been
 * sanitized.
 */
export function describeResult(
  { source, status, error, summary }: RunResult,
  note?: string,
): string {
  let line = `${source} ${status}`;
  if (error) line += `: ${error}`;
  // A run succeeds even when it skipped records, so say so here.
  if (Number(summary?.failed) > 0) line += `, ${summary?.failed} failed`;
  // The summary holds counts and record IDs, never an error's text. Production's database
  // is private, so the log is where a run's counts can be read.
  if (summary && Object.keys(summary).length > 0) {
    line += ` ${JSON.stringify(summary)}`;
  }
  if (note) line += `; ${note}`;
  return oneLine(line);
}

/** An error can span several lines, and the log gets one line per result. */
export function oneLine(text: string): string {
  return text.replace(/\s+/g, " ");
}

/** Runs the sources one after another. A failure in one does not stop the rest. */
export async function runAll(
  deps: RunDeps,
  sources: Source[],
): Promise<RunResult[]> {
  const results: RunResult[] = [];
  for (const source of sources) {
    results.push(await runSource(deps, source));
  }
  return results;
}
