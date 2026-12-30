import type { Db } from "../db/client";

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type RunSummary = Record<string, number>;

export interface SourceContext {
  /** Every write the source makes goes through this, so a failure rolls all of them back. */
  tx: Tx;
  /** The run's start time. */
  now: Date;
  /** Start time of this source's last successful run. */
  since: Date | null;
  fetch: typeof fetch;
}

export interface Source {
  id: string;
  run(ctx: SourceContext): Promise<RunSummary>;
}

export type RunResult = {
  source: string;
  status: "succeeded" | "failed" | "skipped";
  error?: string;
};
