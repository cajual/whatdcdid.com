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
  compareFailedAt,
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
const votesPerBatch = 1000;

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

/**
 * The votes that failed in the last run that kept a summary, as labels, and when it started.
 * A failed or skipped run names none, so it is passed over. The summary names at most ten.
 */
async function findLastFailed(db: SourceContext["db"]) {
  const [run] = await db
    .select({ startedAt: ingestRuns.startedAt, summary: ingestRuns.summary })
    .from(ingestRuns)
    .where(
      and(eq(ingestRuns.source, votes.id), eq(ingestRuns.status, "succeeded")),
    )
    .orderBy(desc(ingestRuns.startedAt), desc(ingestRuns.id))
    .limit(1);
  const failedIds = run?.summary.failedIds;
  return {
    startedAt: run?.startedAt ?? null,
    // Each entry is a label and a reason, such as "119-2-74: 500".
    labels: new Set(
      Array.isArray(failedIds)
        ? failedIds.map((entry) => String(entry).split(":", 1)[0])
        : [],
    ),
  };
}

/**
 * The listed votes that are not stored, or were stored under another stamp: oldest first, then
 * those that failed in the last run, so that they cannot hold up the others.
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
  const lastFailed = await findLastFailed(db);
  return listed
    .filter((item) => stamps.get(labelOf(item)) !== item.listStamp)
    .map((item) => {
      const label = labelOf(item);
      const failedAt = lastFailed.labels.has(label)
        ? lastFailed.startedAt
        : null;
      return { ...item, label, failedAt };
    })
    .sort(
      (a, b) =>
        compareFailedAt(a, b) ||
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
  const rejected: { record: OutdatedVote; reason: string }[] = [];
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
    const listed = await fetchLists(client, now);
    const outdated = await findOutdated(db, listed);
    const { fetched, failures, stoppedBy } = await fetchDetails(
      ctx,
      outdated,
      requestsPerVote,
      fetchHouseVote,
    );
    const { readable, rejected: unreadable } = readVotes(fetched);

    let unmatched = 0;
    let totalsDiffer = 0;
    const { storedCount, rejected } = await storeDetails(
      tx,
      readable,
      async (savepoint, _record, answer) => {
        await storeVote(savepoint, answer.vote);
        // Not reached for a vote that Postgres rejects.
        unmatched += answer.vote.positions.filter(
          ({ bioguideId }) => bioguideId === null,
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
      reclassified,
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
