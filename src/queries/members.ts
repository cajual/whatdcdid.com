import {
  and,
  asc,
  count,
  countDistinct,
  desc,
  eq,
  inArray,
  isNull,
} from "drizzle-orm";
import {
  congressEnded,
  congressStarted,
  currentCongress,
} from "../congress/congresses";
import {
  type MemberDetailState,
  memberDetailState,
} from "../congress/member-detail";
import type { Db } from "../db/client";
import {
  billCosponsors,
  bills,
  type Chamber,
  chambers,
  memberParties,
  members,
  memberTerms,
} from "../db/schema";
import {
  lastUpdated,
  type VotesFreshness,
  votesFreshness,
} from "../ingest/freshness";
import {
  describeMember,
  latestParty,
  latestTerm,
  type MemberAsOf,
  type Office,
  type Party,
  type PartyRecord,
  partiesInOrder,
  partyDuring,
  type Term,
  termsInOrder,
  toOffice,
  toParty,
} from "./as-of";
import {
  type BillRow,
  emptyPage,
  newestAction,
  type Page,
  pageOfBills,
} from "./bill-rows";
import { type LoadCounts, loadCounts } from "./bills";
import { isFilter, isMemberId, isStorable } from "./bounds";
import { inSnapshot } from "./snapshot";
import { type MemberVotes, memberVotes } from "./votes";

export type MemberRow = MemberAsOf & {
  /** What the list is in order of. Null until the detail is fetched. */
  lastName: string | null;
  /** Whether Congress.gov lists them as a member now, whichever Congress is asked for. */
  currentMember: boolean | null;
  /**
   * Whether they still hold the seat shown: they are a member now, and it is from their
   * last term in the Congress. It says nothing about a Congress that has ended. Null when
   * the record does not say whether they are a member now, or which term is the last.
   */
  serving: boolean | null;
  /** The list has shown a change since the detail was loaded. */
  updateWaiting: boolean;
};

type ListFilter = {
  chamber?: Chamber | undefined;
  state?: string | undefined;
};

/** The members with a term in a Congress, with all their terms in it. */
async function readCongress(db: Db, congress: number) {
  if (!isStorable(congress)) return [];
  const inCongress = eq(memberTerms.congress, congress);
  const [rows, parties] = await inSnapshot(db, (snapshot) =>
    Promise.all([
      snapshot
        .select({ member: members, term: memberTerms })
        .from(memberTerms)
        .innerJoin(members, eq(members.bioguideId, memberTerms.bioguideId))
        .where(inCongress)
        .orderBy(
          asc(members.lastName),
          asc(members.firstName),
          asc(members.bioguideId),
          ...termsInOrder,
        ),
      snapshot
        .select()
        .from(memberParties)
        .where(
          inArray(
            memberParties.bioguideId,
            snapshot
              .select({ bioguideId: memberTerms.bioguideId })
              .from(memberTerms)
              .where(inCongress),
          ),
        )
        .orderBy(...partiesInOrder),
    ]),
  );
  const partiesById = Map.groupBy(parties, ({ bioguideId }) => bioguideId);
  // A Map keeps the order in which its keys were added.
  const rowsById = Map.groupBy(rows, ({ member }) => member.bioguideId);
  return [...rowsById].flatMap(([bioguideId, own]) => {
    const member = own[0]?.member;
    if (!member) return [];
    return {
      member,
      terms: own.map(({ term }) => term),
      party: partyDuring(partiesById.get(bioguideId) ?? [], congress),
    };
  });
}

/** A member with the term `shown`. `last` is their last one in the same Congress. */
export function memberRow(
  member: typeof members.$inferSelect,
  shown: Term | undefined,
  last: Term | undefined,
  party: PartyRecord | undefined,
): MemberRow {
  const { currentMember } = member;
  return {
    ...describeMember(member, shown, party),
    lastName: member.lastName,
    currentMember,
    serving: currentMember && (last ? shown === last : null),
    updateWaiting: memberDetailState(member) === "update-waiting",
  };
}

/** Filters in memory and not in the query, because `serving` needs the last term of all. */
function selectMembers(
  everyone: Awaited<ReturnType<typeof readCongress>>,
  { chamber, state }: ListFilter,
): MemberRow[] {
  if (
    !isFilter(chamber, chambers) ||
    (state !== undefined && !/^[A-Z]{2}$/.test(state))
  ) {
    return [];
  }
  return everyone.flatMap(({ member, terms, party }) => {
    const candidates = chamber
      ? terms.filter((term) => term.chamber === chamber)
      : terms;
    if (candidates.length === 0) return [];
    const shown = latestTerm(candidates);
    const places = shown ? [shown] : candidates;
    if (state && !places.some(({ stateCode }) => stateCode === state)) {
      return [];
    }
    const last = latestTerm(terms);
    return memberRow(member, shown, last, party);
  });
}

/** A chamber or a state that does not exist matches nobody. The page drops such a filter. */
export async function listMembers(
  db: Db,
  { congress, ...filter }: { congress: number } & ListFilter,
): Promise<MemberRow[]> {
  return selectMembers(await readCongress(db, congress), filter);
}

/**
 * The members a list of one Congress may lack, because they have no stored term in it. Both
 * numbers are 0 unless the Congress is in session, because no other one gains members.
 */
export interface MembersLeftOut {
  /** Their detail was never loaded, so nothing says which Congress or chamber they are in. */
  notLoaded: number;
  /** Their detail was loaded without such a term, and an update that may add one is waiting. */
  updatesWithoutTerm: number;
}

/** What the members list shows, in one snapshot, so that its numbers agree with each other. */
export function membersListPage(
  db: Db,
  { congress, ...filter }: { congress: number } & ListFilter,
  now: Date,
): Promise<{
  members: MemberRow[];
  /** Everyone with a term in each chamber, whatever the filters. */
  byChamber: Record<Chamber, MemberRow[]>;
  loading: MembersLeftOut;
  updated: Date | null;
}> {
  const inSession =
    congressStarted(congress, now) && !congressEnded(congress, now);
  return inSnapshot(db, async (snapshot) => {
    const [everyone, dates, updated] = await Promise.all([
      readCongress(snapshot, congress),
      snapshot
        .select({
          bioguideId: members.bioguideId,
          listUpdateDate: members.listUpdateDate,
          detailSyncedUpdateDate: members.detailSyncedUpdateDate,
        })
        .from(members),
      lastUpdated(snapshot, ["members"]),
    ]);
    const listed = new Set(everyone.map(({ member }) => member.bioguideId));
    const leftOut = dates
      .filter(({ bioguideId }) => !listed.has(bioguideId))
      .map(memberDetailState);
    const count = (state: MemberDetailState) =>
      inSession ? leftOut.filter((each) => each === state).length : 0;
    return {
      members: selectMembers(everyone, filter),
      // A member who served in both chambers is in both of these, and once in a list
      // without a chamber, so neither can be worked out from the other.
      byChamber: {
        house: selectMembers(everyone, { chamber: "house" }),
        senate: selectMembers(everyone, { chamber: "senate" }),
      },
      loading: {
        notLoaded: count("not-loaded"),
        updatesWithoutTerm: count("update-waiting"),
      },
      updated,
    };
  });
}

export type MemberPage = MemberAsOf & {
  sourceUrl: string;
  /** Null until the detail is fetched. */
  currentMember: boolean | null;
  detailState: MemberDetailState;
  /** In the Congresses the site covers, oldest first. */
  terms: (Office & {
    congress: number;
    startYear: number;
    endYear: number | null;
  })[];
  /** Oldest first. Within a year, the order says nothing about which came first. */
  partyHistory: (Party & { startYear: number })[];
  /** The total of `listSponsored`. Only a bill whose detail is stored has a sponsor. */
  sponsoredCount: number;
  /** Leaves out the bills they withdrew from. */
  cosponsoredCount: number;
};

export async function getMember(
  db: Db,
  bioguideId: string,
): Promise<MemberPage | null> {
  if (!isMemberId(bioguideId)) return null;
  const [[member], terms, parties, [sponsored], [cosponsored]] =
    await inSnapshot(db, (snapshot) =>
      Promise.all([
        snapshot
          .select()
          .from(members)
          .where(eq(members.bioguideId, bioguideId)),
        snapshot
          .select()
          .from(memberTerms)
          .where(eq(memberTerms.bioguideId, bioguideId))
          .orderBy(asc(memberTerms.congress), ...termsInOrder),
        snapshot
          .select()
          .from(memberParties)
          .where(eq(memberParties.bioguideId, bioguideId))
          .orderBy(...partiesInOrder),
        snapshot
          .select({ total: count() })
          .from(bills)
          .where(eq(bills.sponsorBioguideId, bioguideId)),
        snapshot
          .select({ total: countDistinct(billCosponsors.billId) })
          .from(billCosponsors)
          .where(
            and(
              eq(billCosponsors.bioguideId, bioguideId),
              isNull(billCosponsors.withdrawnDate),
            ),
          ),
      ]),
    );
  if (!member) return null;

  const newestCongress = terms.at(-1)?.congress;
  const term = latestTerm(
    terms.filter(({ congress }) => congress === newestCongress),
  );
  // Without a term there is no Congress to place them in, so the party is the last one.
  const party = newestCongress
    ? partyDuring(parties, newestCongress)
    : latestParty(parties);
  return {
    ...describeMember(member, term, party),
    sourceUrl: member.sourceUrl,
    currentMember: member.currentMember,
    detailState: memberDetailState(member),
    terms: terms.map((term) => ({
      congress: term.congress,
      ...toOffice(term),
      startYear: term.startYear,
      endYear: term.endYear,
    })),
    partyHistory: parties.map((record) => ({
      ...toParty(record),
      startYear: record.startYear,
    })),
    sponsoredCount: sponsored?.total ?? 0,
    cosponsoredCount: cosponsored?.total ?? 0,
  };
}

/** The bills a member sponsored, in every Congress the site covers. */
export async function listSponsored(
  db: Db,
  bioguideId: string,
  page: number,
): Promise<Page<BillRow>> {
  if (!isMemberId(bioguideId)) return emptyPage(page);
  return pageOfBills(
    db,
    eq(bills.sponsorBioguideId, bioguideId),
    [newestAction, desc(bills.congress), asc(bills.type), asc(bills.number)],
    page,
  );
}

/** What a member's own page shows, in one snapshot, or null without the member. */
export function memberPage(
  db: Db,
  bioguideId: string,
  page: number,
  now: Date,
): Promise<
  | ({
      member: MemberPage;
      sponsored: Page<BillRow>;
      /** Of every bill, not only this member's. */
      loading: LoadCounts;
      /** In the newest Congress they have a term in, or the current one without a term. */
      votes: MemberVotes;
    } & VotesFreshness)
  | null
> {
  return inSnapshot(db, async (snapshot) => {
    const member = await getMember(snapshot, bioguideId);
    if (!member) return null;
    const congress = member.terms.at(-1)?.congress ?? currentCongress(now);
    const [sponsored, loading, votes] = await Promise.all([
      listSponsored(snapshot, bioguideId, page),
      loadCounts(snapshot),
      memberVotes(snapshot, bioguideId, congress),
    ]);
    // Without a term, nothing says which chamber's votes would list them.
    const served = member.terms
      .filter((term) => term.congress === congress)
      .map(({ chamber }) => chamber);
    const freshness = await votesFreshness(snapshot, {
      chambers: chambers.filter(
        (chamber) =>
          served.length === 0 ||
          served.includes(chamber) ||
          votes.chambers.includes(chamber),
      ),
      found: votes.chambers,
      bills: true,
      members: true,
    });
    return { member, sponsored, loading, votes, ...freshness };
  });
}
