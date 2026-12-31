import { and, asc, eq, isNotNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { bills } from "../db/schema";
import { lastUpdated } from "../ingest/freshness";
import {
  type BillRow,
  billRowColumns,
  newestAction,
  withDisplayStage,
} from "./bill-rows";
import { type StageCount, stageCounts } from "./bills";
import { isStorable } from "./bounds";
import { inSnapshot } from "./snapshot";

/** How many actions the home page lists. */
export const HOME_ACTIONS = 30;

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

/** What the home page shows, in one snapshot, so that its numbers agree with each other. */
export function homePage(
  db: Db,
  congress: number,
): Promise<{
  counts: StageCount[];
  activity: ActivityRow[];
  updated: Date | null;
}> {
  return inSnapshot(db, async (snapshot) => {
    const [counts, activity, updated] = await Promise.all([
      stageCounts(snapshot, { congress }),
      recentActivity(snapshot, { congress, limit: HOME_ACTIONS }),
      lastUpdated(snapshot, ["members", "bills"]),
    ]);
    return { counts, activity, updated };
  });
}
