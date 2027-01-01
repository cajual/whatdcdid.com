import { and, count, eq, gt, inArray, notInArray, sql, sum } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "../db/client";
import {
  type Chamber,
  type VoteKind,
  votePartyTotals,
  votes,
} from "../db/schema";
import { type VotesFreshness, votesFreshness } from "../ingest/freshness";
import { uncountedKinds } from "../lib/party-votes";
import { isStorable } from "./bounds";
import { inSnapshot } from "./snapshot";
import { chambersOfList } from "./votes";

// The definitions and the measurements are in docs/wiki/party-votes.md.

/** The votes of one kind that a chamber held in one month. */
export interface VoteTally {
  /** As "2025-01". */
  month: string;
  chamber: Chamber;
  kind: VoteKind;
  votes: number;
  /** Those in which a Democrat and a Republican voted yes or no. */
  counted: number;
  /** Of the counted ones, those in which most of each party voted against most of the other. */
  partyLine: number;
}

/** The yes and no votes of a party's members in the votes of one kind that count. */
export interface PartySplit {
  chamber: Chamber;
  kind: VoteKind;
  /** "D" or "R". */
  party: string;
  cast: number;
  /** Those on the side of more than half of the party. An even split has no such side. */
  withParty: number;
}

export interface PartyVotesPage extends VotesFreshness {
  /** Of the whole Congress, whatever the filters. */
  tallies: VoteTally[];
  splits: PartySplit[];
}

/** The two parties compared, by the letters in the votes' records. */
export const partyLetters = ["D", "R"];

const democrats = alias(votePartyTotals, "democrats");
const republicans = alias(votePartyTotals, "republicans");
const isOfDemocrats = and(
  eq(democrats.voteId, votes.id),
  eq(democrats.party, "D"),
);
const isOfRepublicans = and(
  eq(republicans.voteId, votes.id),
  eq(republicans.party, "R"),
);

/** Whether a vote counts, for every figure on the page. It needs the totals of both parties. */
const isCounted = and(
  notInArray(votes.kind, uncountedKinds),
  gt(sql`${democrats.yeas} + ${democrats.nays}`, 0),
  gt(sql`${republicans.yeas} + ${republicans.nays}`, 0),
);

/** For every filter, because the page also says how many votes another kind would have. */
export function voteTallies(db: Db, congress: number): Promise<VoteTally[]> {
  const month = sql<string>`to_char(${votes.votedOn}, 'YYYY-MM')`;
  // More than half of those who voted yes or no is more than voted the other way.
  const isPartyLine = sql`${isCounted} and (
    (${democrats.yeas} > ${democrats.nays} and ${republicans.nays} > ${republicans.yeas}) or
    (${democrats.nays} > ${democrats.yeas} and ${republicans.yeas} > ${republicans.nays}))`;
  return db
    .select({
      month,
      chamber: votes.chamber,
      kind: votes.kind,
      votes: count(),
      counted: sql<number>`(count(*) filter (where ${isCounted}))::int`,
      partyLine: sql<number>`(count(*) filter (where ${isPartyLine}))::int`,
    })
    .from(votes)
    .leftJoin(democrats, isOfDemocrats)
    .leftJoin(republicans, isOfRepublicans)
    .where(eq(votes.congress, congress))
    .groupBy(month, votes.chamber, votes.kind)
    .orderBy(month, votes.chamber, votes.kind);
}

function partySplits(db: Db, congress: number): Promise<PartySplit[]> {
  const { yeas, nays, party } = votePartyTotals;
  return db
    .select({
      chamber: votes.chamber,
      kind: votes.kind,
      party,
      cast: sum(sql`${yeas} + ${nays}`).mapWith(Number),
      withParty: sql<number>`(coalesce(sum(greatest(${yeas}, ${nays})) filter (where ${yeas} <> ${nays}), 0))::int`,
    })
    .from(votePartyTotals)
    .innerJoin(votes, eq(votes.id, votePartyTotals.voteId))
    .innerJoin(democrats, isOfDemocrats)
    .innerJoin(republicans, isOfRepublicans)
    .where(
      and(
        eq(votes.congress, congress),
        inArray(party, partyLetters),
        isCounted,
      ),
    )
    .groupBy(votes.chamber, votes.kind, party)
    .orderBy(votes.chamber, votes.kind, party);
}

type Request = {
  congress: number;
  chamber?: Chamber | undefined;
  kind?: VoteKind | undefined;
};

/** What the page on the parties shows, in one snapshot. */
export function partyVotesPage(
  db: Db,
  request: Request,
): Promise<PartyVotesPage> {
  return inSnapshot(db, async (snapshot) => {
    const isPossible = isStorable(request.congress);
    return {
      tallies: isPossible ? await voteTallies(snapshot, request.congress) : [],
      splits: isPossible ? await partySplits(snapshot, request.congress) : [],
      ...(await votesFreshness(snapshot, {
        chambers: await chambersOfList(snapshot, request),
        bills: false,
      })),
    };
  });
}
