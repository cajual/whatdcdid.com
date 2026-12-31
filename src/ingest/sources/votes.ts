import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { CongressApiError, type CongressClient } from "../../congress/client";
import { startedCongresses } from "../../congress/congresses";
import {
  isElection,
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
  ingestRuns,
  voteMemberPositions,
  votePartyTotals,
  votes as votesTable,
} from "../../db/schema";
import {
  type DetailRecord,
  type Failure,
  type Fetched,
  fetchDetails,
  storeDetails,
  summarizeFailures,
} from "../details";
import type { Source, SourceContext, Tx } from "../types";

const sessions = [1, 2];
// The detail and the members, which come in one page however many there are.
const requestsPerVote = 2;
const votesPerBatch = 1000;
const maxNamedVotes = 10;
// From this many votes on, a run that can use none of them fails. The fault then lies in the
// API or our schema, and a succeeded run would make the stored votes look up to date.
const minUnusableToFailRun = 10;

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
): Promise<(HouseVoteListItem | null)[]> {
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

/**
 * The House votes of every covered Congress that has started, each once, and the number of
 * malformed entries.
 */
async function fetchLists(client: CongressClient, now: Date) {
  // Keyed by vote, because a vote can be on two pages when the list changes between them.
  const listed = new Map<string, HouseVoteListItem>();
  let listRejected = 0;
  for (const congress of startedCongresses(now)) {
    for (const session of sessions) {
      for (const item of await fetchSession(client, congress, session)) {
        if (item === null) listRejected += 1;
        else listed.set(labelOf(item), item);
      }
    }
  }
  if (listRejected >= minUnusableToFailRun && listed.size === 0) {
    throw new Error(
      `votes: none of the ${listRejected} listed votes could be read`,
    );
  }
  return { listed: [...listed.values()], listRejected };
}

/**
 * The last run that kept a summary, and the votes it left to be tried after all others, as
 * labels in the order to try them. A failed or skipped run keeps none, so it is passed over.
 */
async function findRetryLast(db: SourceContext["db"]) {
  const [run] = await db
    .select({ startedAt: ingestRuns.startedAt, summary: ingestRuns.summary })
    .from(ingestRuns)
    .where(
      and(eq(ingestRuns.source, votes.id), eq(ingestRuns.status, "succeeded")),
    )
    .orderBy(desc(ingestRuns.startedAt), desc(ingestRuns.id))
    .limit(1);
  const labels = run?.summary.retryLast;
  return {
    startedAt: run?.startedAt ?? null,
    labels: Array.isArray(labels) ? labels.map(String) : [],
  };
}

/**
 * The listed votes that are not stored, or were stored under another stamp: oldest first, then
 * those that failed before, in the order the last run left them.
 */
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
  const { startedAt, labels } = await findRetryLast(db);
  const places = new Map(labels.map((label, place) => [label, place]));
  // A vote that has not failed comes before the first place.
  const placeOf = ({ label }: DetailRecord) => places.get(label) ?? -1;
  return listed
    .filter((item) => stamps.get(labelOf(item)) !== item.listStamp)
    .map((item) => {
      const label = labelOf(item);
      return { ...item, label, failedAt: places.has(label) ? startedAt : null };
    })
    .sort(
      (a, b) =>
        placeOf(a) - placeOf(b) ||
        a.congress - b.congress ||
        a.session - b.session ||
        a.number - b.number,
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
  const rejected: Failure<OutdatedVote>[] = [];
  for (const { record, detail: answer } of fetched) {
    try {
      const vote = houseVote(record, answer.detail, answer.members);
      const totalsDiffer =
        !isElection(vote.question) &&
        partyTotalsDiffer(answer.detail.partyTotals, vote.positions);
      readable.push({ record, detail: { vote, totalsDiffer } });
    } catch (error) {
      if (!(error instanceof VoteError)) throw error;
      rejected.push({ record, reason: "invalid" });
    }
  }
  return { readable, rejected };
}

/** The columns that our own rules fill. */
function classify({
  chamber,
  question,
  voteType,
  resultText,
  amendment,
}: Pick<
  StoredVote,
  "chamber" | "question" | "voteType" | "resultText" | "amendment"
>) {
  const kind = voteKind({
    chamber,
    question,
    voteType,
    hasAmendment: amendment !== null,
    subjectIsNomination: /\bnomination\b/i.test(question),
  });
  // A quorum call has the result "Passed" but decides nothing, and an election's is a name.
  const isDecision = kind !== "quorum" && kind !== "election";
  return {
    kind,
    outcome: isDecision ? voteOutcome(resultText) : null,
    rulesVersion: VOTE_RULES_VERSION,
  };
}

/**
 * Applies the current rules to the votes stored under another version of them, from their
 * stored fields, and returns how many there were. Each batch is committed on its own, so a
 * run that is killed or reaches the deadline leaves the rest for the next one.
 */
async function reclassify({ db, clock, deadline }: SourceContext) {
  let reclassified = 0;
  while (clock() < deadline) {
    const count = await db.transaction(async (batch) => {
      const outdated = await batch
        .select({
          id: votesTable.id,
          chamber: votesTable.chamber,
          question: votesTable.question,
          resultText: votesTable.resultText,
          amendment: votesTable.amendment,
          kind: votesTable.kind,
        })
        .from(votesTable)
        .where(ne(votesTable.rulesVersion, VOTE_RULES_VERSION))
        .orderBy(asc(votesTable.id))
        .limit(votesPerBatch)
        .for("update", { skipLocked: true });
      // There are few combinations of kind and outcome, so this is few statements.
      const votesByClass = Map.groupBy(outdated, (vote) =>
        JSON.stringify(
          classify({
            ...vote,
            // The type of vote is not stored, but a quorum call is stored only for this type.
            voteType: vote.kind === "quorum" ? "Quorum" : null,
          }),
        ),
      );
      for (const [columns, sameClass] of votesByClass) {
        await batch
          .update(votesTable)
          .set(JSON.parse(columns) as ReturnType<typeof classify>)
          .where(
            inArray(
              votesTable.id,
              sameClass.map(({ id }) => id),
            ),
          );
      }
      return outdated.length;
    });
    reclassified += count;
    if (count < votesPerBatch) break;
  }
  return reclassified;
}

/** Stores a vote of either chamber and replaces what was stored for it. */
export async function storeVote(tx: Tx, vote: StoredVote): Promise<void> {
  const { bill, positions, voteType: _voteType, ...fields } = vote;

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
      ...classify(vote),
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
  await tx
    .insert(voteMemberPositions)
    .values(
      positions.map((member, position) => ({ ...member, voteId, position })),
    );
}

/** The roll-call votes of the covered Congresses, with how each member voted. */
export const votes: Source = {
  id: "votes",
  requestBudget: 2000,
  async run(ctx) {
    const { db, tx, now, congress: client } = ctx;
    const budget = client.remaining;

    // Commits its own batches, so it holds no lock once the requests start.
    const reclassified = await reclassify(ctx);

    // Fetch everything before the first use of `tx`, so no table is locked while a request
    // is in flight.
    const { listed, listRejected } = await fetchLists(client, now);
    const outdated = await findOutdated(db, listed);
    const { fetched, failures, stoppedBy } = await fetchDetails(
      ctx,
      outdated,
      requestsPerVote,
      fetchHouseVote,
    );
    const { readable, rejected: unreadable } = readVotes(fetched);

    let unmatched = 0;
    const totalsDifferIds: string[] = [];
    const stored = new Set<string>();
    const { storedCount, rejected } = await storeDetails(
      tx,
      readable,
      async (savepoint, { label }, answer) => {
        await storeVote(savepoint, answer.vote);
        // Not reached for a vote that Postgres rejects.
        stored.add(label);
        unmatched += answer.vote.positions.filter(
          ({ bioguideId }) => bioguideId === null,
        ).length;
        if (answer.totalsDiffer) totalsDifferIds.push(label);
      },
    );
    failures.push(...unreadable, ...rejected);
    if (storedCount === 0 && failures.length >= minUnusableToFailRun) {
      const examples = failures
        .slice(0, 3)
        .map(({ record, reason }) => `${record.label}: ${reason}`);
      throw new Error(
        `votes: none of the ${failures.length} votes tried could be stored (${examples.join(", ")}, ...)`,
      );
    }
    // Votes that failed before and were not reached keep their place. The ones that failed
    // now go behind them, so every one of them gets its turn.
    const failedNow = failures.map(({ record }) => record.label);
    const notReached = outdated.filter(
      ({ label, failedAt }) =>
        failedAt !== null && !stored.has(label) && !failedNow.includes(label),
    );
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
      reclassified,
      failed,
      failedIds,
      retryLast: [...notReached.map(({ label }) => label), ...failedNow],
      listRejected,
      // Failed votes are among them, because the next run asks for those again.
      pending: outdated.length - storedCount,
      unmatched,
      totalsDiffer: totalsDifferIds.length,
      totalsDifferIds: totalsDifferIds.slice(0, maxNamedVotes),
      requests: budget - client.remaining,
      stoppedBy,
    };
  },
};
