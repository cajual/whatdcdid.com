import {
  and,
  asc,
  between,
  count,
  countDistinct,
  eq,
  inArray,
  type SQL,
  sql,
} from "drizzle-orm";
import type { Db } from "../db/client";
import { billActions, bills, type Chamber } from "../db/schema";
import { lastUpdated } from "../ingest/freshness";
import {
  type BillRow,
  billRowColumns,
  displayStageSql,
  withDisplayStage,
} from "./bill-rows";
import {
  type BillEvent,
  billEvents,
  current,
  type DayWindow,
  datesNotCurrent,
  eventDays,
  happenedIn,
  type StageCount,
  type StageFilter,
  stageCounts,
  stagesOf,
} from "./bills";
import { isStorable } from "./bounds";
import { membersListPage } from "./members";
import { inSnapshot } from "./snapshot";

const WINDOW_DAYS = 30;

/** The day that lies `days` after the UTC day of `now`, as YYYY-MM-DD. */
function dayAfter(now: Date, days: number): string {
  return new Date(now.getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

/** The 30 days that end on the UTC day of `now`, and the 30 before them. */
export function homeWindow(now: Date): {
  window: DayWindow;
  before: DayWindow;
} {
  return {
    window: { from: dayAfter(now, 1 - WINDOW_DAYS), to: dayAfter(now, 0) },
    before: {
      from: dayAfter(now, 1 - 2 * WINDOW_DAYS),
      to: dayAfter(now, -WINDOW_DAYS),
    },
  };
}

export interface HomeDay {
  date: string;
  house: number;
  senate: number;
}

export interface HomeCard {
  key: BillEvent;
  /** The bills to which it happened in the window, each once. */
  total: number;
  /** The same for the 30 days before. */
  previous: number;
  /**
   * Every day of the window, oldest first. A bill is on each day it had an action, and in both
   * chambers if both passed it, so the days can add up to more than the total.
   */
  days: HomeDay[];
}

/** How far the days that every card but the one for introductions needs can be relied on. */
export interface MilestoneLoading {
  /** Bills whose detail is not loaded, as the trackers count them. */
  notLoaded: number;
  /**
   * Loaded bills whose dates for passages, laws, and failed votes are not filled in, as before
   * the first fill after a deploy.
   */
  undated: number;
  /** Bills with the days of their last full load and an update waiting. */
  awaitingUpdate: number;
}

async function readTotals(
  db: Db,
  congress: number,
  now: Date,
): Promise<Record<string, number>> {
  const { window, before } = homeWindow(now);
  // The condition is the one the bills list filters by, so the two cannot disagree.
  const countIn = (event: BillEvent, days: DayWindow) =>
    sql<number>`(count(*) filter (where ${happenedIn({ event, ...days })}))::int`;
  const columns = Object.fromEntries(
    billEvents.flatMap((event) => [
      [`${event} total`, countIn(event, window)],
      [`${event} previous`, countIn(event, before)],
    ]),
  );
  // Read in the same pass, because it is one scan of the same rows.
  const undated = sql<number>`(count(*) filter (where ${bills.detailVersion} is not null and ${datesNotCurrent}))::int`;
  const [row] = await db
    .select({ ...columns, undated })
    .from(bills)
    .where(eq(bills.congress, congress));
  return row ?? {};
}

interface DayCount {
  event: BillEvent;
  day: string;
  chamber: Chamber;
  count: number;
}

/** The bills with an action on each day. A bill counts once a day, however many it had. */
async function readActionDays(
  db: Db,
  congress: number,
  { from, to }: DayWindow,
): Promise<DayCount[]> {
  const rows = await db
    .select({
      day: billActions.actionDate,
      chamber: bills.originChamber,
      count: countDistinct(billActions.billId),
    })
    .from(billActions)
    .innerJoin(bills, eq(bills.id, billActions.billId))
    .where(
      and(
        eq(bills.congress, congress),
        between(billActions.actionDate, from, to),
      ),
    )
    .groupBy(billActions.actionDate, bills.originChamber);
  return rows.map((row) => ({ event: "moved", ...row }));
}

/** The bills to which each of the other events happened on each day. */
async function readEventDays(
  db: Db,
  congress: number,
  { from, to }: DayWindow,
): Promise<DayCount[]> {
  const eventKeys = billEvents.filter((event) => event !== "moved");
  // One row for each date a bill has, so that one query can group all of them by day.
  const dates = eventKeys.flatMap((event) =>
    eventDays[event].map(
      ({ day, chamber = bills.originChamber }) =>
        // A chamber given as text needs the type that the column has.
        sql`(${event}::text, ${day}, ${chamber}::text)`,
    ),
  );
  const event = sql<BillEvent>`happened.event`;
  const day = sql<string>`happened.day`;
  const chamber = sql<Chamber>`happened.chamber`;
  return db
    .select({ event, day: sql<string>`${day}::text`, chamber, count: count() })
    .from(bills)
    .crossJoinLateral(
      sql`(values ${sql.join(dates, sql`, `)}) as happened(event, day, chamber)`,
    )
    .where(and(eq(bills.congress, congress), between(day, from, to)))
    .groupBy(event, day, chamber);
}

/** What the five cards show, and `undated`. A Congress that no row can have gets zeros. */
async function readCards(
  db: Db,
  congress: number,
  now: Date,
): Promise<{
  cards: HomeCard[];
  undated: number;
}> {
  const { window } = homeWindow(now);
  const [totals, ...days]: [Record<string, number>, ...DayCount[][]] =
    isStorable(congress)
      ? await Promise.all([
          readTotals(db, congress, now),
          readActionDays(db, congress, window),
          readEventDays(db, congress, window),
        ])
      : [{}];
  const counts = new Map(
    days
      .flat()
      .map((row) => [`${row.event} ${row.day} ${row.chamber}`, row.count]),
  );
  const dates = Array.from({ length: WINDOW_DAYS }, (_, index) =>
    dayAfter(now, index + 1 - WINDOW_DAYS),
  );
  const cards = billEvents.map((key) => ({
    key,
    total: totals[`${key} total`] ?? 0,
    previous: totals[`${key} previous`] ?? 0,
    days: dates.map((date) => ({
      date,
      house: counts.get(`${key} ${date} house`) ?? 0,
      senate: counts.get(`${key} ${date} senate`) ?? 0,
    })),
  }));
  return { cards, undated: totals.undated ?? 0 };
}

/** `date` is the day of the event that put the bill at its stage, or null when none is recorded. */
export type HomeBill = BillRow & { date: string | null };

/** The bills at one of the stages, by the day they reached it, newest first. */
async function newestAt(
  db: Db,
  congress: number,
  filter: StageFilter,
  date: SQL<string | null>,
  limit: number,
): Promise<HomeBill[]> {
  if (!isStorable(congress)) return [];
  const rows = await db
    .select({ ...billRowColumns, date })
    .from(bills)
    .where(
      and(
        eq(bills.congress, congress),
        inArray(displayStageSql, stagesOf(filter)),
      ),
    )
    // Without a date the bill goes by its latest action, so that the order still means something.
    .orderBy(
      sql`${date} desc nulls last`,
      sql`${bills.latestActionDate} desc nulls last`,
      asc(bills.type),
      asc(bills.number),
    )
    .limit(limit);
  return rows.map(withDisplayStage);
}

/** What the home page shows, in one snapshot, so that its numbers agree with each other. */
export function homePage(
  db: Db,
  { congress, now }: { congress: number; now: Date },
): Promise<{
  window: DayWindow;
  /** In the order of the page. */
  cards: HomeCard[];
  /** Every bill of the Congress by stage, for the trackers. */
  counts: StageCount[];
  laws: HomeBill[];
  /** Passed by one chamber and waiting on the other. */
  halfway: HomeBill[];
  loading: MilestoneLoading;
  members: Pick<
    Awaited<ReturnType<typeof membersListPage>>,
    "byChamber" | "loading"
  >;
  lastUpdated: Date | null;
}> {
  return inSnapshot(db, async (snapshot) => {
    const [{ cards, undated }, counts, laws, halfway, members, updated] =
      await Promise.all([
        readCards(snapshot, congress, now),
        stageCounts(snapshot, { congress }),
        newestAt(
          snapshot,
          congress,
          "became-law",
          sql`${current(bills.becameLawOn)}`,
          3,
        ),
        newestAt(
          snapshot,
          congress,
          "passed-one-chamber",
          sql`case ${bills.stage} when 'passed-house' then ${current(bills.passedHouseOn)} else ${current(bills.passedSenateOn)} end`,
          2,
        ),
        membersListPage(snapshot, { congress }, now),
        lastUpdated(snapshot, ["bills", "members"]),
      ]);
    return {
      window: homeWindow(now).window,
      cards,
      counts,
      laws,
      halfway,
      loading: {
        notLoaded:
          counts.find(({ stage }) => stage === "not-loaded")?.count ?? 0,
        undated,
        awaitingUpdate: counts.reduce(
          (sum, { awaitingUpdate }) => sum + awaitingUpdate,
          0,
        ),
      },
      members: { byChamber: members.byChamber, loading: members.loading },
      lastUpdated: updated,
    };
  });
}
