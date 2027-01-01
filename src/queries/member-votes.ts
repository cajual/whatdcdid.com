import {
  and,
  count,
  eq,
  isNotNull,
  isNull,
  max,
  min,
  type SQL,
  sql,
} from "drizzle-orm";
import type { Db } from "../db/client";
import {
  type Chamber,
  members,
  type VotePosition,
  voteMemberPositions,
  votePartyTotals,
  votes,
} from "../db/schema";
import { type VotesFreshness, votesFreshness } from "../ingest/freshness";
import { isStorable } from "./bounds";
import { partyLetters } from "./party-votes";
import { inSnapshot } from "./snapshot";
import { chambersOfList, newestVote } from "./votes";

// The definitions and the measurements are in docs/wiki/party-votes.md.

type Request = { congress: number; chamber?: Chamber | undefined };

/** How one member voted in the votes of a Congress. */
export interface MemberVoteTally {
  /** Null for a senator whom the record does not link. */
  bioguideId: string | null;
  /** Whether the member has a page. */
  isStored: boolean;
  /** Last name first, or as the vote's record has it when the member is not stored. */
  name: string;
  /** The letter and the state in the record of the newest vote. */
  party: string;
  state: string;
  /** Those whose record lists the member. In an election a member casts none of the four. */
  votes: number;
  yes: number;
  no: number;
  present: number;
  notVoting: number;
  /** Of the yes and no votes. Null for fewer than 10, and for an Independent. Votes cast as one are not in it. */
  withParty: { part: number; whole: number } | null;
}

export interface MembersVotesPage extends VotesFreshness {
  members: MemberVoteTally[];
}

/** The fewest yes and no votes for which a share is given. */
export const SHARE_MINIMUM = 10;

const { bioguideId, name, party, state, voteId } = voteMemberPositions;

const ofRequest = ({ congress, chamber }: Request) =>
  and(eq(votes.congress, congress), chamber && eq(votes.chamber, chamber));

/** The votes of a chamber, or of both, with the side that most of each party took. */
function heldVotes(db: Db, request: Request) {
  const { yeas, nays } = votePartyTotals;
  const sideOf = (letter: string) =>
    sql<
      string | null
    >`max(case when ${yeas} > ${nays} then 'yea' when ${nays} > ${yeas} then 'nay' end)
      filter (where ${votePartyTotals.party} = ${letter})`;
  return db
    .select({
      id: votes.id,
      votedOn: votes.votedOn,
      democrats: sideOf("D").as("democrats"),
      republicans: sideOf("R").as("republicans"),
    })
    .from(votes)
    .innerJoin(votePartyTotals, eq(votePartyTotals.voteId, votes.id))
    .where(ofRequest(request))
    .groupBy(votes.id)
    .as("held");
}

/** The counts of a group of positions. One for each cast, and those with the party's majority. */
function countsOf(held: ReturnType<typeof heldVotes>) {
  const countOf = (condition: SQL) =>
    sql<number>`(count(*) filter (where ${condition}))::int`;
  const castAs = (cast: VotePosition) =>
    countOf(eq(voteMemberPositions.cast, cast));
  return {
    votes: count().as("votes"),
    yes: castAs("yea").as("yes"),
    no: castAs("nay").as("no"),
    // `votes` has columns with the plain names, and Drizzle does not say whose an alias is.
    present: castAs("present").as("cast_present"),
    notVoting: castAs("not-voting").as("cast_not_voting"),
    withParty: countOf(
      sql`${voteMemberPositions.cast} = case ${party} when 'D' then ${held.democrats} when 'R' then ${held.republicans} end`,
    ).as("with_party"),
  };
}

/** One row for each party that a member had in the votes, the newest first. */
async function linkedMembers(db: Db, request: Request) {
  const held = heldVotes(db, request);
  // Only the ID and the letter are grouped by, because with the names and states
  // the query took up to four times as long. They are read from the record of the newest vote.
  const counted = db
    .select({
      bioguideId,
      party,
      newestDay: max(held.votedOn).as("newest_day"),
      ...countsOf(held),
    })
    .from(voteMemberPositions)
    .innerJoin(held, eq(held.id, voteId))
    .where(isNotNull(bioguideId))
    .groupBy(bioguideId, party)
    .as("counted");
  // Lateral, because as a plain join Postgres read every position a second time.
  const newest = db
    .select({ id: votes.id, name, state })
    .from(votes)
    .innerJoin(voteMemberPositions, eq(voteId, votes.id))
    .where(
      and(
        ofRequest(request),
        eq(votes.votedOn, counted.newestDay),
        eq(bioguideId, counted.bioguideId),
        eq(party, counted.party),
      ),
    )
    .orderBy(...newestVote)
    .limit(1)
    .as("newest");
  return db
    .select({
      ...counted._.selectedFields,
      name: sql<string>`coalesce(${members.invertedOrderName}, ${newest.name})`,
      state: newest.state,
      isStored: sql<boolean>`${members.bioguideId} is not null`,
    })
    .from(counted)
    .innerJoinLateral(newest, sql`true`)
    .innerJoin(votes, eq(votes.id, newest.id))
    .leftJoin(members, eq(members.bioguideId, counted.bioguideId))
    .orderBy(...newestVote);
}

/** Those the record gives no ID for, whom only the name and the state tell apart. */
async function unlinkedMembers(db: Db, request: Request) {
  const held = heldVotes(db, request);
  // 1 for the newest. The date alone does not tell two votes of one day apart.
  const placed = db
    .select({
      id: votes.id,
      place:
        sql<number>`row_number() over (order by ${sql.join(newestVote, sql`, `)})`.as(
          "place",
        ),
    })
    .from(votes)
    .where(ofRequest(request))
    .as("placed");
  return db
    .select({
      bioguideId,
      name,
      state,
      party,
      ...countsOf(held),
    })
    .from(voteMemberPositions)
    .innerJoin(held, eq(held.id, voteId))
    .innerJoin(placed, eq(placed.id, voteId))
    .where(isNull(bioguideId))
    .groupBy(bioguideId, name, state, party)
    .orderBy(min(placed.place));
}

type CountedMember = Awaited<
  ReturnType<typeof linkedMembers | typeof unlinkedMembers>
>[number] & { isStored?: boolean };

/** One member from their rows, one for each party, the newest first. */
function toMember(rows: [CountedMember, ...CountedMember[]]): MemberVoteTally {
  const [newest] = rows;
  const total = (field: "votes" | "yes" | "no" | "present" | "notVoting") =>
    rows.reduce((all, row) => all + row[field], 0);
  // An Independent has no party whose majority there could be.
  const inParty = partyLetters.includes(newest.party)
    ? rows.filter((row) => partyLetters.includes(row.party))
    : [];
  const part = inParty.reduce((all, row) => all + row.withParty, 0);
  const whole = inParty.reduce((all, row) => all + row.yes + row.no, 0);
  return {
    bioguideId: newest.bioguideId,
    isStored: newest.isStored ?? false,
    name: newest.name,
    party: newest.party,
    state: newest.state,
    votes: total("votes"),
    yes: total("yes"),
    no: total("no"),
    present: total("present"),
    notVoting: total("notVoting"),
    withParty: whole < SHARE_MINIMUM ? null : { part, whole },
  };
}

/**
 * The members whom the record links, with their votes in one chamber, for the home page. It leaves
 * out the senators that only a name and a state tell apart, because it needs who was listed in
 * every vote, and that cannot be known of them.
 */
export async function linkedTallies(
  db: Db,
  request: { congress: number; chamber: Chamber },
): Promise<MemberVoteTally[]> {
  if (!isStorable(request.congress)) return [];
  const byMember = Map.groupBy<string | null, CountedMember>(
    await linkedMembers(db, request),
    (row) => row.bioguideId,
  );
  return [...byMember.values()].flatMap(([first, ...others]) =>
    first ? [toMember([first, ...others])] : [],
  );
}

/**
 * Everyone listed in a vote of the Congress, in one snapshot and in no useful order. The page
 * sorts them, because it needs all of them for any order.
 */
export function membersVotesPage(
  db: Db,
  request: Request,
): Promise<MembersVotesPage> {
  return inSnapshot(db, async (snapshot) => {
    const isPossible = isStorable(request.congress);
    const linked = isPossible ? await linkedMembers(snapshot, request) : [];
    const unlinked = isPossible ? await unlinkedMembers(snapshot, request) : [];
    const byMember = Map.groupBy<string, CountedMember>(
      [...linked, ...unlinked],
      (row) => row.bioguideId ?? `${row.name}|${row.state}`,
    );
    return {
      members: [...byMember.values()].flatMap(([first, ...others]) =>
        first ? [toMember([first, ...others])] : [],
      ),
      ...(await votesFreshness(snapshot, {
        chambers: await chambersOfList(snapshot, request),
        bills: false,
        members: true,
      })),
    };
  });
}
