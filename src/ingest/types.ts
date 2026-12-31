import type { CongressClient } from "../congress/client";
import type { Db } from "../db/client";

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type RunSummary = Record<string, number | string | null>;

export interface SourceContext {
  /** Every write the source makes goes through this, so a failure rolls all of them back. */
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
}

export interface Source {
  id: string;
  /** The most Congress.gov requests one run may send. None if absent. */
  requestBudget?: number;
  run(ctx: SourceContext): Promise<RunSummary>;
}

export type RunResult = {
  source: string;
  status: "succeeded" | "failed" | "skipped";
  error?: string;
};
