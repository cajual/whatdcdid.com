import { PostgresError } from "postgres";
import { CongressApiError, RequestBudgetExhausted } from "../congress/client";
import type { SourceContext, Tx } from "./types";

// What `members` and `bills` share: fetching the details of listed records one by one, and
// skipping a record that fails. The rules are in docs/wiki/architecture.md, under "Limits
// on a run".

// This many temporary failures with no success between them means that the API is down.
const maxFailuresInARow = 5;
const maxFailedIds = 10;
// From this many new failures on, a run with more of them than stored details fails. The
// fault then lies in the API or our schema, and a succeeded run would hide it. A record that
// failed before is not counted, or ten broken records would fail every run.
const minNewFailuresToFailRun = 10;

/** A member or a bill whose detail is to be fetched. */
export type DetailRecord = {
  /** Names the record in the run's summary. */
  label: string;
  /** When the detail last failed, or null if it has not failed since it was last stored. */
  failedAt: Date | null;
};

export type Fetched<R, D> = { record: R; detail: D };

/** `reason` is stored in the summary, so it never holds an error's text. */
export type Failure<R> = { record: R; reason: string };

/** Orders records that have not failed first, then the others, oldest failure first. */
export function compareFailedAt(a: DetailRecord, b: DetailRecord): number {
  // Null counts as 0.
  return Number(a.failedAt) - Number(b.failedAt);
}

export function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** Why a detail failed, in a word or a status that is safe to store in the summary. */
function failureReason({ status, isTransient }: CongressApiError): string {
  const isSuccess = status !== null && status >= 200 && status < 300;
  // A success that is an error here had a body that did not match, or that never arrived.
  if (isSuccess && !isTransient) return "invalid";
  return status === null || isSuccess ? "no response" : String(status);
}

/**
 * The SQLSTATE of an error caused by the values being written: class 22 (a value its column
 * cannot hold) or 23 (a broken constraint). Null for any other error, such as a missing
 * column or a lost connection, which is not one record's fault.
 */
function badValueCode(error: unknown): string | null {
  // Drizzle wraps the driver's error and keeps it as the cause.
  const cause = error instanceof Error ? (error.cause ?? error) : error;
  if (!(cause instanceof PostgresError)) return null;
  return /^2[23]/.test(cause.code) ? cause.code : null;
}

/**
 * Fetches details in the order of `records` until none are left or a limit stops it, and
 * skips one that fails. `fetchOne` returns null if the answer is for another record. No
 * record is started with fewer than `minRequests` requests left.
 */
export async function fetchDetails<R extends DetailRecord, D>(
  { congress: client, clock, deadline }: SourceContext,
  records: R[],
  minRequests: number,
  fetchOne: (record: R) => Promise<D | null>,
) {
  const fetched: Fetched<R, D>[] = [];
  const failures: Failure<R>[] = [];
  let failuresInARow = 0;
  // Why details were left for the next run, or null if every one was asked for.
  let stoppedBy: "budget" | "deadline" | "failures" | null = null;

  for (const [index, record] of records.entries()) {
    if (client.remaining < minRequests) {
      stoppedBy = "budget";
      break;
    }
    if (clock() >= deadline) {
      stoppedBy = "deadline";
      break;
    }
    try {
      const detail = await fetchOne(record);
      if (detail === null) {
        failures.push({ record, reason: "mismatch" });
        continue;
      }
      fetched.push({ record, detail });
      failuresInARow = 0;
    } catch (error) {
      if (error instanceof RequestBudgetExhausted) {
        // The first record had the whole allowance, so no later run could finish it either.
        // Marking it as failed puts it last, where it cannot stop every run.
        if (index === 0) failures.push({ record, reason: "too large" });
        stoppedBy = "budget";
        break;
      }
      if (!(error instanceof CongressApiError)) throw error;
      failures.push({ record, reason: failureReason(error) });
      // A record that is missing or invalid says nothing about the API, so it neither
      // counts nor starts the count again. Otherwise a few of them could stop every run.
      if (error.isTransient) failuresInARow += 1;
      if (failuresInARow === maxFailuresInARow) {
        stoppedBy = "failures";
        break;
      }
    }
  }
  return { fetched, failures, stoppedBy };
}

/** Stores each detail in its own savepoint, and skips one whose values Postgres rejects. */
export async function storeDetails<R, D>(
  tx: Tx,
  fetched: Fetched<R, D>[],
  storeOne: (savepoint: Tx, record: R, detail: D) => Promise<void>,
) {
  const rejected: Failure<R>[] = [];
  for (const { record, detail } of fetched) {
    try {
      // A nested transaction is a savepoint, so this undoes one record only.
      await tx.transaction((savepoint) => storeOne(savepoint, record, detail));
    } catch (error) {
      const code = badValueCode(error);
      if (code === null) throw error;
      rejected.push({ record, reason: `not stored (${code})` });
    }
  }
  return { storedCount: fetched.length - rejected.length, rejected };
}

function describeFailure({ record, reason }: Failure<DetailRecord>): string {
  return `${record.label}: ${reason}`;
}

/**
 * The summary's fields about failures. Throws if the new failures show a fault that affects
 * most records. `source` is the source's ID, which is also the plural of what it stores.
 */
export function summarizeFailures(
  source: string,
  failures: Failure<DetailRecord>[],
  storedCount: number,
) {
  const newFailures = failures.filter(({ record }) => record.failedAt === null);
  if (
    newFailures.length >= minNewFailuresToFailRun &&
    newFailures.length > storedCount
  ) {
    // This rolls back the marks too, so the next run counts the same failures as new.
    const examples = newFailures.slice(0, 3).map(describeFailure).join(", ");
    throw new Error(
      `${source}: ${newFailures.length} ${source} failed for the first time and ${storedCount} details were stored (${examples}, ...)`,
    );
  }
  return {
    failed: failures.length,
    newFailures: newFailures.length,
    failedIds: failures.slice(0, maxFailedIds).map(describeFailure),
  };
}
