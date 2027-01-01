import {
  and,
  eq,
  getTableColumns,
  gte,
  inArray,
  lte,
  max,
  type SQL,
  sql,
} from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { z } from "zod";
import {
  ingestRuns,
  treasuryDebt,
  treasuryMonths,
  treasuryOutlaysByFunction,
} from "../../db/schema";
import { fromCents, sumOf } from "../../treasury/cents";
import {
  createTreasuryClient,
  type TreasuryClient,
  TreasuryError,
} from "../../treasury/client";
import {
  CheckError,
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

const sourceId = "treasury";

// How far before the newest stored record a run reads again, to pick up what Treasury corrected.
// It counts from the record and not from the clock, so that a long stop leaves no gap.
const debtWindowDays = 60;
const statementWindowDays = 90;

function daysBefore(day: string, days: number): string {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

/** Where the full history starts. A test gives the start of its own. */
export interface History {
  firstDebtDay: string;
  firstStatement: string;
}
// The first records that Treasury has, checked on 2026-12-31.
const fullHistory: History = {
  firstDebtDay: "1993-04-01",
  firstStatement: "2015-03-31",
};

// The full history is read once a day, because a correction can be to a record of any age.
const fullReadEveryMs = 24 * 60 * 60 * 1000;

/** The first day of the debt and the first statement to ask for. */
interface Window {
  debt: string;
  statement: string;
}

/** The window before the newest stored records, or null if a table is empty. */
async function windowOf(db: SourceContext["db"]): Promise<Window | null> {
  const [debt] = await db
    .select({ day: max(treasuryDebt.recordDate) })
    .from(treasuryDebt);
  const [month] = await db
    .select({ day: max(treasuryMonths.statementDate) })
    .from(treasuryMonths);
  const [outlay] = await db
    .select({ day: max(treasuryOutlaysByFunction.statementDate) })
    .from(treasuryOutlaysByFunction);
  if (!debt?.day || !month?.day || !outlay?.day) return null;
  return {
    debt: daysBefore(debt.day, debtWindowDays),
    statement: daysBefore(outlay.day, statementWindowDays),
  };
}

/**
 * Whether the last full read was tried more than a day ago. One that failed counts too, if its
 * run then read the window: trying again every half hour would only repeat the failure.
 */
async function isFullReadDue(
  db: SourceContext["db"],
  now: Date,
): Promise<boolean> {
  const { source, startedAt, summary } = ingestRuns;
  const [last] = await db
    .select({ at: max(startedAt) })
    .from(ingestRuns)
    .where(
      and(
        eq(source, sourceId),
        sql`(${summary} ->> 'read' = 'full' or ${summary} ->> 'fullReadTriedAt' is not null)`,
      ),
    );
  return !last?.at || now.getTime() - last.at.getTime() > fullReadEveryMs;
}

/**
 * Why a full read failed, in fixed words for the summary, which never has the text of an error.
 * Null if it was not Treasury's answer that failed it.
 */
function problemOf(error: unknown): string | null {
  if (error instanceof LostRecordError) {
    return "a stored record is no longer listed";
  }
  if (error instanceof CheckError) return "the records failed a check";
  if (!(error instanceof TreasuryError)) return null;
  if (error.status === null) return "no response";
  if (error.status !== 200) return `status ${error.status}`;
  return error.isTransient
    ? "an answer that did not arrive"
    : "an answer that cannot be used";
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
    new CheckError(`treasury: the list of ${list} has ${problem}`);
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

// Between two days of the debt. The longest gap so far is five days: from December 31, 1997 to
// January 5, 1998, and from February 18 to 23, 2000.
const longestGapDays = 7;

/** Fails if days are missing from the list: at its start, if that is known, or in between. */
function requireDays(days: string[], first: string | undefined) {
  const inOrder = days.toSorted();
  requireStart("the debt by day", inOrder[0], first);
  for (const [index, day] of inOrder.entries()) {
    const before = inOrder[index - 1];
    if (before && daysBefore(day, longestGapDays) > before) {
      throw new CheckError(
        `treasury: the list of the debt by day has nothing between ${before} and ${day}`,
      );
    }
  }
}

/** Fails if a month between two statements has none, or if the first is not `first`. */
function requireStatements(
  statementDates: Iterable<string>,
  first: string | undefined,
) {
  const inOrder = [...new Set(statementDates)].toSorted();
  requireStart("statements", inOrder[0], first);
  for (const [index, day] of inOrder.entries()) {
    const before = inOrder[index - 1];
    const expected = before && monthEndAfter(before);
    if (expected && day !== expected) {
      throw new CheckError(
        `treasury: the list of statements has none of ${expected}`,
      );
    }
  }
}

function requireStart(
  list: string,
  start: string | undefined,
  first: string | undefined,
) {
  if (first && start !== first) {
    throw new CheckError(
      `treasury: the list of ${list} starts on ${start} and not on ${first}`,
    );
  }
}

/** The last day of the month after that of `day`. */
function monthEndAfter(day: string): string {
  const date = new Date(day);
  // Day 0 of a month is the last day of the one before it.
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 2, 0))
    .toISOString()
    .slice(0, 10);
}

/**
 * Fails unless the two tables have the same statements, with the same outlays for the month of
 * each and for its fiscal year so far.
 */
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
      .map((line) => [line.statementDate, line]),
  );
  for (const day of new Set([...ofYear.keys(), ...totals.keys()])) {
    const fail = (period: string) =>
      new CheckError(
        `treasury: table 9 of ${day} does not have the outlays of table 1 for ${period}`,
      );
    const year = ofYear.get(day) ?? [];
    const total = totals.get(day);
    if (sumOf(year.map(({ outlays }) => outlays)) !== total?.yearToDate) {
      throw fail("the year so far");
    }
    const month = year.find(({ monthEnd }) => monthEnd === day);
    if (month?.outlays !== total.month) throw fail("its month");
  }
}

/** A stored record that Treasury no longer lists. */
class LostRecordError extends CheckError {
  override name = "LostRecordError";
}

/** Fails if a stored day or statement that the answer should have is no longer in it. */
async function requireStored(
  db: SourceContext["db"],
  window: Window | null,
  days: { recordDate: string }[],
  lines: OutlayLine[],
) {
  const listed = new Set(days.map(({ recordDate }) => recordDate));
  const storedDays = await db
    .select({ day: treasuryDebt.recordDate })
    .from(treasuryDebt)
    .where(window ? gte(treasuryDebt.recordDate, window.debt) : undefined)
    .orderBy(treasuryDebt.recordDate);
  const lostDay = storedDays.find(({ day }) => !listed.has(day));
  if (lostDay) {
    throw new LostRecordError(
      `treasury: the debt by day no longer has ${lostDay.day}, which is stored`,
    );
  }
  const statements = new Set(lines.map(({ statementDate }) => statementDate));
  const { statementDate } = treasuryOutlaysByFunction;
  const storedStatements = await db
    .selectDistinct({ day: statementDate })
    .from(treasuryOutlaysByFunction)
    .where(window ? gte(statementDate, window.statement) : undefined)
    .orderBy(statementDate);
  const lost = storedStatements.find(({ day }) => !statements.has(day));
  if (lost) {
    throw new LostRecordError(
      `treasury: the statement of ${lost.day}, which is stored, is no longer listed`,
    );
  }
}

/**
 * Deletes the stored lines that their statement no longer has, and returns how many. Treasury can
 * give the lines of a statement other numbers, and the old ones would count twice.
 */
async function removeOldLines(tx: Tx, lines: OutlayLine[]): Promise<number> {
  const { statementDate, line } = treasuryOutlaysByFunction;
  const listed = Map.groupBy(lines, (each) => each.statementDate);
  const stored = await tx
    .select({ day: statementDate, line })
    .from(treasuryOutlaysByFunction)
    .where(inArray(statementDate, [...listed.keys()]));
  const old = stored.filter(
    (row) => !listed.get(row.day)?.some((each) => each.line === row.line),
  );
  for (const row of old) {
    await tx
      .delete(treasuryOutlaysByFunction)
      .where(and(eq(statementDate, row.day), eq(line, row.line)));
  }
  return old.length;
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
  const linesRemoved = await removeOldLines(tx, lines);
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
    linesRemoved,
  };
}

/** Reads and checks all three lists, from the start of `window` or, without one, of `history`. */
async function read(
  { db, now }: Pick<SourceContext, "db" | "now">,
  client: TreasuryClient,
  window: Window | null,
  history: History,
): Promise<TreasuryRecords> {
  const first = window ? undefined : history;
  const days = complete(
    "the debt by day",
    await client.get(debtUrl(window?.debt ?? null), debtAnswer),
    ({ recordDate }) => recordDate,
    ({ recordDate }) => recordDate,
    now,
  );
  requireDays(
    days.map(({ recordDate }) => recordDate),
    first?.firstDebtDay,
  );
  const lineKey = (row: { statementDate: string; line: number }) =>
    `${row.statementDate} ${row.line}`;
  const statementDay = (row: { statementDate: string }) => row.statementDate;
  const from = window?.statement ?? null;
  const months = monthsOf(
    complete(
      "table 1",
      await client.get(table1Url(from), table1Answer),
      lineKey,
      statementDay,
      now,
    ),
  );
  const lines = outlaysOf(
    complete(
      "table 9",
      await client.get(table9Url(from), table9Answer),
      lineKey,
      statementDay,
      now,
    ),
  );
  requireSameOutlays(months, lines);
  // The same statements as those of table 9, which was just checked.
  requireStatements(months.map(statementDay), first?.firstStatement);
  await requireStored(db, window, days, lines);
  return { days, months, lines };
}

/**
 * The national debt by day, and the months and purposes of the Monthly Treasury Statement, from
 * the Treasury's Fiscal Data API. Either all three are complete and add up, or nothing is stored.
 */
export const createTreasury = (starts: Partial<History> = {}): Source => ({
  id: sourceId,
  async run({ db, tx, now, fetch }) {
    // Fetch everything before the first use of `tx`, so no table is locked while a request
    // is in flight.
    const client = createTreasuryClient(fetch);
    const history = { ...fullHistory, ...starts };
    const readFrom = (window: Window | null) =>
      read({ db, now }, client, window, history);

    const window = await windowOf(db);
    const isFull = !window || (await isFullReadDue(db, now));
    let records: TreasuryRecords;
    let problem: string | null = null;
    try {
      records = await readFrom(isFull ? null : window);
    } catch (error) {
      // A fault in an old record must not keep the new ones out.
      problem = isFull && window ? problemOf(error) : null;
      if (problem === null) throw error;
      records = await readFrom(window);
    }

    const counts = await storeTreasury(tx, records, now);
    return {
      // `isFullReadDue` looks for these in the runs before.
      read: isFull && problem === null ? "full" : "window",
      ...(problem !== null && {
        fullReadTriedAt: now.toISOString(),
        fullReadProblem: problem,
      }),
      ...counts,
      requests: client.requests,
    };
  },
});

export const treasury = createTreasury();
