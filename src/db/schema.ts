import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

const runStatuses = ["running", "succeeded", "failed", "skipped"] as const;

export type RunStatus = (typeof runStatuses)[number];

export const ingestRuns = pgTable(
  "ingest_runs",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    source: text().notNull(),
    status: text({ enum: runStatuses }).notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    error: text(),
    summary: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  },
  (table) => [
    // `enum` above only narrows the TypeScript type; this makes Postgres enforce it.
    check(
      "ingest_runs_status_check",
      sql`${table.status} in (${sql.raw(runStatuses.map((status) => `'${status}'`).join(", "))})`,
    ),
    index("ingest_runs_source_status_finished_at_idx").on(
      table.source,
      table.status,
      table.finishedAt,
    ),
  ],
);
