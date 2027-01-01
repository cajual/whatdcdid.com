import { PostgresError } from "postgres";
import {
  type CongressClient,
  RequestBudgetExhausted,
} from "../congress/client";
import { RequestError } from "./fetch";
import {
  IncompleteRun,
  type RunSummary,
  type SourceContext,
  type Tx,
} from "./types";

// What `members`, `bills`, and `votes` share: ending a run that has a short list, fetching
// details of listed records, and skipping a record that fails. The rules are in
// docs/wiki/architecture.md, under "Limits on a run", and for lists in
// docs/wiki/integration-congress-api.md, under "A list can skip records".

// How many records are fetched at once. The wait is per request and the API answers requests
// side by side, as the measurements in docs/wiki/architecture.md show.
const defaultConcurrency = 8;
// This many temporary failures with no success between them means that the API is down.
const maxFailuresInARow = 5;
/** How many records a summary names. */
export const maxFailedIds = 10;
// From this many new failures on, a run with more of them than good details fails. The
// fault then lies in the API or our schema, and a succeeded run would hide it. A record that
// failed before is not counted, or ten broken records would fail every run.
const minNewFailuresToFailRun = 10;

/** A member, a bill, or a vote whose detail is to be fetched. */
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

/** Why a request failed, in a word or a status that is safe to store in the summary. */
export function failureReason({ status, isTransient }: RequestError): string {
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
 * A list that gave `distinct` different records, fewer than the API counts in it, or one
 * without a count, which nothing shows to be whole.
 */
export type ShortList = {
  path: string;
  distinct: number;
  count: number | null;
};

export function isShort({ distinct, count }: Omit<ShortList, "path">): boolean {
  return count === null || distinct < count;
}

/**
 * What a run returns. One with short lists must not succeed, because that would hide the
 * missing records. `source` is the source's ID, which is also the plural of what it stores.
 */
export function endRun(
  source: string,
  shortLists: ShortList[],
  summary: RunSummary,
): RunSummary | IncompleteRun {
  if (shortLists.length === 0) return summary;
  return new IncompleteRun(
    shortLists
      .map(({ path, distinct, count }) =>
        count === null
          ? `${source}: the list ${path} gave no count of its ${source}`
          : `${source}: the list ${path} has ${distinct} of its ${count} ${source}`,
      )
      .join("; "),
    summary,
  );
}

type StopReason = "budget" | "deadline" | "failures";

type Outcome<D> =
  | { kind: "fetched"; detail: D }
  | { kind: "failed"; reason: string; isTransient: boolean }
  /** The allowance ran out partway, after this many requests. */
  | { kind: "dropped"; requests: number };

/** Fetches one record and turns a failed request into an outcome. */
async function fetchOutcome<R, D>(
  record: R,
  fetchOne: (record: R, onRequest: () => void) => Promise<D | null>,
): Promise<Outcome<D>> {
  let requests = 0;
  const count = () => {
    requests += 1;
  };
  try {
    const detail = await fetchOne(record, count);
    return detail === null
      ? { kind: "failed", reason: "mismatch", isTransient: false }
      : { kind: "fetched", detail };
  } catch (error) {
    if (error instanceof RequestBudgetExhausted) {
      return { kind: "dropped", requests };
    }
    if (!(error instanceof RequestError)) throw error;
    return {
      kind: "failed",
      reason: failureReason(error),
      isTransient: error.isTransient,
    };
  }
}

/**
 * Fetches details from the Congress.gov API as `fetchRecords` does. `fetchOne` must send its
 * requests through the client it is given.
 */
export function fetchDetails<R extends DetailRecord, D>(
  { congress: client, clock, deadline, detailConcurrency }: SourceContext,
  records: R[],
  minRequests: number,
  fetchOne: (client: CongressClient, record: R) => Promise<D | null>,
) {
  return fetchRecords<R, D>(
    { budget: client, clock, deadline, detailConcurrency },
    records,
    minRequests,
    (record, onRequest) => {
      const counting: CongressClient = {
        get: (path, schema, params) =>
          client.get(path, schema, params, onRequest),
        getAll: (path, schema, params) =>
          client.getAll(path, schema, params, onRequest),
        getList: (path, schema, params) =>
          client.getList(path, schema, params, onRequest),
        get remaining() {
          return client.remaining;
        },
      };
      return fetchOne(counting, record);
    },
  );
}

/**
 * Fetches details, several records at once, until none are left or a limit stops it, and
 * skips one that fails. Records start in the order of `records`, and the results come back
 * in that order, whichever answer arrives first. `fetchOne` returns null if the answer is
 * for another record, and calls `onRequest` for each request that counts against the budget.
 * `minRequests` is what a record normally takes.
 */
export async function fetchRecords<R extends DetailRecord, D>(
  {
    budget,
    clock,
    deadline,
    detailConcurrency = defaultConcurrency,
  }: Pick<SourceContext, "clock" | "deadline" | "detailConcurrency"> & {
    budget: { readonly remaining: number };
  },
  records: R[],
  minRequests: number,
  fetchOne: (record: R, onRequest: () => void) => Promise<D | null>,
) {
  // By position in `records`. The records that were started are always the first ones.
  const outcomes: Outcome<D>[] = [];
  let started = 0;
  let inFlight = 0;
  // Every record before this position has its outcome.
  let settled = 0;
  let failuresInARow = 0;
  // Why a record was last not started. A later start makes it out of date.
  let refusedBy: StopReason | null = null;
  const bugs: unknown[] = [];
  // Workers waiting for the first unsettled record. Woken whenever a record finishes.
  let wakeWaiting: (() => void)[] = [];

  /** Reads outcomes in the order of `records`, up to the first one still in flight. */
  function countFailuresInARow() {
    while (failuresInARow < maxFailuresInARow) {
      const outcome = outcomes[settled];
      if (outcome === undefined) return;
      settled += 1;
      if (outcome.kind === "fetched") failuresInARow = 0;
      // A record that is missing or invalid says nothing about the API, so it neither
      // counts nor starts the count again. Otherwise a few of them could stop every run.
      if (outcome.kind === "failed" && outcome.isTransient) failuresInARow += 1;
    }
  }

  function whyNotStart(): StopReason | null {
    if (failuresInARow === maxFailuresInARow) return "failures";
    // The records in flight may still need their requests, so leave enough for them too.
    if (budget.remaining < minRequests * (inFlight + 1)) return "budget";
    return clock() >= deadline ? "deadline" : null;
  }

  // A worker that may not start a record ends. Others may finish and free the requests it
  // was refused, and the last one to finish always asks again.
  async function work() {
    while (bugs.length === 0) {
      const index = started;
      const record = records[index];
      if (record === undefined) return;
      refusedBy = whyNotStart();
      if (refusedBy !== null) return;
      // Failures behind a slow record cannot be counted yet, so do not run far ahead of it.
      if (index >= settled + 2 * detailConcurrency) {
        await new Promise<void>((resolve) => wakeWaiting.push(resolve));
        continue;
      }
      started += 1;
      inFlight += 1;
      try {
        outcomes[index] = await fetchOutcome(record, fetchOne);
        countFailuresInARow();
      } catch (error) {
        // Thrown below, once no request is in flight any more.
        bugs.push(error);
      }
      inFlight -= 1;
      for (const wake of wakeWaiting) wake();
      wakeWaiting = [];
    }
  }
  await Promise.all(Array.from({ length: detailConcurrency }, work));
  if (bugs.length > 0) throw bugs[0];

  const isStopped = failuresInARow === maxFailuresInARow;
  const fetched: Fetched<R, D>[] = [];
  const failures: Failure<R>[] = [];
  let largestDropped: { record: R; requests: number } | null = null;
  for (const [index, record] of records.slice(0, started).entries()) {
    const outcome = outcomes[index];
    // Past the fifth failure only what says something about the record itself is kept. The
    // rest was in flight when the API was already in trouble, and counts as not tried.
    const isPastStop = isStopped && index >= settled;
    if (outcome?.kind === "fetched") {
      fetched.push({ record, detail: outcome.detail });
    } else if (outcome?.kind === "failed") {
      if (isPastStop && outcome.isTransient) continue;
      failures.push({ record, reason: outcome.reason });
    } else if (
      outcome?.kind === "dropped" &&
      !isPastStop &&
      outcome.requests > (largestDropped?.requests ?? 0)
    ) {
      largestDropped = { record, requests: outcome.requests };
    }
  }
  if (largestDropped !== null && fetched.length === 0) {
    // The whole allowance finished nothing, so the next run would do no better. Marking the
    // record that used the most as failed puts it last, where it cannot stop every run.
    failures.push({ record: largestDropped.record, reason: "too large" });
  }

  // Why details were left for the next run, or null if every one was asked for.
  let stoppedBy: StopReason | null = null;
  if (isStopped) stoppedBy = "failures";
  else if (largestDropped !== null) stoppedBy = "budget";
  else if (started < records.length) stoppedBy = refusedBy;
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

/** Whether the new failures show a fault that affects most records. */
export function isLastingFault(
  failures: Failure<DetailRecord>[],
  goodCount: number,
): boolean {
  const count = failures.filter(
    ({ record }) => record.failedAt === null,
  ).length;
  return count >= minNewFailuresToFailRun && count > goodCount;
}

/** The first failures, as the summary names them. */
export function nameFailures(failures: Failure<DetailRecord>[]): string[] {
  return failures.slice(0, maxFailedIds).map(describeFailure);
}

/**
 * The summary's fields about failures. Throws if they show a fault that affects most
 * records. `source` is the source's ID, which is also the plural of what it stores.
 * `goodCount` is the number of details read without a fault, stored or already up to date.
 */
export function summarizeFailures(
  source: string,
  failures: Failure<DetailRecord>[],
  goodCount: number,
) {
  const newFailures = failures.filter(({ record }) => record.failedAt === null);
  if (isLastingFault(failures, goodCount)) {
    // This rolls back the marks too, so the next run counts the same failures as new.
    const examples = newFailures.slice(0, 3).map(describeFailure).join(", ");
    throw new Error(
      `${source}: ${newFailures.length} ${source} failed for the first time and ${goodCount} details had no fault (${examples}, ...)`,
    );
  }
  return {
    failed: failures.length,
    newFailures: newFailures.length,
    failedIds: nameFailures(failures),
  };
}
