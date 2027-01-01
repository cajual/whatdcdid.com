import { getTableColumns, gte, lte, max, type SQL, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { z } from "zod";
import {
  treasuryDebt,
  treasuryMonths,
  treasuryOutlaysByFunction,
} from "../../db/schema";
import { fromCents, sumOf } from "../../treasury/cents";
import { createTreasuryClient } from "../../treasury/client";
import {
  debtAnswer,
  debtUrl,
  fiscalYearOf,
  monthsOf,
  type OutlayLine,
  outlaysOf,
  type StatementMonth,
  table1Answer,
  table1Url,
  table9Answer,
  table9Url,
} from "../../treasury/schemas";
import type { Source, SourceContext, Tx } from "../types";

// How far before the newest stored record a run reads again, to pick up what Treasury corrected.
// It counts from the record and not from the clock, so that a long stop leaves no gap.
const debtWindowDays = 60;
const statementWindowDays = 90;

function daysBefore(day: string, days: number): string {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

/** The newest stored day of the debt and the newest statement. Null asks for the full history. */
async function newestStored(db: SourceContext["db"]) {
  const [debt] = await db
    .select({ day: max(treasuryDebt.recordDate) })
    .from(treasuryDebt);
  const [month] = await db
    .select({ day: max(treasuryMonths.statementDate) })
    .from(treasuryMonths);
  const [outlay] = await db
    .select({ day: max(treasuryOutlaysByFunction.statementDate) })
    .from(treasuryOutlaysByFunction);
  return {
    debt: debt?.day ?? null,
    // A run writes both tables or neither, so their newest statements are the same.
    statement: month?.day && outlay?.day ? outlay.day : null,
  };
}

/**
 * The rows of an answer that has every row the API counts, each once. A run that succeeds makes
 * the page look up to date, so an empty or partial answer must fail it.
 */
function complete<Row>(
  list: string,
  { rows, total }: { rows: Row[]; total: number },
  keyOf: (row: Row) => string,
  dayOf: (row: Row) => string,
  now: Date,
): Row[] {
  const fail = (problem: string) =>
    new Error(`treasury: the list of ${list} has ${problem}`);
  if (rows.length === 0) throw fail("no rows");
  const different = new Set(rows.map(keyOf)).size;
  if (different < total) {
    throw fail(`${different} different rows, and the API counts ${total}`);
  }
  if (rows.length !== total) {
    throw fail(`${rows.length} rows, and the API counts ${total}`);
  }
  // Such a record would stay the newest one on the page until its day comes.
  const today = now.toISOString().slice(0, 10);
  const early = rows.map(dayOf).find((day) => day > today);
  if (early) {
    throw fail(`a record of ${early}, which is after the day of the run`);
  }
  return rows;
}

/** Fails unless the two tables have the same statements with the same outlays for the year so far. */
function requireSameOutlays(months: StatementMonth[], lines: OutlayLine[]) {
  const ofYear = Map.groupBy(
    months.filter(
      ({ fiscalYear, statementDate }) =>
        fiscalYear === fiscalYearOf(statementDate),
    ),
    ({ statementDate }) => statementDate,
  );
  const totals = new Map(
    lines
      .filter(({ isTotal }) => isTotal)
      .map(({ statementDate, yearToDate }) => [statementDate, yearToDate]),
  );
  for (const day of new Set([...ofYear.keys(), ...totals.keys()])) {
    const outlays = ofYear.get(day)?.map((month) => month.outlays);
    if (!outlays || sumOf(outlays) !== totals.get(day)) {
      throw new Error(
        `treasury: table 9 of ${day} does not have the outlays of table 1`,
      );
    }
  }
}

/** Fails if Treasury no longer lists a stored record that the answer should have. */
async function requireStored(
  db: SourceContext["db"],
  { debt, statement }: { debt: string | null; statement: string | null },
  days: { recordDate: string }[],
  lines: OutlayLine[],
) {
  if (debt !== null) {
    const listed = new Set(days.map(({ recordDate }) => recordDate));
    const stored = await db
      .select({ day: treasuryDebt.recordDate })
      .from(treasuryDebt)
      .where(gte(treasuryDebt.recordDate, debt));
    const lost = stored.find(({ day }) => !listed.has(day));
    if (lost) {
      throw new Error(
        `treasury: the debt by day no longer has ${lost.day}, which is stored`,
      );
    }
  }
  if (statement !== null) {
    const keyOf = (day: string, line: number) => `${day} ${line}`;
    const listed = new Set(
      lines.map(({ statementDate, line }) => keyOf(statementDate, line)),
    );
    const table = treasuryOutlaysByFunction;
    const stored = await db
      .select({ day: table.statementDate, line: table.line })
      .from(table)
      .where(gte(table.statementDate, statement))
      .orderBy(table.statementDate, table.line);
    const lost = stored.find(({ day, line }) => !listed.has(keyOf(day, line)));
    if (lost) {
      throw new Error(
        `treasury: table 9 no longer has line ${lost.line} of ${lost.day}, which is stored`,
      );
    }
  }
}

const excluded = (name: string) => sql`excluded.${sql.identifier(name)}`;

/** Writes the rows that are new or have changed, and returns how many those were. */
async function store<Table extends PgTable>(
  tx: Tx,
  table: Table,
  keys: readonly (keyof Table["_"]["columns"] & string)[],
  rows: Table["$inferInsert"][],
  condition: SQL = sql`true`,
): Promise<number> {
  const columns = getTableColumns(table);
  const content = Object.entries(columns).filter(
    ([key]) => !keys.includes(key) && key !== "fetchedAt",
  );
  const isChanged = sql`(${sql.join(
    content.map(([, column]) => column),
    sql`, `,
  )}) is distinct from (${sql.join(
    content.map(([, { name }]) => excluded(name)),
    sql`, `,
  )})`;
  const written = await tx
    .insert(table)
    .values(rows)
    .onConflictDoUpdate({
      target: keys.flatMap((key) => columns[key] ?? []),
      set: Object.fromEntries(
        Object.entries(columns)
          .filter(([key]) => !keys.includes(key))
          .map(([key, { name }]) => [key, excluded(name)]),
      ) as never,
      setWhere: sql`${isChanged} and ${condition}`,
    })
    .returning({ one: sql`1` });
  return written.length;
}

/** What one run reads: the days of the debt, and every month and line of each statement. */
export interface TreasuryRecords {
  days: z.infer<typeof debtAnswer>["rows"];
  months: StatementMonth[];
  lines: OutlayLine[];
}

/** Writes what is new or has changed, and returns how much there was and how much that was. */
export async function storeTreasury(
  tx: Tx,
  { days, months, lines }: TreasuryRecords,
  now: Date,
) {
  // Treasury restates months, so each comes from the newest statement that has it.
  const latest = new Map(
    months
      .toSorted((a, b) => a.statementDate.localeCompare(b.statementDate))
      .map((month) => [month.monthEnd, month]),
  );

  const debtStored = await store(
    tx,
    treasuryDebt,
    ["recordDate"],
    days.map(({ recordDate, total, heldByPublic, intragovernmental }) => ({
      recordDate,
      total: fromCents(total),
      heldByPublic: heldByPublic === null ? null : fromCents(heldByPublic),
      intragovernmental:
        intragovernmental === null ? null : fromCents(intragovernmental),
      fetchedAt: now,
    })),
  );
  const monthsStored = await store(
    tx,
    treasuryMonths,
    ["monthEnd"],
    [...latest.values()].map((month) => ({
      ...month,
      receipts: fromCents(month.receipts),
      outlays: fromCents(month.outlays),
      deficit: fromCents(month.deficit),
      fetchedAt: now,
    })),
    lte(treasuryMonths.statementDate, excluded("statement_date")),
  );
  const linesStored = await store(
    tx,
    treasuryOutlaysByFunction,
    ["statementDate", "line"],
    lines.map(({ statementDate, line, name, isTotal, ...amounts }) => ({
      statementDate,
      line,
      name,
      isTotal,
      monthAmount: fromCents(amounts.month),
      fiscalYearToDateAmount: fromCents(amounts.yearToDate),
      priorFiscalYearToDateAmount: fromCents(amounts.priorYearToDate),
      fetchedAt: now,
    })),
  );
  return {
    debtListed: days.length,
    debtStored,
    statements: new Set(lines.map(({ statementDate }) => statementDate)).size,
    monthsListed: latest.size,
    monthsStored,
    linesListed: lines.length,
    linesStored,
  };
}

/**
 * The national debt by day, and the months and purposes of the Monthly Treasury Statement, from
 * the Treasury's Fiscal Data API. Either all three are complete and add up, or nothing is stored.
 */
export const treasury: Source = {
  id: "treasury",
  async run({ db, tx, now, fetch }) {
    // Fetch everything before the first use of `tx`, so no table is locked while a request
    // is in flight.
    const newest = await newestStored(db);
    const from = {
      debt: newest.debt && daysBefore(newest.debt, debtWindowDays),
      statement:
        newest.statement && daysBefore(newest.statement, statementWindowDays),
    };
    const client = createTreasuryClient(fetch);
    const days = complete(
      "the debt by day",
      await client.get(debtUrl(from.debt), debtAnswer),
      ({ recordDate }) => recordDate,
      ({ recordDate }) => recordDate,
      now,
    );
    const lineKey = (row: { statementDate: string; line: number }) =>
      `${row.statementDate} ${row.line}`;
    const statementDay = (row: { statementDate: string }) => row.statementDate;
    const months = monthsOf(
      complete(
        "table 1",
        await client.get(table1Url(from.statement), table1Answer),
        lineKey,
        statementDay,
        now,
      ),
    );
    const lines = outlaysOf(
      complete(
        "table 9",
        await client.get(table9Url(from.statement), table9Answer),
        lineKey,
        statementDay,
        now,
      ),
    );
    requireSameOutlays(months, lines);
    await requireStored(db, from, days, lines);

    const counts = await storeTreasury(tx, { days, months, lines }, now);
    return { ...counts, requests: client.requests };
  },
};
