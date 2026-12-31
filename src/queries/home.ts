import { and, asc, eq, isNotNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { bills } from "../db/schema";
import {
  type BillRow,
  billRowColumns,
  newestAction,
  withDisplayStage,
} from "./bill-rows";
import { isStorable } from "./bounds";

export interface ActivityRow extends BillRow {
  /** Null when Congress.gov gives the action no text. */
  latestActionText: string | null;
}

/** The bills of a Congress whose latest action is newest. */
export async function recentActivity(
  db: Db,
  { congress, limit }: { congress: number; limit: number },
): Promise<ActivityRow[]> {
  if (!isStorable(congress)) return [];
  const rows = await db
    .select({ ...billRowColumns, latestActionText: bills.latestActionText })
    .from(bills)
    .where(and(eq(bills.congress, congress), isNotNull(bills.latestActionDate)))
    .orderBy(newestAction, asc(bills.type), asc(bills.number))
    .limit(limit);
  return rows.map(withDisplayStage);
}
