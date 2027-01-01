import {
  and,
  asc,
  between,
  countDistinct,
  eq,
  inArray,
  type SQL,
  sql,
} from "drizzle-orm";
import { coveredCongresses } from "../congress/congresses";
import type { Db } from "../db/client";
import { billActions, bills, chambers } from "../db/schema";
import {
  type DocumentGaps,
  documentsFreshness,
  lastUpdated,
  type VotesFreshness,
  votesFreshness,
  withDocuments,
  withSource,
} from "../ingest/freshness";
import { allOf, type Congresses } from "../lib/congress-param";
import {
  dayAfter,
  homeWindow,
  WINDOW_DAYS,
  windowCongresses,
} from "../lib/home";
import { furthestFromNorm, type Norm } from "../lib/norms";
import type { LabelCounts } from "../lib/topic-pages";
import { currentTerm } from "../supreme-court/terms";
import {
  type BillRow,
  billRowColumns,
  displayStageSql,
  withDisplayStage,
} from "./bill-rows";
import {
  awaitingUpdateSql,
  current,
  type DayWindow,
  happenedIn,
  type StageCount,
  type StageFilter,
  stageCounts,
  stagesOf,
} from "./bills";
import { isStorable } from "./bounds";
import { type CourtsSummary, courtsSummary } from "./courts";
import { linkedTallies } from "./member-votes";
import { membersListPage } from "./members";
import { type MoneySummary, moneySummary } from "./money";
import { nominationsSummary } from "./nominations";
import { type MonthCount, signedOrders } from "./president";
import { shownCongresses } from "./shown-congresses";
import { inSnapshot } from "./snapshot";
import { countTopics, type TopicCount } from "./topics";
import { newestVotes, type VoteRow, votesHeld } from "./votes";

// What each part shows is in docs/wiki/home-page.md.

/** The bills with an action on one day, by the chamber where they started. */
export interface HomeDay {
  date: string;
  house: number;
  senate: number;
}

/** The bills with an action in the last 30 days. */
export interface Activity {
  /** Each bill once. */
  total: number;
  /** How many the list of each Congress counted shows, oldest first. */
  byCongress: { congress: number; total: number }[];
  /** Every day, oldest first. A bill is on each day it had an action, so they can add up to more. */
  days: HomeDay[];
  /** Bills whose detail, and with it their actions, is not loaded. */
  notLoaded: number;
  /** Bills with the actions of their last full load and an update waiting. */
  awaitingUpdate: number;
  /** Whether the site has any bill of the Congresses counted. */
  hasBills: boolean;
}

/** A Congress that no row can have gets zeros. */
async function readActivity(
  db: Db,
  counted: number[],
  now: Date,
): Promise<Activity> {
  const { from, to } = homeWindow(now);
  const isPossible = counted.every(isStorable);
  // The condition is the one the bills list filters by, so the two cannot disagree.
  const totals = isPossible
    ? await db
        .select({
          congress: bills.congress,
          total: sql<number>`(count(*) filter (where ${happenedIn({ event: "moved", from, to })}))::int`,
          notLoaded: sql<number>`(count(*) filter (where ${displayStageSql} = 'not-loaded'))::int`,
          awaitingUpdate: awaitingUpdateSql,
        })
        .from(bills)
        .where(inArray(bills.congress, counted))
        .groupBy(bills.congress)
    : [];
  const rows = isPossible
    ? await db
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
        .groupBy(billActions.actionDate, bills.originChamber)
    : [];
  const counts = new Map(
    rows.map(({ day, chamber, count }) => [`${day} ${chamber}`, count]),
  );
  const sumOf = (field: "total" | "notLoaded" | "awaitingUpdate") =>
    totals.reduce((sum, row) => sum + row[field], 0);
  return {
    total: sumOf("total"),
    byCongress: counted.map((congress) => ({
      congress,
      total: totals.find((row) => row.congress === congress)?.total ?? 0,
    })),
    days: Array.from({ length: WINDOW_DAYS }, (_, index) => {
      const date = dayAfter(now, index + 1 - WINDOW_DAYS);
      return {
        date,
        house: counts.get(`${date} house`) ?? 0,
        senate: counts.get(`${date} senate`) ?? 0,
      };
    }),
    notLoaded: sumOf("notLoaded"),
    awaitingUpdate: sumOf("awaitingUpdate"),
    hasBills: totals.length > 0,
  };
}

/**
 * How each chamber's votes went for its members, and who is furthest from the median. The first
 * votes of a Congress can leave nobody far from it, and then the Congress before is asked too,
 * unless the reader chose the Congress.
 */
async function readVotes(
  db: Db,
  congress: number,
  named: boolean,
): Promise<Pick<HomePage, "held" | "norms" | "normsCongress">> {
  const held = await votesHeld(db, congress);
  const norms = await Promise.all(
    chambers.map(async (chamber) => {
      const total = held
        .filter((row) => row.chamber === chamber)
        .reduce((sum, { count }) => sum + count, 0);
      return total === 0
        ? []
        : furthestFromNorm(
            chamber,
            await linkedTallies(db, { congress, chamber }),
            total,
          );
    }),
  );
  const found = { held, norms: norms.flat(), normsCongress: congress };
  const before = coveredCongresses.find((other) => other === congress - 1);
  if (found.norms.length > 0 || named || before === undefined) return found;
  const earlier = await readVotes(db, before, true);
  return earlier.norms.length > 0 ? { ...earlier, held } : found;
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

export interface HomePage {
  /** The Congress that each kind of record is from. */
  congresses: Congresses;
  window: DayWindow;
  /** The Congresses whose bills `activity` counts, oldest first. */
  counted: number[];
  activity: Activity;
  /** Every bill by stage, of the Congress that the laws are from. */
  counts: StageCount[];
  /** The newest two, by the day they became law. */
  laws: HomeBill[];
  votes: VoteRow[];
  /** Every roll-call vote of the Congress, by chamber and kind. */
  held: Awaited<ReturnType<typeof votesHeld>>;
  /** The member furthest from the median of their chamber, on each measure that has one. */
  norms: Norm[];
  /** The Congress whose votes they are from: that of the votes, or the one before. */
  normsCongress: number;
  topics: { counts: TopicCount[]; labels: LabelCounts };
  /** The executive orders of the president's term, or null without a document that names a president. */
  orders: number | null;
  /** Every document of the term, by month and kind. */
  months: MonthCount[];
  /** Without a president, how many documents of the term name none. */
  unnamed: number;
  gaps: DocumentGaps;
  nominations: Awaited<ReturnType<typeof nominationsSummary>>;
  courts: CourtsSummary;
  money: MoneySummary;
  members: Pick<
    Awaited<ReturnType<typeof membersListPage>>,
    "byChamber" | "loading"
  >;
  lastUpdated: Date | null;
  sources: VotesFreshness["sources"];
  behind: VotesFreshness["behind"];
}

/** How many of the newest votes the page shows. */
const NEWEST_VOTES = 6;

/**
 * What the home page shows, in one snapshot, so that its numbers agree with each other. `congress`
 * is the one that the reader chose, if any. The 30 days then count it alone, and otherwise every
 * Congress that they touch. The documents, the Court, and the money are of no Congress, and
 * everything else is of the Congress that `congresses` gives for its kind.
 */
export function homePage(
  db: Db,
  { congress, now }: { congress?: number | undefined; now: Date },
): Promise<HomePage> {
  const counted = congress === undefined ? windowCongresses(now) : [congress];
  return inSnapshot(db, async (snapshot) => {
    const congresses =
      congress === undefined
        ? await shownCongresses(snapshot, null, now)
        : allOf(congress);
    const [
      activity,
      counts,
      laws,
      votes,
      { held, norms, normsCongress },
      topics,
      members,
      { updated, sources, behind },
      { orders, months, unnamed, otherPresident },
      { updated: documentsUpdated, hasOthers, gaps },
      nominations,
      courts,
      { updated: moneyUpdated, ...money },
    ] = await Promise.all([
      readActivity(snapshot, counted, now),
      stageCounts(snapshot, { congress: congresses.laws }),
      newestAt(
        snapshot,
        congresses.laws,
        "became-law",
        sql`${current(bills.becameLawOn)}`,
        2,
      ),
      newestVotes(snapshot, congresses.votes, NEWEST_VOTES),
      readVotes(snapshot, congresses.votes, congresses.named),
      countTopics(snapshot, congresses.topics),
      membersListPage(snapshot, { congress: congresses.members }, now),
      votesFreshness(snapshot, { chambers, bills: true, members: true }),
      signedOrders(snapshot),
      documentsFreshness(snapshot, ["bills", "members", "votes"]),
      nominationsSummary(snapshot, congresses.nominations),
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
    // The nominations are from Congress.gov too, so they add no source and only their age.
    const isOlder =
      nominations.updated !== null &&
      freshness.updated !== null &&
      nominations.updated < freshness.updated;
    return {
      congresses,
      window: homeWindow(now),
      counted,
      activity,
      counts,
      laws,
      votes,
      held,
      norms,
      normsCongress,
      topics,
      orders,
      months,
      unnamed,
      gaps: { ...gaps, otherPresident },
      nominations,
      courts,
      money,
      members: { byChamber: members.byChamber, loading: members.loading },
      lastUpdated: isOlder ? nominations.updated : freshness.updated,
      sources: freshness.sources,
      behind,
    };
  });
}
