import { count, type SQL, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { type BillType, bills } from "../db/schema";
import { type DisplayStage, displayStage } from "../lib/stages";
import { clampPage } from "./bounds";
import { inSnapshot } from "./snapshot";

// What the queries that list bills share. The rules are in docs/wiki/queries.md.

export const PAGE_SIZE = 50;

export interface BillRow {
  congress: number;
  type: BillType;
  number: number;
  title: string;
  /** Null for a reserved number. */
  latestActionDate: string | null;
  displayStage: DisplayStage;
  /** Congress.gov may have a change that is not stored yet. */
  pending: boolean;
}

export interface Page<Item> {
  items: Item[];
  total: number;
  page: number;
  /** 0 when there are no items at all. */
  pages: number;
}

/**
 * `displayStage` in SQL, for counting and filtering. A database test fails if the two stop
 * agreeing.
 */
export const displayStageSql = sql<DisplayStage>`case
  when ${bills.detailVersion} is null then 'not-loaded'
  when split_part(${bills.detailVersion}, '|', 2) = '0' then
    case when ${bills.latestActionDate} is null or ${bills.needsDetail}
      then 'no-actions' else 'none' end
  else coalesce(${bills.stage}, 'none')
end`;

/** Newest first. Postgres would put the bills that have no action at the top. */
export const newestAction = sql`${bills.latestActionDate} desc nulls last`;

export const billRowColumns = {
  congress: bills.congress,
  type: bills.type,
  number: bills.number,
  title: bills.title,
  latestActionDate: bills.latestActionDate,
  stage: bills.stage,
  detailVersion: bills.detailVersion,
  needsDetail: bills.needsDetail,
};

/** Puts `displayStage` in place of the two columns that only it may read, and names `pending`. */
export function withDisplayStage<
  Row extends Parameters<typeof displayStage>[0],
>(
  row: Row,
): Omit<Row, "stage" | "detailVersion" | "needsDetail"> & {
  displayStage: DisplayStage;
  pending: boolean;
} {
  const { stage, detailVersion, needsDetail, ...rest } = row;
  return { ...rest, displayStage: displayStage(row), pending: needsDetail };
}

/** The page for a request that nothing can match. */
export function emptyPage(requestedPage: number): Page<never> {
  return { items: [], total: 0, page: clampPage(requestedPage), pages: 0 };
}

/** One page of the bills that match. `clampPage` says how a page out of range is read. */
export async function pageOfBills(
  db: Db,
  where: SQL | undefined,
  orderBy: SQL[],
  requestedPage: number,
  pageSize = PAGE_SIZE,
): Promise<Page<BillRow>> {
  const page = clampPage(requestedPage);
  // A page past the end has no rows to carry the total, so the total is its own query.
  const [rows, [counted]] = await inSnapshot(db, (snapshot) =>
    Promise.all([
      snapshot
        .select(billRowColumns)
        .from(bills)
        .where(where)
        .orderBy(...orderBy)
        .limit(pageSize)
        .offset((page - 1) * pageSize),
      snapshot.select({ total: count() }).from(bills).where(where),
    ]),
  );
  const total = counted?.total ?? 0;
  return {
    items: rows.map(withDisplayStage),
    total,
    page,
    pages: Math.ceil(total / pageSize),
  };
}
