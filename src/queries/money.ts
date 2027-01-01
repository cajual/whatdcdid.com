import { and, asc, desc, eq, max, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  ingestRuns,
  treasuryDebt,
  treasuryMonths,
  treasuryOutlaysByFunction,
} from "../db/schema";
import { lastUpdated } from "../ingest/freshness";
import {
  completeYear,
  type DebtPoint,
  type MoneyMonth,
  type OutlayRow,
} from "../lib/money";
import { inSnapshot } from "./snapshot";

// What each figure counts is in docs/wiki/money-page.md.

export interface MoneyPage {
  /** Null before any record is loaded. */
  debt: {
    newest: Omit<typeof treasuryDebt.$inferSelect, "fetchedAt">;
    /** The last record on or before the same day a year earlier. */
    yearBefore: DebtPoint | null;
    /** The last record of each calendar year, oldest first. The last one is the newest record. */
    byYear: DebtPoint[];
  } | null;
  /** Every stored month, oldest first. */
  months: MoneyMonth[];
  /** The statement of September of the last complete fiscal year. */
  outlays: { statementDate: string; lines: OutlayRow[] } | null;
  updated: Date | null;
}

const point = {
  recordDate: treasuryDebt.recordDate,
  total: treasuryDebt.total,
};

async function debtOf(db: Db): Promise<MoneyPage["debt"]> {
  const [newest] = await db
    .select({
      ...point,
      heldByPublic: treasuryDebt.heldByPublic,
      intragovernmental: treasuryDebt.intragovernmental,
    })
    .from(treasuryDebt)
    .orderBy(desc(treasuryDebt.recordDate))
    .limit(1);
  if (!newest) return null;
  const [yearBefore] = await db
    .select(point)
    .from(treasuryDebt)
    .where(
      sql`${treasuryDebt.recordDate} <= ${newest.recordDate}::date - interval '1 year'`,
    )
    .orderBy(desc(treasuryDebt.recordDate))
    .limit(1);
  const year = sql`extract(year from ${treasuryDebt.recordDate})`;
  const byYear = await db
    .selectDistinctOn([year], point)
    .from(treasuryDebt)
    .orderBy(year, desc(treasuryDebt.recordDate));
  return { newest, yearBefore: yearBefore ?? null, byYear };
}

/** The two figures on money that the home page has. */
export interface MoneySummary {
  debt: DebtPoint | null;
  /** The newest fiscal year of which all twelve months are stored. */
  year: { fiscalYear: number; deficit: string } | null;
}

/** They and the last successful run of `treasury`, in one query for the home page. */
export async function moneySummary(
  db: Db,
): Promise<MoneySummary & { updated: Date | null }> {
  // Always one row, also before anything is loaded.
  const run = db
    .select({ finishedAt: max(ingestRuns.finishedAt).as("finished_at") })
    .from(ingestRuns)
    .where(
      and(
        eq(ingestRuns.source, "treasury"),
        eq(ingestRuns.status, "succeeded"),
      ),
    )
    .as("run");
  const debt = db
    .select(point)
    .from(treasuryDebt)
    .orderBy(desc(treasuryDebt.recordDate))
    .limit(1)
    .as("debt");
  const year = db
    .select({
      fiscalYear: treasuryMonths.fiscalYear,
      deficit: sql<string>`sum(${treasuryMonths.deficit})`.as("year_deficit"),
    })
    .from(treasuryMonths)
    .groupBy(treasuryMonths.fiscalYear)
    .having(sql`count(*) = 12`)
    .orderBy(desc(treasuryMonths.fiscalYear))
    .limit(1)
    .as("year");
  const [row] = await db
    .select({
      updated: run.finishedAt,
      debt: { recordDate: debt.recordDate, total: debt.total },
      year: { fiscalYear: year.fiscalYear, deficit: year.deficit },
    })
    .from(run)
    .leftJoin(debt, sql`true`)
    .leftJoin(year, sql`true`);
  return row ?? { updated: null, debt: null, year: null };
}

/** What the page on money shows, in one snapshot. */
export function moneyPage(db: Db): Promise<MoneyPage> {
  return inSnapshot(db, async (snapshot) => {
    const debt = await debtOf(snapshot);
    const months = await snapshot
      .select({
        monthEnd: treasuryMonths.monthEnd,
        fiscalYear: treasuryMonths.fiscalYear,
        receipts: treasuryMonths.receipts,
        outlays: treasuryMonths.outlays,
        deficit: treasuryMonths.deficit,
        statementDate: treasuryMonths.statementDate,
      })
      .from(treasuryMonths)
      .orderBy(asc(treasuryMonths.monthEnd));
    const year = completeYear(months);
    const statementDate = `${year?.fiscalYear}-09-30`;
    const lines = year
      ? await snapshot
          .select({
            line: treasuryOutlaysByFunction.line,
            name: treasuryOutlaysByFunction.name,
            isTotal: treasuryOutlaysByFunction.isTotal,
            fiscalYearToDateAmount:
              treasuryOutlaysByFunction.fiscalYearToDateAmount,
          })
          .from(treasuryOutlaysByFunction)
          .where(eq(treasuryOutlaysByFunction.statementDate, statementDate))
          .orderBy(asc(treasuryOutlaysByFunction.line))
      : [];
    return {
      debt,
      months,
      outlays: lines.length > 0 ? { statementDate, lines } : null,
      updated: await lastUpdated(snapshot, ["treasury"]),
    };
  });
}
