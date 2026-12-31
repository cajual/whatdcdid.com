import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  lte,
  type SQL,
} from "drizzle-orm";
import { startedCongresses } from "../congress/congresses";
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

const between = ({ from, to }: DayWindow) =>
  and(gte(votes.votedOn, from), lte(votes.votedOn, to));

/** One page of the votes that match, newest first. */
async function pageOfVotes(
  db: Db,
  filters: VoteFilters,
  requestedPage: number,
  total: number,
): Promise<Page<VoteRow>> {
  const page = clampPage(requestedPage);
  const rows = await db
    .select(voteRowColumns)
    .from(votes)
    .leftJoin(bills, namedBill)
    .where(matches(db, filters))
    .orderBy(
      desc(votes.votedOn),
      asc(votes.chamber),
      desc(votes.number),
      // Numbers start again in each session, and one day can be in both.
      desc(votes.session),
    )
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE);
  return {
    items: rows.map(toVoteRow),
    total,
    page,
    pages: Math.ceil(total / PAGE_SIZE),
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
  votes: Page<VoteRow>;
  /** For every filter but the kind, by the kind's name. A kind with none is left out. */
  kindCounts: VoteKindCount[];
  /** Whether the Congress has any votes, whatever the filters. */
  hasVotes: boolean;
  /** Who the list is limited to. Null without that limit. */
  memberName: string | null;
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
    const counts = isPossible
      ? await snapshot
          .select({ kind: votes.kind, chamber: votes.chamber, count: count() })
          .from(votes)
          .where(matches(snapshot, { ...filters, kind: undefined }))
          .groupBy(votes.kind, votes.chamber)
      : [];
    const byKind = Map.groupBy(counts, (counted) => counted.kind);
    const kindCounts = [...byKind]
      .map(([kind, parts]) => ({
        kind,
        count: parts.reduce((sum, part) => sum + part.count, 0),
      }))
      .toSorted((a, b) => (a.kind < b.kind ? -1 : 1));
    const total = kindCounts
      .filter((counted) => !kind || counted.kind === kind)
      .reduce((sum, counted) => sum + counted.count, 0);

    const list = isPossible
      ? await pageOfVotes(snapshot, filters, page, total)
      : emptyPage(page);
    const [any] =
      counts.length > 0 || !startedCongresses(now).includes(congress)
        ? counts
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
        chambers: chambers.filter((chamber) =>
          counts.some((counted) => counted.chamber === chamber),
        ),
        bills: list.items.some(({ bill }) => bill?.title != null),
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
      members: positions
        .filter(
          (member) =>
            (!party || member.party === party) &&
            (!state || member.state === state) &&
            (!cast || groupKey(member) === cast),
        )
        .map(({ listedAs, ...member }) => ({
          member,
          order: listedAs ?? lastNameFirst(member.name),
        }))
        .toSorted((a, b) => a.order.localeCompare(b.order, "en-US"))
        .map(({ member }) => member),
      ...(await votesFreshness(snapshot, {
        chambers: [chamber],
        bills: vote.bill?.title != null,
      })),
    };
  });
}

/** For someone who is not stored, whose last name is only known as the last word. */
function lastNameFirst(name: string): string {
  const words = name.trim().split(/\s+/);
  return `${words.at(-1)}, ${words.slice(0, -1).join(" ")}`;
}
