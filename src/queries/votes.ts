import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  lte,
  notInArray,
  type SQL,
  sql,
} from "drizzle-orm";
import { coveredCongresses, startedCongresses } from "../congress/congresses";
import type { Db } from "../db/client";
import {
  type BillType,
  bills,
  billTypes,
  type Chamber,
  chambers,
  members,
  type VoteKind,
  type VoteOutcome,
  type VotePosition,
  voteKinds,
  voteMemberPositions,
  voteOutcomes,
  votes,
} from "../db/schema";
import { type VotesFreshness, votesFreshness } from "../ingest/freshness";
import {
  type CastGroup,
  castGroups,
  groupKey,
  partiesOfVote,
  voteTitle,
} from "../lib/votes";
import { emptyPage, PAGE_SIZE, type Page } from "./bill-rows";
import type { DayWindow } from "./bills";
import { clampPage, isDate, isFilter, isMemberId, isStorable } from "./bounds";
import { inSnapshot } from "./snapshot";

// The rules are in docs/wiki/votes-pages.md, and the measurements in docs/wiki/queries.md.

type BillKey = { congress: number; type: BillType; number: number };

type VoteKey = {
  congress: number;
  chamber: Chamber;
  session: number;
  number: number;
};

export interface VoteRow extends VoteKey {
  votedOn: string;
  question: string;
  kind: VoteKind;
  /** Null when the result is neither, as for an election. */
  outcome: VoteOutcome | null;
  resultText: string;
  requirement: string | null;
  tieBreakerBy: string | null;
  tieBreakerCast: string | null;
  /** The bill the vote names. Its title is null when the bill is not stored. */
  bill: (BillKey & { title: string | null }) | null;
  amendment: string | null;
  subject: string | null;
  yeas: number;
  nays: number;
  present: number;
  notVoting: number;
}

/** What one member cast in a vote. */
export type MemberCast = { cast: VotePosition; castText: string };

/** A vote in a list that can be limited to a member. The cast is null without that limit. */
export type ListedVote = VoteRow & { memberCast: MemberCast | null };

export interface VoteFilters {
  congress: number;
  chamber?: Chamber | undefined;
  kind?: VoteKind | undefined;
  outcome?: VoteOutcome | undefined;
  /** Only the votes that name this bill. */
  bill?: BillKey | undefined;
  /** Only the votes whose record lists this member, whatever they cast. */
  member?: string | undefined;
  /** Only the votes held on these days. */
  window?: DayWindow | undefined;
}

export interface VoteKindCount {
  kind: VoteKind;
  count: number;
}

const voteRowColumns = {
  congress: votes.congress,
  chamber: votes.chamber,
  session: votes.session,
  number: votes.number,
  votedOn: votes.votedOn,
  question: votes.question,
  kind: votes.kind,
  outcome: votes.outcome,
  resultText: votes.resultText,
  requirement: votes.requirement,
  tieBreakerBy: votes.tieBreakerBy,
  tieBreakerCast: votes.tieBreakerCast,
  billCongress: votes.billCongress,
  billType: votes.billType,
  billNumber: votes.billNumber,
  billTitle: bills.title,
  amendment: votes.amendment,
  subject: votes.subject,
  yeas: votes.yeas,
  nays: votes.nays,
  present: votes.present,
  notVoting: votes.notVoting,
};

/** The bill a vote names. There may be none stored, because no foreign key says so. */
const namedBill = and(
  eq(bills.congress, votes.billCongress),
  eq(bills.type, votes.billType),
  eq(bills.number, votes.billNumber),
);

type StoredRow = Omit<VoteRow, "bill"> & {
  billCongress: number | null;
  billType: BillType | null;
  billNumber: number | null;
  billTitle: string | null;
};

function toVoteRow(row: StoredRow): VoteRow {
  const { billCongress, billType, billNumber, billTitle, ...vote } = row;
  const isNamed =
    billCongress !== null && billType !== null && billNumber !== null;
  return {
    ...vote,
    bill: isNamed
      ? {
          congress: billCongress,
          type: billType,
          number: billNumber,
          title: billTitle,
        }
      : null,
  };
}

/** Whether a vote could match, so that Postgres is not given a value it rejects. */
function areFilters(filters: VoteFilters, now: Date): boolean {
  const { congress, chamber, kind, outcome, bill, member, window } = filters;
  return (
    startedCongresses(now).includes(congress) &&
    isFilter(chamber, chambers) &&
    isFilter(kind, voteKinds) &&
    isFilter(outcome, voteOutcomes) &&
    (bill === undefined ||
      (isStorable(bill.congress) &&
        billTypes.includes(bill.type) &&
        isStorable(bill.number))) &&
    (member === undefined || isMemberId(member)) &&
    (window === undefined || (isDate(window.from) && isDate(window.to)))
  );
}

function matches(db: Db, filters: VoteFilters): SQL | undefined {
  const { congress, chamber, kind, outcome, bill, member, window } = filters;
  return and(
    eq(votes.congress, congress),
    chamber && eq(votes.chamber, chamber),
    kind && eq(votes.kind, kind),
    outcome && eq(votes.outcome, outcome),
    bill &&
      and(
        eq(votes.billCongress, bill.congress),
        eq(votes.billType, bill.type),
        eq(votes.billNumber, bill.number),
      ),
    member !== undefined
      ? inArray(
          votes.id,
          db
            .select({ id: voteMemberPositions.voteId })
            .from(voteMemberPositions)
            .where(eq(voteMemberPositions.bioguideId, member)),
        )
      : undefined,
    window && between(window),
  );
}

/** Newest first. */
export const newestVote = [
  desc(votes.votedOn),
  asc(votes.chamber),
  // Numbers start again in each session, and one day can be in both.
  desc(votes.session),
  desc(votes.number),
];

const castColumns = {
  cast: voteMemberPositions.cast,
  castText: voteMemberPositions.castText,
};

const between = ({ from, to }: DayWindow) =>
  and(gte(votes.votedOn, from), lte(votes.votedOn, to));

/** The votes that a chamber of one Congress held on one day. */
export interface VoteDay {
  congress: number;
  day: string;
  chamber: Chamber;
  votes: number;
  /** How often a member voted yes, no, or present, without attendance calls and elections. */
  cast: number;
  /** How often one could have in the same votes: every position in their records. */
  possible: number;
}

/** The votes on each of these days. A day without votes has no row. */
export async function voteDays(
  db: Db,
  congresses: number[],
  window: DayWindow,
): Promise<VoteDay[]> {
  // The totals of a vote are counted from its positions, of which there are hundreds for each.
  const sumOf = (positions: SQL) =>
    sql<number>`coalesce(sum(${positions}) filter (where ${notInArray(votes.kind, ["quorum", "election"])}), 0)::int`;
  const cast = sql`${votes.yeas} + ${votes.nays} + ${votes.present}`;
  return db
    .select({
      congress: votes.congress,
      day: votes.votedOn,
      chamber: votes.chamber,
      votes: count(),
      cast: sumOf(cast),
      possible: sumOf(sql`${cast} + ${votes.notVoting}`),
    })
    .from(votes)
    .where(and(inArray(votes.congress, congresses), between(window)))
    .groupBy(votes.congress, votes.votedOn, votes.chamber);
}

/** One page of the votes that match, newest first. */
async function pageOfVotes(
  db: Db,
  filters: VoteFilters,
  requestedPage: number,
  total: number,
): Promise<Page<ListedVote>> {
  const page = clampPage(requestedPage);
  const { member } = filters;
  const rows = await db
    .select({ vote: voteRowColumns, memberCast: castColumns })
    .from(votes)
    .leftJoin(bills, namedBill)
    .leftJoin(
      voteMemberPositions,
      member === undefined
        ? sql`false`
        : and(
            eq(voteMemberPositions.voteId, votes.id),
            eq(voteMemberPositions.bioguideId, member),
          ),
    )
    .where(matches(db, filters))
    .orderBy(...newestVote)
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE);
  return {
    items: rows.map(({ vote, memberCast }) => ({
      ...toVoteRow(vote),
      memberCast,
    })),
    total,
    page,
    pages: Math.ceil(total / PAGE_SIZE),
  };
}

/** Every vote that names a bill, oldest first. The caller has checked that the bill is stored. */
export async function billVotes(
  db: Db,
  { congress, type, number }: BillKey,
): Promise<VoteRow[]> {
  const rows = await db
    .select(voteRowColumns)
    .from(votes)
    .leftJoin(bills, namedBill)
    .where(
      and(
        eq(votes.billCongress, congress),
        eq(votes.billType, type),
        eq(votes.billNumber, number),
      ),
    )
    .orderBy(
      asc(votes.votedOn),
      asc(votes.chamber),
      asc(votes.session),
      asc(votes.number),
    );
  return rows.map(toVoteRow);
}

/** How many of a member's votes their own page lists. */
export const MEMBER_VOTES = 20;

/** A member's votes in one Congress, in both chambers if they served in both. */
export interface MemberVotes {
  congress: number;
  /** The votes whose record lists the member. */
  total: number;
  /** Those in which the member did not vote. In the rest they cast something. */
  notVoting: number;
  /** The chambers these votes were held in. */
  chambers: Chamber[];
  /** The newest of them. */
  items: ListedVote[];
  /** Without any, the Congress before this one if the site has votes of theirs from it. */
  earlier: number | null;
}

/** Whether the record of any vote in a Congress lists the member, and in which chambers. */
async function chambersOfMember(
  db: Db,
  bioguideId: string,
  congress: number,
): Promise<Chamber[]> {
  const rows = await db
    .selectDistinct({ chamber: votes.chamber })
    .from(voteMemberPositions)
    .innerJoin(votes, eq(votes.id, voteMemberPositions.voteId))
    .where(
      and(
        eq(voteMemberPositions.bioguideId, bioguideId),
        eq(votes.congress, congress),
      ),
    );
  return rows.map(({ chamber }) => chamber);
}

export async function memberVotes(
  db: Db,
  bioguideId: string,
  congress: number,
): Promise<MemberVotes> {
  // A window function counts every row that matches, before the limit.
  const countOf = (condition: SQL) =>
    sql<number>`(count(*) filter (where ${condition}) over ())::int`;
  const rows = await db
    .select({
      vote: voteRowColumns,
      memberCast: castColumns,
      notVoting: countOf(eq(voteMemberPositions.cast, "not-voting")),
      house: countOf(eq(votes.chamber, "house")),
      senate: countOf(eq(votes.chamber, "senate")),
    })
    .from(voteMemberPositions)
    .innerJoin(votes, eq(votes.id, voteMemberPositions.voteId))
    .leftJoin(bills, namedBill)
    .where(
      and(
        eq(voteMemberPositions.bioguideId, bioguideId),
        eq(votes.congress, congress),
      ),
    )
    .orderBy(...newestVote)
    .limit(MEMBER_VOTES);
  const { notVoting, ...held } = rows[0] ?? {
    notVoting: 0,
    house: 0,
    senate: 0,
  };
  const previous = coveredCongresses.find(
    (covered) => covered === congress - 1,
  );
  const hasEarlier =
    rows.length === 0 &&
    previous !== undefined &&
    (await chambersOfMember(db, bioguideId, previous)).length > 0;
  return {
    congress,
    earlier: hasEarlier ? previous : null,
    total: held.house + held.senate,
    notVoting,
    chambers: chambers.filter((chamber) => held[chamber] > 0),
    items: rows.map(({ vote, memberCast }) => ({
      ...toVoteRow(vote),
      memberCast,
    })),
  };
}

/** How the site names a member it has, or the vote's record names one it does not have. */
async function memberNameOf(db: Db, bioguideId: string): Promise<string> {
  const [stored] = await db
    .select({
      name: members.directOrderName,
      listed: members.invertedOrderName,
    })
    .from(members)
    .where(eq(members.bioguideId, bioguideId));
  if (stored) return stored.name ?? stored.listed;
  const [named] = await db
    .select({ name: voteMemberPositions.name })
    .from(voteMemberPositions)
    .where(eq(voteMemberPositions.bioguideId, bioguideId))
    .orderBy(desc(voteMemberPositions.voteId))
    .limit(1);
  return named?.name ?? bioguideId;
}

export interface VotesListPage extends VotesFreshness {
  votes: Page<ListedVote>;
  /** For every filter but the kind, by the kind's name. A kind with none is left out. */
  kindCounts: VoteKindCount[];
  /** Whether the Congress has any votes, whatever the filters. */
  hasVotes: boolean;
  /** Who the list is limited to. Null without that limit. */
  memberName: string | null;
}

/** The kinds of vote that only the Senate holds. */
const senateKinds: VoteKind[] = ["cloture", "nomination"];

/**
 * The chambers whose votes a list is about. They are not those of the votes found, because votes
 * that are missing may be why a list is empty. A member's list goes by the chambers in which the
 * site has any vote of theirs in the Congress.
 */
export async function chambersOfList(
  db: Db,
  { congress, chamber, kind, member }: VoteFilters,
): Promise<readonly Chamber[]> {
  if (chamber) return [chamber];
  const allowed =
    kind && senateKinds.includes(kind) ? ["senate" as const] : chambers;
  const held =
    member === undefined ? [] : await chambersOfMember(db, member, congress);
  const both = allowed.filter((each) => held.includes(each));
  return both.length > 0 ? both : allowed;
}

/**
 * What the list of votes shows, in one snapshot. A filter that no vote can match finds
 * nothing. The page drops such a filter before it calls this.
 */
export function votesListPage(
  db: Db,
  { page, ...filters }: VoteFilters & { page: number },
  now: Date,
): Promise<VotesListPage> {
  return inSnapshot(db, async (snapshot) => {
    const { congress, kind, member } = filters;
    const isPossible = areFilters(filters, now);
    const kindCounts = isPossible
      ? await snapshot
          .select({ kind: votes.kind, count: count() })
          .from(votes)
          .where(matches(snapshot, { ...filters, kind: undefined }))
          .groupBy(votes.kind)
          .orderBy(asc(votes.kind))
      : [];
    const total = kindCounts
      .filter((counted) => !kind || counted.kind === kind)
      .reduce((sum, counted) => sum + counted.count, 0);

    const list = isPossible
      ? await pageOfVotes(snapshot, filters, page, total)
      : emptyPage(page);
    const [any] =
      kindCounts.length > 0 || !startedCongresses(now).includes(congress)
        ? kindCounts
        : await snapshot
            .select({ id: votes.id })
            .from(votes)
            .where(eq(votes.congress, congress))
            .limit(1);
    return {
      votes: list,
      kindCounts,
      hasVotes: any !== undefined,
      memberName:
        member !== undefined && isPossible
          ? await memberNameOf(snapshot, member)
          : null,
      ...(await votesFreshness(snapshot, {
        chambers: isPossible
          ? await chambersOfList(snapshot, filters)
          : chambers,
        bills: list.items.some((vote) => voteTitle(vote)?.from === "bill"),
      })),
    };
  });
}

/** What a reader can narrow the names on a vote's page by. `cast` is a `CastGroup`'s key. */
export interface MemberFilters {
  party?: string | undefined;
  state?: string | undefined;
  cast?: string | undefined;
}

/** A member as the vote's own record gives them. */
export interface VoteMember {
  name: string;
  party: string;
  state: string;
  cast: VotePosition;
  castText: string;
  /** Null when the member is not stored, and so has no page. */
  memberId: string | null;
}

export interface VotePage extends VotesFreshness {
  vote: VoteRow & { sourceUrl: string };
  /** Everyone in the vote, whatever the filters. */
  groups: CastGroup[];
  parties: string[];
  states: string[];
  /** The filters in force. One with a value that nobody in the vote has is left out. */
  filters: MemberFilters;
  /** Those the filters allow, by last name. */
  members: VoteMember[];
}

/** What a vote's own page shows, in one snapshot, or null without the vote. */
export async function votePage(
  db: Db,
  key: VoteKey,
  requested: MemberFilters = {},
): Promise<VotePage | null> {
  const { congress, chamber, session, number } = key;
  if (
    ![congress, session, number].every(isStorable) ||
    !chambers.includes(chamber)
  ) {
    return null;
  }
  return inSnapshot(db, async (snapshot) => {
    const [row] = await snapshot
      .select({ ...voteRowColumns, id: votes.id, sourceUrl: votes.sourceUrl })
      .from(votes)
      .leftJoin(bills, namedBill)
      .where(
        and(
          eq(votes.congress, congress),
          eq(votes.chamber, chamber),
          eq(votes.session, session),
          eq(votes.number, number),
        ),
      );
    if (!row) return null;
    const { id, sourceUrl, ...stored } = row;
    const vote = { ...toVoteRow(stored), sourceUrl };

    const positions = await snapshot
      .select({
        name: voteMemberPositions.name,
        party: voteMemberPositions.party,
        state: voteMemberPositions.state,
        cast: voteMemberPositions.cast,
        castText: voteMemberPositions.castText,
        memberId: members.bioguideId,
        listedAs: members.invertedOrderName,
      })
      .from(voteMemberPositions)
      .leftJoin(members, eq(members.bioguideId, voteMemberPositions.bioguideId))
      .where(eq(voteMemberPositions.voteId, id))
      .orderBy(asc(voteMemberPositions.position));

    const groups = castGroups(vote.kind, positions);
    const parties = partiesOfVote(positions);
    const states = [...new Set(positions.map(({ state }) => state))].toSorted();
    const known = (value: string | undefined, values: string[]) =>
      value !== undefined && values.includes(value) ? value : undefined;
    const filters: MemberFilters = {
      party: known(requested.party, parties),
      state: known(requested.state, states),
      cast: known(
        requested.cast,
        groups.map((group) => group.key),
      ),
    };
    const { party, state, cast } = filters;
    return {
      vote,
      groups,
      parties,
      states,
      filters,
      members: (chamber === "house"
        ? positions.toSorted(byListedName)
        : positions
      )
        .filter(
          (member) =>
            (!party || member.party === party) &&
            (!state || member.state === state) &&
            (!cast || groupKey(member) === cast),
        )
        .map(({ listedAs: _listedAs, ...member }) => member),
      ...(await votesFreshness(snapshot, {
        chambers: [chamber],
        bills: vote.bill?.title != null,
      })),
    };
  });
}

/**
 * By last name, for the House, whose record is in the order of the members' IDs. The Senate's is
 * by last name already. Someone who is not stored comes last, because their name does not say
 * which of its words are the last name.
 */
function byListedName(
  a: { listedAs: string | null },
  b: { listedAs: string | null },
): number {
  if (a.listedAs === null || b.listedAs === null) {
    return Number(a.listedAs === null) - Number(b.listedAs === null);
  }
  return a.listedAs.localeCompare(b.listedAs, "en-US");
}
