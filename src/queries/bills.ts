import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  notInArray,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { MILESTONES_VERSION, presidentDates } from "../congress/bill-stage";
import { coveredCongresses } from "../congress/congresses";
import type { Db } from "../db/client";
import {
  type BillType,
  billActions,
  billCosponsors,
  billCostEstimates,
  billStages,
  billSummaries,
  bills,
  billTypes,
  type Chamber,
  chambers,
  votePartyTotals,
  votes as votesTable,
} from "../db/schema";
import {
  lastUpdated,
  type VotesFreshness,
  votesFreshness,
} from "../ingest/freshness";
import { isFarFrom } from "../lib/norms";
import { type SponsorParty, sponsorPartyOf } from "../lib/parties";
import type { DisplayStage } from "../lib/stages";
import { policyAreas } from "../lib/topics";
import { type BillMember, membersAsOf, partiesDuring } from "./as-of";
import {
  type BillRow,
  displayStageSql,
  emptyPage,
  newestAction,
  type Page,
  pageOfBills,
  withDisplayStage,
} from "./bill-rows";
import { isDate, isFilter, isStorable } from "./bounds";
import { inSnapshot } from "./snapshot";
import { billVotes, type VoteRow } from "./votes";

export interface BillPage extends BillRow {
  originChamber: Chamber;
  introducedDate: string;
  /** Null for a reserved number, and when Congress.gov gives the action no text. */
  latestActionText: string | null;
  policyArea: string | null;
  laws: { type: string; number: string }[];
  /** Null until the detail is fetched. */
  sourceUrl: string | null;
  sponsor: BillMember | null;
  /** Newest first. */
  actions: {
    actionDate: string;
    actionTime: string | null;
    text: string | null;
    sourceSystemName: string | null;
  }[];
  /** Includes those who withdrew, who are not cosponsors now. */
  cosponsors: (BillMember & {
    sponsorshipDate: string;
    withdrawnDate: string | null;
  })[];
  /** `textHtml` is as received, so it has to be sanitized before it is shown. */
  summary: { actionDate: string; actionDesc: string; textHtml: string } | null;
  dates: StepDates;
  /**
   * The Congressional Budget Office's, newest first. `title` can hold HTML entities.
   */
  costEstimates: {
    title: string;
    description: string | null;
    publishedAt: Date;
    url: string;
  }[];
  /** Whether those are all that Congress.gov listed. False too when this site has not looked yet. */
  hasAllCostEstimates: boolean;
}

/** When a bill took each step on its way, as YYYY-MM-DD. Null where the record does not say. */
export interface StepDates {
  passedHouseOn: string | null;
  passedSenateOn: string | null;
  failedHouseOn: string | null;
  failedSenateOn: string | null;
  becameLawOn: string | null;
  sentToPresidentOn: string | null;
  vetoedOn: string | null;
}

/** How the members of each party voted, by the letter in the vote's record. */
export interface VoteParty {
  party: string;
  yeas: number;
  nays: number;
}

export type BillVote = VoteRow & { parties: VoteParty[] };

/** The bills of a Congress at one stage, and how many of them have the topic of a bill. */
export interface ScaleCount {
  stage: DisplayStage;
  count: number;
  /** With any topic of this site. */
  labeled: number;
  sameTopic: number;
}

type BillKey = { congress: number; type: BillType; number: number };

export async function getBill(db: Db, key: BillKey): Promise<BillPage | null> {
  if (
    !isStorable(key.congress) ||
    !isStorable(key.number) ||
    !billTypes.includes(key.type)
  ) {
    return null;
  }
  return inSnapshot(db, (snapshot) => readBill(snapshot, key));
}

/** What a bill's own page shows, in one snapshot, or null without the bill. */
export function billPage(
  db: Db,
  key: BillKey,
): Promise<
  | ({
      bill: BillPage;
      /** The roll-call votes that name the bill, oldest first. */
      votes: BillVote[];
      /** Every bill of the same Congress, this one included. */
      scale: ScaleCount[];
    } & VotesFreshness)
  | null
> {
  return inSnapshot(db, async (snapshot) => {
    const bill = await getBill(snapshot, key);
    if (!bill) return null;
    const rows = await billVotes(snapshot, key);
    const parties = rows.length > 0 ? await partiesInVotes(snapshot, key) : [];
    const votes = rows.map((vote) => ({
      ...vote,
      parties: parties
        .filter(
          ({ chamber, session, number }) =>
            chamber === vote.chamber &&
            session === vote.session &&
            number === vote.number,
        )
        .map(({ party, yeas, nays }) => ({ party, yeas, nays })),
    }));
    const scale = await scaleCounts(snapshot, bill);
    const freshness = await votesFreshness(snapshot, {
      chambers,
      found: votes.map(({ chamber }) => chamber),
      bills: true,
      members: true,
    });
    return { bill, votes, scale, ...freshness };
  });
}

/** The party totals of every vote that names the bill. */
function partiesInVotes(db: Db, { congress, type, number }: BillKey) {
  return db
    .select({
      chamber: votesTable.chamber,
      session: votesTable.session,
      number: votesTable.number,
      party: votePartyTotals.party,
      yeas: votePartyTotals.yeas,
      nays: votePartyTotals.nays,
    })
    .from(votePartyTotals)
    .innerJoin(votesTable, eq(votePartyTotals.voteId, votesTable.id))
    .where(
      and(
        eq(votesTable.billCongress, congress),
        eq(votesTable.billType, type),
        eq(votesTable.billNumber, number),
      ),
    )
    .orderBy(asc(votePartyTotals.party));
}

/** What the page sets a bill against, in one read. */
function scaleCounts(
  db: Db,
  { congress, policyArea }: Pick<BillPage, "congress" | "policyArea">,
): Promise<ScaleCount[]> {
  const countIf = (condition: SQL) =>
    sql<number>`(count(*) filter (where ${condition}))::int`;
  return db
    .select({
      stage: displayStageSql,
      count: count(),
      labeled: countIf(inArray(bills.policyArea, policyAreas)),
      sameTopic: policyArea
        ? countIf(eq(bills.policyArea, policyArea))
        : sql<number>`0`,
    })
    .from(bills)
    .where(eq(bills.congress, congress))
    .groupBy(displayStageSql)
    .orderBy(displayStageSql);
}

async function readBill(db: Db, key: BillKey): Promise<BillPage | null> {
  const [bill] = await db
    .select()
    .from(bills)
    .where(
      and(
        eq(bills.congress, key.congress),
        eq(bills.type, key.type),
        eq(bills.number, key.number),
      ),
    );
  if (!bill) return null;

  const [actions, cosponsors, [summary], costEstimates] = await Promise.all([
    db
      .select({
        actionDate: billActions.actionDate,
        actionTime: billActions.actionTime,
        text: billActions.text,
        type: billActions.type,
        actionCode: billActions.actionCode,
        sourceSystemCode: billActions.sourceSystemCode,
        sourceSystemName: billActions.sourceSystemName,
      })
      .from(billActions)
      .where(eq(billActions.billId, bill.id))
      // Within a day the API's own order is newest first, and not every action has a time.
      .orderBy(desc(billActions.actionDate), asc(billActions.position)),
    db
      .select({
        bioguideId: billCosponsors.bioguideId,
        sponsorshipDate: billCosponsors.sponsorshipDate,
        withdrawnDate: billCosponsors.withdrawnDate,
      })
      .from(billCosponsors)
      .where(eq(billCosponsors.billId, bill.id))
      .orderBy(asc(billCosponsors.position)),
    db
      .select({
        actionDate: billSummaries.actionDate,
        actionDesc: billSummaries.actionDesc,
        textHtml: billSummaries.textHtml,
      })
      .from(billSummaries)
      .where(eq(billSummaries.billId, bill.id))
      // Not by `updateDate`: CRS revises the summaries of earlier versions.
      .orderBy(desc(billSummaries.actionDate), desc(billSummaries.position))
      .limit(1),
    db
      .select({
        title: billCostEstimates.title,
        description: billCostEstimates.description,
        publishedAt: billCostEstimates.publishedAt,
        url: billCostEstimates.url,
      })
      .from(billCostEstimates)
      .where(eq(billCostEstimates.billId, bill.id))
      .orderBy(
        desc(billCostEstimates.publishedAt),
        asc(billCostEstimates.position),
      ),
  ]);

  const { sponsorBioguideId } = bill;
  const people = await membersAsOf(
    db,
    [
      ...(sponsorBioguideId ? [sponsorBioguideId] : []),
      ...cosponsors.map(({ bioguideId }) => bioguideId),
    ],
    bill.congress,
    bill.originChamber,
  );
  const person = (bioguideId: string): BillMember => {
    const found = people.get(bioguideId);
    // A foreign key says that the member is stored.
    if (!found) throw new Error(`no member ${bioguideId}`);
    return found;
  };

  const { congress, type, number, title, latestActionDate } = bill;
  const { stage, detailVersion, needsDetail } = bill;
  return {
    ...withDisplayStage({
      congress,
      type,
      number,
      title,
      latestActionDate,
      stage,
      detailVersion,
      needsDetail,
    }),
    originChamber: bill.originChamber,
    introducedDate: bill.introducedDate,
    latestActionText: bill.latestActionText,
    policyArea: bill.policyArea,
    laws: bill.laws,
    sourceUrl: bill.sourceUrl,
    sponsor: sponsorBioguideId ? person(sponsorBioguideId) : null,
    actions: actions.map(
      ({ actionDate, actionTime, text, sourceSystemName }) => ({
        actionDate,
        actionTime,
        text,
        sourceSystemName,
      }),
    ),
    cosponsors: cosponsors.map((cosponsor) => ({
      ...person(cosponsor.bioguideId),
      sponsorshipDate: cosponsor.sponsorshipDate,
      withdrawnDate: cosponsor.withdrawnDate,
    })),
    summary: summary ?? null,
    dates: stepDates(bill, actions),
    costEstimates,
    hasAllCostEstimates: bill.costEstimatesLoaded,
  };
}

function stepDates(
  bill: typeof bills.$inferSelect,
  actions: Parameters<typeof presidentDates>[0],
): StepDates {
  // Dates that older rules filled are left out until the ingest fills them again.
  const filled = (day: string | null) =>
    bill.milestonesVersion === MILESTONES_VERSION ? day : null;
  const { sentOn, vetoedOn } = presidentDates(actions);
  return {
    passedHouseOn: filled(bill.passedHouseOn),
    passedSenateOn: filled(bill.passedSenateOn),
    failedHouseOn: filled(bill.failedHouseOn),
    failedSenateOn: filled(bill.failedSenateOn),
    becameLawOn: filled(bill.becameLawOn),
    sentToPresidentOn: sentOn,
    vetoedOn,
  };
}

/**
 * `became-law` is every bill that became law, whether signed or passed over a veto, and
 * `passed-one-chamber` is every bill that one chamber passed and that waits on the other.
 */
export const stageFilters = [
  ...billStages,
  "none",
  "not-loaded",
  "no-actions",
  "became-law",
  "passed-one-chamber",
] as const satisfies (DisplayStage | "became-law" | "passed-one-chamber")[];

export type StageFilter = (typeof stageFilters)[number];

/** The stages that a filter covers. */
export function stagesOf(filter: StageFilter): DisplayStage[] {
  if (filter === "became-law") return ["law", "veto-overridden"];
  if (filter === "passed-one-chamber") return ["passed-house", "passed-senate"];
  return [filter];
}

/** What can happen to a bill on a day. The home page counts each over a window of days. */
export const billEvents = [
  "moved",
  "introduced",
  "passed",
  "law",
  "failed",
] as const;

export type BillEvent = (typeof billEvents)[number];

/** Days as YYYY-MM-DD, both included. */
export interface DayWindow {
  from: string;
  to: string;
}

export type EventWindow = DayWindow & { event: BillEvent };

/**
 * The bills whose dates for passages, laws, and failed votes the current rules have not filled:
 * never filled, or filled by an older version and waiting for the ingest to fill them again.
 */
export const datesNotCurrent = sql`${bills.milestonesVersion} is distinct from ${MILESTONES_VERSION}`;

/** A date the current rules filled. One from older rules is not counted until it is filled again. */
export const current = (day: PgColumn) =>
  sql`case when ${bills.milestonesVersion} = ${MILESTONES_VERSION} then ${day} end`;

/** The bills whose days for an event are not stored yet. Every bill has the day of an introduction. */
const undatedFor: Partial<Record<BillEvent, SQL>> = {
  moved: isNull(bills.detailVersion),
  passed: datesNotCurrent,
  law: datesNotCurrent,
  failed: datesNotCurrent,
};

/**
 * The columns that hold the day of each event but `moved`, which can happen on many days and
 * goes by the stored actions. `chamber` is the one that voted. Without it, the
 * event belongs to the chamber where the bill started.
 */
export const eventDays: Record<
  Exclude<BillEvent, "moved">,
  { day: PgColumn | SQL; chamber?: Chamber }[]
> = {
  // A reserved number has a date here too, although nothing was introduced, but no action.
  introduced: [
    {
      day: sql`case when ${bills.latestActionDate} is not null then ${bills.introducedDate} end`,
    },
  ],
  passed: [
    { day: current(bills.passedHouseOn), chamber: "house" },
    { day: current(bills.passedSenateOn), chamber: "senate" },
  ],
  law: [{ day: current(bills.becameLawOn) }],
  failed: [
    { day: current(bills.failedHouseOn), chamber: "house" },
    { day: current(bills.failedSenateOn), chamber: "senate" },
  ],
};

/** The bills to which the event happened in the window, each once. */
export function happenedIn({ event, from, to }: EventWindow): SQL | undefined {
  if (event === "moved") {
    // Not a correlated `exists`, so that Postgres reads the window's actions once, by their index.
    return sql`${bills.id} in (select ${billActions.billId} from ${billActions} where ${billActions.actionDate} between ${from} and ${to})`;
  }
  return or(
    ...eventDays[event].map(({ day }) => sql`${day} between ${from} and ${to}`),
  );
}

const isWindow = (window: EventWindow | undefined) =>
  window === undefined ||
  (billEvents.includes(window.event) &&
    isDate(window.from) &&
    isDate(window.to));

export interface StageCount {
  stage: DisplayStage;
  count: number;
  /**
   * How many of them were loaded and have an update waiting, so that their stage is as of
   * their last full load.
   */
  awaitingUpdate: number;
}

export const awaitingUpdateSql = sql<number>`(count(*) filter (where ${bills.needsDetail} and ${bills.detailVersion} is not null))::int`;

interface BillFilters {
  congress: number;
  stage?: StageFilter | undefined;
  type?: BillType | undefined;
  /** One that has a topic. */
  policyArea?: string | undefined;
  window?: EventWindow | undefined;
  /** The bills that one of these members sponsored. */
  sponsors?: string[] | undefined;
}

const areFilters = ({
  congress,
  stage,
  type,
  policyArea,
  window,
}: BillFilters) =>
  isStorable(congress) &&
  isFilter(type, billTypes) &&
  isFilter(stage, stageFilters) &&
  isFilter(policyArea, policyAreas) &&
  isWindow(window);

const matches = ({
  congress,
  stage,
  type,
  policyArea,
  window,
  sponsors,
}: BillFilters) =>
  and(
    eq(bills.congress, congress),
    type && eq(bills.type, type),
    policyArea ? eq(bills.policyArea, policyArea) : undefined,
    stage && inArray(displayStageSql, stagesOf(stage)),
    window && happenedIn(window),
    sponsors && inArray(bills.sponsorBioguideId, sponsors),
  );

/** A type, stage, policy area, or window that does not exist matches nothing. The page drops such a filter. */
export async function listBills(
  db: Db,
  { page, ...filters }: BillFilters & { page: number },
): Promise<Page<BillRow>> {
  if (!areFilters(filters)) return emptyPage(page);
  return pageOfBills(
    db,
    matches(filters),
    [newestAction, asc(bills.type), asc(bills.number)],
    page,
  );
}

/**
 * How many bills a list by an event leaves out because its days are not stored for them yet. It
 * counts only those that the other filters allow, since the list would not hold the rest.
 */
async function undatedBills(
  db: Db,
  { window, sponsors, ...others }: BillFilters,
): Promise<number> {
  const undated = window && undatedFor[window.event];
  if (!undated || !areFilters(others)) return 0;
  // A bill that waits to be loaded could turn out to have one of these sponsors.
  const possible =
    sponsors &&
    or(isNull(bills.detailVersion), inArray(bills.sponsorBioguideId, sponsors));
  return db.$count(bills, and(matches(others), possible, undated));
}

/** The members of a party during the Congress, those of a party without a filter, and all of a known party. */
async function membersOf(
  db: Db,
  party: SponsorParty,
  congress: number,
): Promise<{ sponsors: string[]; others: string[]; known: string[] }> {
  const parties = [...(await partiesDuring(db, congress))].map(
    ([bioguideId, { name }]) => ({ bioguideId, filter: sponsorPartyOf(name) }),
  );
  const ids = (of: typeof parties) => of.map(({ bioguideId }) => bioguideId);
  return {
    sponsors: ids(parties.filter(({ filter }) => filter === party)),
    others: ids(parties.filter(({ filter }) => filter === null)),
    known: ids(parties),
  };
}

/**
 * How many loaded bills are in no party's list, because no sponsor or party is known or the
 * filter has no such party. With a window they include those without current dates: loading the
 * dates would not put them in a party's list, so the sentence on dates would be false of them.
 */
async function billsOfNoFilter(
  db: Db,
  { window, ...filters }: BillFilters,
  { others, known }: { others: string[]; known: string[] },
): Promise<{ unrecorded: number; otherParty: number }> {
  const none = { unrecorded: 0, otherParty: 0 };
  if (!areFilters({ window, ...filters })) return none;
  const sponsor = bills.sponsorBioguideId;
  const countIf = (condition: SQL | undefined) =>
    sql<number>`(count(*) filter (where ${condition}))::int`;
  const [row] = await db
    .select({
      unrecorded: countIf(or(isNull(sponsor), notInArray(sponsor, known))),
      otherParty: countIf(inArray(sponsor, others)),
    })
    .from(bills)
    .where(
      and(
        matches(filters),
        window && or(happenedIn(window), undatedFor[window.event]),
        isNotNull(bills.detailVersion),
      ),
    );
  return row ?? none;
}

/** How many bills are at each stage, by the stage's name. A stage with none is left out. */
export async function stageCounts(
  db: Db,
  filters: Omit<BillFilters, "stage">,
): Promise<StageCount[]> {
  if (!areFilters(filters)) return [];
  return db
    .select({
      stage: displayStageSql,
      count: count(),
      awaitingUpdate: awaitingUpdateSql,
    })
    .from(bills)
    .where(matches(filters))
    .groupBy(displayStageSql)
    .orderBy(displayStageSql);
}

/** The fewest loaded bills whose median says something. */
const FEWEST_FOR_MEDIAN = 10;

/** The bill with the most cosponsors, beside the median of every loaded bill of its Congress. */
export interface CosponsorNorm {
  bill: Pick<BillRow, "congress" | "type" | "number" | "title">;
  /** Without those who withdrew. */
  cosponsors: number;
  median: number;
  /** How many bills are loaded, which are all that the two numbers are about. */
  loaded: number;
}

/** Null when two bills have the most, it is not far from the median, or too few are loaded. */
export async function cosponsorNorm(
  db: Db,
  congress: number,
): Promise<CosponsorNorm | null> {
  const counted = db.$with("counted").as(
    db
      .select({
        congress: bills.congress,
        type: bills.type,
        number: bills.number,
        title: bills.title,
        cosponsors: sql<number>`count(${billCosponsors.billId})::int`.as(
          "cosponsors",
        ),
      })
      .from(bills)
      .leftJoin(
        billCosponsors,
        and(
          eq(billCosponsors.billId, bills.id),
          isNull(billCosponsors.withdrawnDate),
        ),
      )
      .where(and(eq(bills.congress, congress), isNotNull(bills.detailVersion)))
      .groupBy(bills.id),
  );
  const [first, second] = await db
    .with(counted)
    .select({
      congress: counted.congress,
      type: counted.type,
      number: counted.number,
      title: counted.title,
      cosponsors: counted.cosponsors,
      loaded: sql<number>`(count(*) over ())::int`,
      median: sql<number>`(select percentile_cont(0.5) within group (order by cosponsors) from counted)`,
    })
    .from(counted)
    .orderBy(desc(counted.cosponsors))
    .limit(2);
  if (!first || first.loaded < FEWEST_FOR_MEDIAN) return null;
  if (first.cosponsors === second?.cosponsors) return null;
  const { cosponsors, median, loaded, ...bill } = first;
  if (!isFarFrom(median, cosponsors)) return null;
  return { bill, cosponsors, median, loaded };
}

/** What the bills list shows, in one snapshot, so that its numbers agree with each other. */
export function billsListPage(
  db: Db,
  {
    page,
    party,
    ...filters
  }: Omit<Parameters<typeof listBills>[1], "sponsors" | "policyArea"> & {
    /** The party of the sponsor during the Congress. */
    party?: SponsorParty | undefined;
  },
): Promise<{
  bills: Page<BillRow>;
  /** For every type. */
  congressCounts: StageCount[];
  /** For the type, the party, and the window asked for. */
  chartCounts: StageCount[];
  /** The same for every party, because a bill that is not loaded has no sponsor yet. */
  loadingCounts: StageCount[];
  /** How many bills the list leaves out for want of the date that the window goes by. */
  undated: number;
  /** How many bills a list by party leaves out because their sponsor or its party is not known. */
  unrecorded: number;
  /** How many it leaves out because their sponsor's party has no filter. */
  otherParty: number;
  /** Only on the first page of the list without a filter, because it is about the whole Congress. */
  norm: CosponsorNorm | null;
  updated: Date | null;
}> {
  const { congress, type, window } = filters;
  const coversCongress =
    page <= 1 && !filters.stage && !type && !party && !window;
  return inSnapshot(db, async (snapshot) => {
    const members =
      party === undefined
        ? undefined
        : await membersOf(snapshot, party, congress);
    const sponsors = members?.sponsors;
    const list = { ...filters, sponsors };
    const [
      bills,
      congressCounts,
      listCounts,
      partyCounts,
      undated,
      ofNoFilter,
      updated,
    ] = await Promise.all([
      listBills(snapshot, { ...list, page }),
      stageCounts(snapshot, { congress }),
      (type || window) && stageCounts(snapshot, { congress, type, window }),
      sponsors && stageCounts(snapshot, { congress, type, window, sponsors }),
      undatedBills(snapshot, list),
      members && billsOfNoFilter(snapshot, filters, members),
      lastUpdated(snapshot, party ? ["members", "bills"] : ["bills"]),
    ]);
    const loadingCounts = listCounts ?? congressCounts;
    const loaded = congressCounts
      .filter(({ stage }) => stage !== "not-loaded")
      .reduce((sum, { count }) => sum + count, 0);
    return {
      bills,
      congressCounts,
      chartCounts: partyCounts ?? loadingCounts,
      loadingCounts,
      undated,
      unrecorded: ofNoFilter?.unrecorded ?? 0,
      otherParty: ofNoFilter?.otherParty ?? 0,
      norm:
        coversCongress && loaded >= FEWEST_FOR_MEDIAN
          ? await cosponsorNorm(snapshot, congress)
          : null,
      updated,
    };
  });
}

export interface LoadCounts {
  /** Every bill stored for the covered Congresses. */
  total: number;
  /** Without their detail, and so without a sponsor or cosponsors. */
  notLoaded: number;
  /** Loaded before, with an update waiting, so that their detail may be out of date. */
  awaitingUpdate: number;
}

/** How far the loading of the covered Congresses' bills has come. */
export async function loadCounts(db: Db): Promise<LoadCounts> {
  const [row] = await db
    .select({
      total: count(),
      notLoaded: sql<number>`(count(*) filter (where ${bills.detailVersion} is null))::int`,
      awaitingUpdate: awaitingUpdateSql,
    })
    .from(bills)
    .where(inArray(bills.congress, [...coveredCongresses]));
  return row ?? { total: 0, notLoaded: 0, awaitingUpdate: 0 };
}
