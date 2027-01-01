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
import { billActions, bills, type Chamber, chambers } from "../db/schema";
import {
  type DocumentGaps,
  documentsFreshness,
  lastUpdated,
  type VotesFreshness,
  votesFreshness,
  withDocuments,
  withSource,
} from "../ingest/freshness";
import type { Values } from "../lib/chart";
import {
  type CardKey,
  dayAfter,
  homeWindow,
  shareOf,
  WINDOW_DAYS,
  windowCongresses,
} from "../lib/home";
import { currentTerm } from "../supreme-court/terms";
import {
  type BillRow,
  billRowColumns,
  displayStageSql,
  withDisplayStage,
} from "./bill-rows";
import {
  awaitingUpdateSql,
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
import { type CourtsSummary, courtsSummary } from "./courts";
import { membersListPage } from "./members";
import { type MoneySummary, moneySummary } from "./money";
import { signedOrders } from "./president";
import { inSnapshot } from "./snapshot";
import { type VoteDay, voteDays } from "./votes";

export interface HomeDay {
  date: string;
  /** Null on a day without votes, for the share of votes cast. */
  house: number | null;
  senate: number | null;
}

export interface HomeCard {
  key: CardKey;
  /**
   * The bills to which it happened in the window, each once, or the votes held in it. For
   * `voting` the whole percentage of possible votes that were cast, or null without any.
   */
  total: number | null;
  /** How many bills or votes the list of each Congress counted shows, oldest first. */
  byCongress: { congress: number; total: number }[];
  /** The same as the total for the 30 days before. */
  previous: number | null;
  /**
   * Every day of the window, oldest first. A bill is on each day it had an action, and in both
   * chambers if both passed it, so the days can add up to more than the total.
   */
  days: HomeDay[];
  /** Both chambers together on each of those days. */
  trend: Values;
}

/** How far the days that every card but the one for introductions needs can be relied on. */
export interface MilestoneLoading {
  /** Bills whose detail is not loaded, by the stage that the trackers go by. */
  notLoaded: number;
  /**
   * Loaded bills whose dates for passages, laws, and failed votes are not filled in, as before
   * the first fill after a deploy.
   */
  undated: number;
  /** Bills with the days of their last full load and an update waiting. */
  awaitingUpdate: number;
}

/** The totals of each Congress that has a bill, and how far its bills are loaded. */
async function readTotals(
  db: Db,
  counted: number[],
  now: Date,
): Promise<
  (Record<string, number> & MilestoneLoading & { congress: number })[]
> {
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
  const notLoaded = sql<number>`(count(*) filter (where ${displayStageSql} = 'not-loaded'))::int`;
  const undated = sql<number>`(count(*) filter (where ${bills.detailVersion} is not null and ${datesNotCurrent}))::int`;
  return db
    .select({
      ...columns,
      congress: bills.congress,
      notLoaded,
      undated,
      awaitingUpdate: awaitingUpdateSql,
    })
    .from(bills)
    .where(inArray(bills.congress, counted))
    .groupBy(bills.congress);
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
  counted: number[],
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
        inArray(bills.congress, counted),
        between(billActions.actionDate, from, to),
      ),
    )
    .groupBy(billActions.actionDate, bills.originChamber);
  return rows.map((row) => ({ event: "moved", ...row }));
}

/** The bills to which each of the other events happened on each day. */
async function readEventDays(
  db: Db,
  counted: number[],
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
    .where(and(inArray(bills.congress, counted), between(day, from, to)))
    .groupBy(event, day, chamber);
}

const datesOf = (now: Date) =>
  Array.from({ length: WINDOW_DAYS }, (_, index) =>
    dayAfter(now, index + 1 - WINDOW_DAYS),
  );

/** The two cards on votes. Both come from the same rows, which cover the 30 days before too. */
async function readVoteCards(
  db: Db,
  counted: number[],
  now: Date,
): Promise<HomeCard[]> {
  const { window, before } = homeWindow(now);
  const rows = counted.every(isStorable)
    ? await voteDays(db, counted, { from: before.from, to: window.to })
    : [];
  const sum = (some: VoteDay[]) => ({
    votes: some.reduce((total, { votes }) => total + votes, 0),
    cast: some.reduce((total, { cast }) => total + cast, 0),
    possible: some.reduce((total, { possible }) => total + possible, 0),
  });
  const inWindow = rows.filter(({ day }) => day >= window.from);
  const previous = sum(rows.filter(({ day }) => day < window.from));
  const byCongress = counted.map((congress) => ({
    congress,
    total: sum(inWindow.filter((row) => row.congress === congress)).votes,
  }));
  const byDate = Map.groupBy(inWindow, ({ day }) => day);
  const days = datesOf(now).map((date) => {
    const all = byDate.get(date) ?? [];
    const of = (chamber: Chamber) =>
      sum(all.filter((row) => row.chamber === chamber));
    return { date, house: of("house"), senate: of("senate"), both: sum(all) };
  });
  const card = (
    key: CardKey,
    figureOf: (
      counts: Omit<VoteDay, "congress" | "day" | "chamber">,
    ) => number | null,
  ) => ({
    key,
    total: figureOf(sum(inWindow)),
    byCongress,
    previous: figureOf(previous),
    days: days.map(({ date, house, senate }) => ({
      date,
      house: figureOf(house),
      senate: figureOf(senate),
    })),
    trend: days.map(({ both }) => figureOf(both)),
  });
  return [card("votes", ({ votes }) => votes), card("voting", shareOf)];
}

/** What the five cards on bills show, and what they leave out. A Congress that no row can have gets zeros. */
async function readBillCards(
  db: Db,
  counted: number[],
  now: Date,
): Promise<{
  cards: HomeCard[];
  loading: MilestoneLoading;
  hasBills: boolean;
}> {
  const { window } = homeWindow(now);
  const [totals, ...days]: [
    Awaited<ReturnType<typeof readTotals>>,
    ...DayCount[][],
  ] = counted.every(isStorable)
    ? await Promise.all([
        readTotals(db, counted, now),
        readActionDays(db, counted, window),
        readEventDays(db, counted, window),
      ])
    : [[]];
  const sumOf = (column: string) =>
    totals.reduce((sum, row) => sum + (row[column] ?? 0), 0);
  const counts = new Map(
    days
      .flat()
      .map((row) => [`${row.event} ${row.day} ${row.chamber}`, row.count]),
  );
  const countOn = (key: BillEvent, date: string, chamber: Chamber) =>
    counts.get(`${key} ${date} ${chamber}`) ?? 0;
  const dates = datesOf(now);
  const cards = billEvents.map((key) => ({
    key,
    total: sumOf(`${key} total`),
    byCongress: counted.map((congress) => ({
      congress,
      total:
        totals.find((row) => row.congress === congress)?.[`${key} total`] ?? 0,
    })),
    previous: sumOf(`${key} previous`),
    days: dates.map((date) => ({
      date,
      house: countOn(key, date, "house"),
      senate: countOn(key, date, "senate"),
    })),
    trend: dates.map(
      (date) => countOn(key, date, "house") + countOn(key, date, "senate"),
    ),
  }));
  return {
    cards,
    loading: {
      notLoaded: sumOf("notLoaded"),
      undated: sumOf("undated"),
      awaitingUpdate: sumOf("awaitingUpdate"),
    },
    hasBills: totals.length > 0,
  };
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

/**
 * What the home page shows, in one snapshot, so that its numbers agree with each other. `named`
 * says that the reader chose the Congress. The cards then count it alone, and otherwise every
 * Congress that their days touch. Everything else is of `congress`.
 */
export function homePage(
  db: Db,
  { congress, now, named }: { congress: number; now: Date; named: boolean },
): Promise<{
  window: DayWindow;
  /** The Congresses whose bills and votes the cards and `loading` count, oldest first. */
  counted: number[];
  /** Whether the site has any bill of those Congresses, or any vote on the days counted. */
  hasRecords: boolean;
  /** In the order of the page. */
  cards: HomeCard[];
  /** Every bill of the Congress by stage, for the trackers. */
  counts: StageCount[];
  /** The executive orders of the president's term, or null without a document that names a president. */
  orders: number | null;
  /** Without a president, how many documents of the term name none. */
  unnamed: number;
  gaps: DocumentGaps;
  /** The Supreme Court in its current term, whichever Congress is shown. */
  courts: CourtsSummary;
  money: MoneySummary;
  laws: HomeBill[];
  /** Passed by one chamber and waiting on the other. */
  halfway: HomeBill[];
  loading: MilestoneLoading;
  members: Pick<
    Awaited<ReturnType<typeof membersListPage>>,
    "byChamber" | "loading"
  >;
  lastUpdated: Date | null;
  sources: VotesFreshness["sources"];
  behind: VotesFreshness["behind"];
}> {
  const counted = named ? [congress] : windowCongresses(now);
  return inSnapshot(db, async (snapshot) => {
    const [
      { cards, loading, hasBills },
      voteCards,
      counts,
      laws,
      halfway,
      members,
      { updated, sources, behind },
      { orders, unnamed, otherPresident },
      { updated: documentsUpdated, hasOthers, gaps },
      courts,
      { updated: moneyUpdated, ...money },
    ] = await Promise.all([
      readBillCards(snapshot, counted, now),
      readVoteCards(snapshot, counted, now),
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
      votesFreshness(snapshot, { chambers, bills: true, members: true }),
      signedOrders(snapshot),
      documentsFreshness(snapshot, ["bills", "members", "votes"]),
      courtsSummary(snapshot, currentTerm(now)),
      moneySummary(snapshot),
    ]);
    // Until votes are first loaded, the page is as old as the rest of it.
    const withoutVotes =
      updated === null
        ? await lastUpdated(snapshot, ["bills", "members"])
        : null;
    // The same goes for the president's documents, the figures on money, and the Court's lists.
    const withPresident = withDocuments(
      {
        updated: updated ?? withoutVotes,
        sources: withoutVotes ? ["Congress.gov"] : sources,
      },
      { updated: documentsUpdated, hasOthers },
    );
    const withMoney = withSource(withPresident, "US Treasury", {
      updated: moneyUpdated,
      hasOthers: hasOthers || documentsUpdated !== null,
    });
    const freshness = withSource(withMoney, "Supreme Court", {
      updated: courts.updated,
      hasOthers:
        hasOthers || documentsUpdated !== null || moneyUpdated !== null,
    });
    return {
      window: homeWindow(now).window,
      counted,
      cards: [...cards, ...voteCards],
      loading,
      hasRecords:
        hasBills || voteCards.some(({ total, previous }) => total || previous),
      counts,
      orders,
      unnamed,
      gaps: { ...gaps, otherPresident },
      courts,
      money,
      laws,
      halfway,
      members: { byChamber: members.byChamber, loading: members.loading },
      lastUpdated: freshness.updated,
      sources: freshness.sources,
      behind,
    };
  });
}
