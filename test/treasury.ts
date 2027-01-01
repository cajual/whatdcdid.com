import { readFileSync } from "node:fs";
import type { z } from "zod";
import type { TreasuryRecords } from "../src/ingest/sources/treasury";
import {
  debtAnswer,
  monthsOf,
  outlaysOf,
  table1Answer,
  table9Answer,
} from "../src/treasury/schemas";

const rowsOf = <T>(name: string, schema: z.ZodType<{ rows: T[] }>) =>
  schema.parse(
    JSON.parse(
      readFileSync(
        new URL(`./fixtures/treasury/${name}`, import.meta.url),
        "utf8",
      ),
    ),
  ).rows;

/** The recorded debt by year, newest on December 14, 2026, and the statements of two months. */
export function treasuryRecords(): TreasuryRecords {
  return {
    days: rowsOf("debt.by-year.json", debtAnswer),
    months: monthsOf(rowsOf("table-1.json", table1Answer)),
    lines: outlaysOf(rowsOf("table-9.json", table9Answer)),
  };
}
