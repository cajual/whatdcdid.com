import type { CongressClient } from "../congress/client";
import type { Db } from "../db/client";
import type { ExplainerClient, ExplainersSkipped } from "../explainers/model";

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type RunSummary = Record<string, number | string | string[] | null>;

export interface SourceContext {
  /**
   * For reads before the write phase. It is outside the source's transaction, so it leaves
   * no table locked while the source waits on the network. All writes go through `tx`,
   * except what `bills` and `votes` work out again from stored rows before their first request,
   * and the answers that `explainers` pays for.
   */
  db: Db;
  /**
   * Every write the source makes goes through this, so a failure rolls all of them back. A
   * table it touches stays locked until the run ends, so finish every request first.
   */
  tx: Tx;
  /** The run's start time. */
  now: Date;
  /** Start time of this source's last successful run. */
  since: Date | null;
  fetch: typeof fetch;
  /** Can send `requestBudget` requests in this run. */
  congress: CongressClient;
  /** The current time, which moves on during the run, unlike `now`. */
  clock: () => Date;
  /** A long source stops at this time and leaves the rest for its next run. */
  deadline: Date;
  /** How many records' details to fetch at once. The default is in details.ts. */
  detailConcurrency?: number | undefined;
  /** How a source waits between two requests to one site. A real wait if absent. */
  delay?: ((ms: number) => Promise<void>) | undefined;
  /** Asks the model for explanations, or why `explainers` may not. Absent means `off`. */
  explainerClient?: ExplainerClient | ExplainersSkipped | undefined;
}

/**
 * What a source returns instead of a summary when part of what it had to read is missing and
 * the rest was stored. The writes are committed, and the run is recorded as failed with this
 * error and summary, so the next run gets the same `since`. To undo the writes, throw.
 */
export class IncompleteRun {
  constructor(
    readonly error: string,
    readonly summary: RunSummary,
    /** Set it only if what is missing is missing because of a transient request error. */
    readonly isTransient = false,
  ) {}
}

export interface Source {
  id: string;
  /** The most Congress.gov requests one run may send. None if absent. */
  requestBudget?: number;
  run(ctx: SourceContext): Promise<RunSummary | IncompleteRun>;
}

export type RunResult = {
  source: string;
  status: "succeeded" | "failed" | "skipped";
  error?: string;
  /** Present when the run failed because an outside service was unavailable for now. */
  isTransient?: true;
  /** Present when the run succeeded, or failed as an `IncompleteRun`. */
  summary?: RunSummary;
};
