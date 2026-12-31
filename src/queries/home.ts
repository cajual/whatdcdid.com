import {
  and,
  asc,
  between,
  count,
  eq,
  inArray,
  type SQL,
  sql,
} from "drizzle-orm";
import type { Db } from "../db/client";
import { bills, type Chamber } from "../db/schema";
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
  type DayWindow,
  eventDays,
  happenedIn,
  type MilestoneLoading,
  milestoneLoading,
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
  /** Every day of the window, oldest first. A bill that both chambers passed is in both. */
  days: HomeDay[];
}

async function readTotals(db: Db, congress: number, now: Date) {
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
  const [row] = await db
    .select(columns)
    .from(bills)
    .where(eq(bills.congress, congress));
  return (event: BillEvent, period: "total" | "previous") =>
    row?.[`${event} ${period}`] ?? 0;
}

async function readDays(db: Db, congress: number, { from, to }: DayWindow) {
  // One row for each date a bill has, so that one query can group all of them by day.
  const dates = billEvents.flatMap((event) =>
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

/** What the five cards show. A Congress that no row can have gets zeros. */
async function readCards(
  db: Db,
  congress: number,
  now: Date,
): Promise<HomeCard[]> {
  const { window } = homeWindow(now);
  const [totalOf, days] = isStorable(congress)
    ? await Promise.all([
        readTotals(db, congress, now),
        readDays(db, congress, window),
      ])
    : [() => 0, []];
  const counts = new Map(
    days.map((row) => [`${row.event} ${row.day} ${row.chamber}`, row.count]),
  );
  const dates = Array.from({ length: WINDOW_DAYS }, (_, index) =>
    dayAfter(now, index + 1 - WINDOW_DAYS),
  );
  return billEvents.map((key) => ({
    key,
    total: totalOf(key, "total"),
    previous: totalOf(key, "previous"),
    days: dates.map((date) => ({
      date,
      house: counts.get(`${key} ${date} house`) ?? 0,
      senate: counts.get(`${key} ${date} senate`) ?? 0,
    })),
  }));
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
    .orderBy(sql`${date} desc nulls last`, asc(bills.type), asc(bills.number))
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
    const [cards, counts, laws, halfway, loading, members, updated] =
      await Promise.all([
        readCards(snapshot, congress, now),
        stageCounts(snapshot, { congress }),
        newestAt(
          snapshot,
          congress,
          "became-law",
          sql`${bills.becameLawOn}`,
          3,
        ),
        newestAt(
          snapshot,
          congress,
          "passed-one-chamber",
          sql`case ${bills.stage} when 'passed-house' then ${bills.passedHouseOn} else ${bills.passedSenateOn} end`,
          2,
        ),
        milestoneLoading(snapshot, congress),
        membersListPage(snapshot, { congress }, now),
        lastUpdated(snapshot, ["bills", "members"]),
      ]);
    return {
      window: homeWindow(now).window,
      cards,
      counts,
      laws,
      halfway,
      loading,
      members: { byChamber: members.byChamber, loading: members.loading },
      lastUpdated: updated,
    };
  });
}
