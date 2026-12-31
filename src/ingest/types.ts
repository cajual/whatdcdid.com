import type { CongressClient } from "../congress/client";
import type { Db } from "../db/client";

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type RunSummary = Record<string, number | string | string[] | null>;

export interface SourceContext {
  /**
   * For reads before the write phase. It is outside the source's transaction, so it leaves
   * no table locked while the source waits on the network. All writes go through `tx`,
   * except what `bills` and `votes` work out again from stored rows before their first request.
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
  /** How `votes` waits between two files of the Senate. A real wait if absent. */
  delay?: ((ms: number) => Promise<void>) | undefined;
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
  /** Present when the run succeeded. */
  summary?: RunSummary;
};
