import { and, eq } from "drizzle-orm";
import { CongressApiError, type CongressClient } from "../../congress/client";
import { startedCongresses } from "../../congress/congresses";
import {
  VOTE_RULES_VERSION,
  VoteError,
  voteKind,
  voteOutcome,
} from "../../congress/vote-rules";
import {
  countByParty,
  countCasts,
  type HouseVoteDetail,
  type HouseVoteListItem,
  type HouseVoteMembers,
  houseVote,
  houseVoteDetail,
  houseVoteListPage,
  houseVoteMembers,
  partyTotalsDiffer,
  type StoredVote,
} from "../../congress/votes";
import {
  members as membersTable,
  voteMemberPositions,
  votePartyTotals,
  votes as votesTable,
} from "../../db/schema";
import {
  type DetailRecord,
  type Fetched,
  fetchDetails,
  storeDetails,
  summarizeFailures,
} from "../details";
import type { Source, SourceContext, Tx } from "../types";

const sessions = [1, 2];
// The detail and the members, which come in one page however many there are.
const requestsPerVote = 2;

type VoteKey = Pick<HouseVoteListItem, "congress" | "session" | "number">;

type OutdatedVote = HouseVoteListItem & DetailRecord;

type HouseAnswer = { detail: HouseVoteDetail; members: HouseVoteMembers };

type HouseVote = { vote: StoredVote; totalsDiffer: boolean };

/** The vote's name in summaries, such as "119-2-74", which also serves as a map key. */
function labelOf({ congress, session, number }: VoteKey): string {
  return `${congress}-${session}-${number}`;
}

/** The votes of a session, or none if the API does not have the session yet. */
async function fetchSession(
  client: CongressClient,
  congress: number,
  session: number,
): Promise<HouseVoteListItem[]> {
  try {
    return await client.getAll(
      `/house-vote/${congress}/${session}`,
      houseVoteListPage,
    );
  } catch (error) {
    if (error instanceof CongressApiError && error.status === 404) return [];
    throw error;
  }
}

/** The House votes of every covered Congress that has started, each once. */
async function fetchLists(
  client: CongressClient,
  now: Date,
): Promise<HouseVoteListItem[]> {
  // Keyed by vote, because a vote can be on two pages when the list changes between them.
  const listed = new Map<string, HouseVoteListItem>();
  for (const congress of startedCongresses(now)) {
    for (const session of sessions) {
      for (const item of await fetchSession(client, congress, session)) {
        listed.set(labelOf(item), item);
      }
    }
  }
  return [...listed.values()];
}

/** The listed votes that are not stored, or were stored under another stamp, oldest first. */
async function findOutdated(
  db: SourceContext["db"],
  listed: HouseVoteListItem[],
): Promise<OutdatedVote[]> {
  const stored = await db
    .select({
      congress: votesTable.congress,
      session: votesTable.session,
      number: votesTable.number,
      listStamp: votesTable.listStamp,
    })
    .from(votesTable)
    .where(eq(votesTable.chamber, "house"));
  const stamps = new Map(stored.map((vote) => [labelOf(vote), vote.listStamp]));
  return (
    listed
      .filter((item) => stamps.get(labelOf(item)) !== item.listStamp)
      // A failure is not recorded, so every one counts as the vote's first.
      .map((item) => ({ ...item, label: labelOf(item), failedAt: null }))
      .sort(
        (a, b) =>
          a.congress - b.congress ||
          a.session - b.session ||
          a.number - b.number,
      )
  );
}

/** The vote's detail and members, or null if either answer is for another vote. */
async function fetchHouseVote(
  client: CongressClient,
  { congress, session, number, label }: OutdatedVote,
): Promise<HouseAnswer | null> {
  const path = `/house-vote/${congress}/${session}/${number}`;
  const detail = await client.get(path, houseVoteDetail);
  if (labelOf(detail) !== label) return null;
  const members = await client.get(`${path}/members`, houseVoteMembers);
  return labelOf(members) === label ? { detail, members } : null;
}

/** Splits the answers into votes that can be stored and votes the rules reject. */
function readVotes(fetched: Fetched<OutdatedVote, HouseAnswer>[]) {
  const readable: Fetched<OutdatedVote, HouseVote>[] = [];
  const rejected: { record: OutdatedVote; reason: string }[] = [];
  for (const { record, detail: answer } of fetched) {
    try {
      const vote = houseVote(record, answer.detail, answer.members);
      const totalsDiffer = partyTotalsDiffer(
        answer.detail.partyTotals,
        vote.positions,
      );
      readable.push({ record, detail: { vote, totalsDiffer } });
    } catch (error) {
      if (!(error instanceof VoteError)) throw error;
      rejected.push({ record, reason: "invalid" });
    }
  }
  return { readable, rejected };
}

/**
 * Stores a vote of either chamber and replaces what was stored for it. `known` holds the IDs
 * of the stored members. A position with any other ID is stored without one.
 */
export async function storeVote(
  tx: Tx,
  vote: StoredVote,
  known: Set<string>,
): Promise<void> {
  const { bill, positions, ...fields } = vote;
  const kind = voteKind({
    chamber: vote.chamber,
    question: vote.question,
    // A StoredVote does not carry it. The question tells a quorum call too.
    voteType: null,
    hasAmendment: vote.amendment !== null,
    subjectIsNomination: /\bnomination\b/i.test(vote.question),
  });

  // Its party totals and positions go with it.
  await tx
    .delete(votesTable)
    .where(
      and(
        eq(votesTable.congress, vote.congress),
        eq(votesTable.chamber, vote.chamber),
        eq(votesTable.session, vote.session),
        eq(votesTable.number, vote.number),
      ),
    );
  const [stored] = await tx
    .insert(votesTable)
    .values({
      ...fields,
      ...countCasts(positions),
      kind,
      // The API gives a quorum call the result "Passed", but it decides nothing.
      outcome: kind === "quorum" ? null : voteOutcome(vote.resultText),
      rulesVersion: VOTE_RULES_VERSION,
      billCongress: bill?.congress ?? null,
      billType: bill?.type ?? null,
      billNumber: bill?.number ?? null,
    })
    .returning({ id: votesTable.id });
  if (!stored) throw new Error("votes: the vote was not stored");
  const voteId = stored.id;
  await tx
    .insert(votePartyTotals)
    .values(countByParty(positions).map((totals) => ({ ...totals, voteId })));
  await tx.insert(voteMemberPositions).values(
    positions.map(({ bioguideId, ...member }, position) => ({
      ...member,
      voteId,
      position,
      bioguideId:
        bioguideId !== null && known.has(bioguideId) ? bioguideId : null,
    })),
  );
}

/** The roll-call votes of the covered Congresses, with how each member voted. */
export const votes: Source = {
  id: "votes",
  requestBudget: 2000,
  async run(ctx) {
    const { db, tx, now, congress: client } = ctx;
    const budget = client.remaining;

    // Fetch everything before the first use of `tx`, so no table is locked while a request
    // is in flight.
    const listed = await fetchLists(client, now);
    const outdated = await findOutdated(db, listed);
    const { fetched, failures, stoppedBy } = await fetchDetails(
      ctx,
      outdated,
      requestsPerVote,
      fetchHouseVote,
    );
    const { readable, rejected: unreadable } = readVotes(fetched);
    const memberIds = await db
      .select({ bioguideId: membersTable.bioguideId })
      .from(membersTable);
    const known = new Set(memberIds.map(({ bioguideId }) => bioguideId));

    let unmatched = 0;
    let totalsDiffer = 0;
    const { storedCount, rejected } = await storeDetails(
      tx,
      readable,
      async (savepoint, _record, answer) => {
        await storeVote(savepoint, answer.vote, known);
        // Not reached for a vote that Postgres rejects.
        unmatched += answer.vote.positions.filter(
          ({ bioguideId }) => bioguideId === null || !known.has(bioguideId),
        ).length;
        if (answer.totalsDiffer) totalsDiffer += 1;
      },
    );
    failures.push(...unreadable, ...rejected);
    const unchanged = listed.length - outdated.length;
    const { failed, failedIds } = summarizeFailures(
      "votes",
      failures,
      storedCount + unchanged,
    );

    return {
      listed: listed.length,
      fetched: storedCount,
      unchanged,
      failed,
      failedIds,
      // Failed votes are among them, because the next run asks for those again.
      pending: outdated.length - storedCount,
      unmatched,
      totalsDiffer,
      requests: budget - client.remaining,
      stoppedBy,
    };
  },
};
