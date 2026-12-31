import { z } from "zod";
import {
  type BillType,
  billTypes,
  type Chamber,
  type VotePosition,
} from "../db/schema";
import { billNumber, memberId, orEmpty, pagination, toPage } from "./schemas";
import { castOf, electionCastOf, isElection, VoteError } from "./vote-rules";

// The House's roll-call votes in the Congress.gov API. docs/wiki/integration-votes.md
// describes the three endpoints.

/** A vote of either chamber, ready for `storeVote` in src/ingest/sources/votes.ts. */
export type StoredVote = {
  congress: number;
  chamber: Chamber;
  session: number;
  number: number;
  votedOn: string;
  votedAt: Date | null;
  question: string;
  /** The House's type of vote, such as "Quorum", which decides the kind. Null for the Senate. */
  voteType: string | null;
  resultText: string;
  requirement: string | null;
  bill: { congress: number; type: BillType; number: number } | null;
  amendment: string | null;
  subject: string | null;
  /** Who broke a tie and how, as the source words it. Not in the positions or the totals. */
  tieBreaker: { by: string; cast: string } | null;
  sourceUrl: string;
  listStamp: string;
  positions: {
    bioguideId: string | null;
    name: string;
    party: string;
    state: string;
    cast: VotePosition;
    castText: string;
  }[];
};

/** The three fields that identify a House vote, in every answer about it. */
const voteKey = {
  congress: z.int(),
  sessionNumber: z.int(),
  rollCallNumber: z.int().positive(),
};

const houseVoteListItem = z
  .object({
    ...voteKey,
    updateDate: z.string(),
    // Checked by `houseVote`, so that a vote with a wrong address is named as failed.
    sourceDataURL: z.string().nullish(),
  })
  .transform((item) => ({
    congress: item.congress,
    session: item.sessionNumber,
    number: item.rollCallNumber,
    sourceUrl: item.sourceDataURL ?? null,
    listStamp: item.updateDate,
  }));

export type HouseVoteListItem = z.infer<typeof houseVoteListItem>;

/** An entry that is malformed is null, so that it costs one vote and not the list. */
export const houseVoteListPage = z
  .object({
    houseRollCallVotes: z.array(
      z
        .unknown()
        .transform((item) => houseVoteListItem.safeParse(item).data ?? null),
    ),
    pagination,
  })
  .transform((body) => toPage(body.houseRollCallVotes, body.pagination));

export const houseVoteDetail = z
  .object({
    houseRollCallVote: z.object({
      ...voteKey,
      // Its written day is stored as the day in Washington, so it has to be Washington's time.
      startDate: z.iso.datetime({ offset: true }).regex(/-0[45]:00$/),
      voteQuestion: z.string(),
      voteType: z.string(),
      result: z.string(),
      legislationType: z.string().nullish(),
      legislationNumber: z.string().nullish(),
      amendmentType: z.string().nullish(),
      amendmentNumber: z.string().nullish(),
      votePartyTotal: orEmpty(
        z.array(
          z.union([
            z
              .object({
                voteParty: z.string(),
                yeaTotal: z.int(),
                nayTotal: z.int(),
                presentTotal: z.int(),
                notVotingTotal: z.int(),
              })
              .transform((total) => ({
                party: total.voteParty,
                yeas: total.yeaTotal,
                nays: total.nayTotal,
                present: total.presentTotal,
                notVoting: total.notVotingTotal,
              })),
            // An election has a total for each candidate instead, which is not stored.
            z
              .object({ candidate: z.string(), total: z.int() })
              .transform(() => null),
          ]),
        ),
      ),
    }),
  })
  .transform(
    ({
      houseRollCallVote: {
        sessionNumber,
        rollCallNumber,
        votePartyTotal,
        ...vote
      },
    }) => ({
      ...vote,
      session: sessionNumber,
      number: rollCallNumber,
      partyTotals: votePartyTotal.filter((total) => total !== null),
    }),
  );

export type HouseVoteDetail = z.infer<typeof houseVoteDetail>;

export const houseVoteMembers = z
  .object({
    houseRollCallVoteMemberVotes: z.object({
      ...voteKey,
      results: z.array(
        z.object({
          bioguideID: memberId,
          firstName: z.string(),
          lastName: z.string(),
          voteCast: z.string(),
          voteParty: z.string(),
          voteState: z.string(),
        }),
      ),
    }),
    // All members come in one answer. If that changes, the vote must not be stored in part.
    pagination: z.object({ next: z.null().optional() }).nullish(),
  })
  .transform(
    ({
      houseRollCallVoteMemberVotes: {
        congress,
        sessionNumber,
        rollCallNumber,
        results,
      },
    }) => ({
      congress,
      session: sessionNumber,
      number: rollCallNumber,
      results,
    }),
  );

export type HouseVoteMembers = z.infer<typeof houseVoteMembers>;

function clerkUrl(address: string | null): string {
  const url = address === null ? null : URL.parse(address);
  // The parsed address is stored, so what a page links to is exactly what was checked.
  if (!url?.href.startsWith("https://clerk.house.gov/")) {
    throw new VoteError("the source address is not on clerk.house.gov");
  }
  return url.href;
}

/** The vote as it is stored. Throws a VoteError if its record holds something unexpected. */
export function houseVote(
  item: HouseVoteListItem,
  detail: HouseVoteDetail,
  { results }: HouseVoteMembers,
): StoredVote {
  const isElected = isElection(detail.voteQuestion);
  // Without this, a list the API has not filled yet would be stored as a vote of 0 to 0.
  if (results.length === 0) throw new VoteError("no member's vote is given");
  // An election has no party totals to compare with.
  const expected = detail.partyTotals.reduce(
    (sum, { yeas, nays, present, notVoting }) =>
      sum + yeas + nays + present + notVoting,
    0,
  );
  if (!isElected && results.length !== expected) {
    throw new VoteError(`${results.length} positions, not ${expected}`);
  }
  const { congress, startDate, amendmentNumber } = detail;
  const toCast = isElected ? electionCastOf : castOf;
  const billType = billTypes.find(
    (type) => type === detail.legislationType?.toLowerCase(),
  );
  // A vote on something other than a bill can have a number of another form.
  const legislationNumber = billNumber.safeParse(detail.legislationNumber).data;
  const amendmentType =
    detail.amendmentType === "HAMDT" ? "H.Amdt." : detail.amendmentType;
  return {
    congress,
    chamber: "house",
    session: detail.session,
    number: detail.number,
    // The written day is the day in Washington, because the time carries Washington's offset.
    votedOn: startDate.slice(0, 10),
    votedAt: new Date(startDate),
    question: detail.voteQuestion,
    voteType: detail.voteType,
    resultText: detail.result,
    requirement: detail.voteType.startsWith("2/3") ? "2/3" : null,
    bill:
      billType && legislationNumber
        ? { congress, type: billType, number: legislationNumber }
        : null,
    amendment:
      amendmentType && amendmentNumber
        ? `${amendmentType} ${amendmentNumber}`
        : null,
    subject: null,
    tieBreaker: null,
    sourceUrl: clerkUrl(item.sourceUrl),
    // The list's, not the detail's: the next run compares it with the list's.
    listStamp: item.listStamp,
    positions: results.map((member) => ({
      bioguideId: member.bioguideID,
      name: `${member.firstName} ${member.lastName}`,
      party: member.voteParty,
      state: member.voteState,
      cast: toCast(member.voteCast),
      castText: member.voteCast,
    })),
  };
}

type Positions = StoredVote["positions"];

/** A candidate named in an election is in none of the four. */
export function countCasts(positions: Positions) {
  const count = (cast: VotePosition) =>
    positions.filter((position) => position.cast === cast).length;
  return {
    yeas: count("yea"),
    nays: count("nay"),
    present: count("present"),
    notVoting: count("not-voting"),
  };
}

/** The counts of each party that has a position. */
export function countByParty(positions: Positions) {
  return [...Map.groupBy(positions, ({ party }) => party)].map(
    ([party, ofParty]) => ({ party, ...countCasts(ofParty) }),
  );
}

/** Whether the API's own totals, if it gives any, contradict the ones counted from `positions`. */
export function partyTotalsDiffer(
  given: HouseVoteDetail["partyTotals"],
  positions: Positions,
): boolean {
  if (given.length === 0) return false;
  // The API also lists a party with no member in the vote, as four zeros.
  const describe = (totals: HouseVoteDetail["partyTotals"]) =>
    totals
      .map(({ party, yeas, nays, present, notVoting }) => ({
        party,
        counts: [yeas, nays, present, notVoting],
      }))
      .filter(({ counts }) => counts.some((count) => count !== 0))
      .map(({ party, counts }) => `${party} ${counts.join(" ")}`)
      .sort()
      .join("|");
  return describe(given) !== describe(countByParty(positions));
}
