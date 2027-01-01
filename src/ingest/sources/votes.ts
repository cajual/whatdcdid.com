import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { CongressApiError, type CongressClient } from "../../congress/client";
import {
  congressStartYear,
  startedCongresses,
} from "../../congress/congresses";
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
  type Chamber,
  ingestRuns,
  members,
  memberTerms,
  senateLisIds,
  voteMemberPositions,
  votePartyTotals,
  votes as votesTable,
} from "../../db/schema";
import {
  createSenateClient,
  maxOpenRequests,
  type SenateClient,
  SenateError,
} from "../../senate/client";
import {
  lisIdPattern,
  memberDataUrl,
  menuUrl,
  type SenateMenuItem,
  type SenateVoteFile,
  senateMembers,
  senateMenu,
  senateVote,
  senateVoteFile,
  voteFileUrl,
} from "../../senate/schemas";
import {
  type DetailRecord,
  endRun,
  type Failure,
  type Fetched,
  failureReason,
  fetchDetails,
  fetchRecords,
  isLastingFault,
  nameFailures,
  type ShortList,
  storeDetails,
  summarizeFailures,
} from "../details";
import type { RunSummary, Source, SourceContext, Tx } from "../types";

// The detail and the members, which come in one page however many there are.
const requestsPerVote = 2;
const votesPerBatch = 1000;
const maxNamedVotes = 10;
// From this many votes on, a run that can use none of them fails. The fault then lies in the
// API or our schema, and a succeeded run would make the stored votes look up to date. The
// Senate half reports a fault instead, so that the House's votes are kept.
const minUnusableToFailRun = 10;
// Files of single votes in one run, so that a first load does not strain the Senate's site.
const maxSenateVotes = 300;

type VoteKey = Pick<HouseVoteListItem, "congress" | "session" | "number">;

type VoteSession = Pick<VoteKey, "congress" | "session">;

type ListedVote = VoteKey & { listStamp: string };

type HouseAnswer = { detail: HouseVoteDetail; members: HouseVoteMembers };

type ReadVote = { vote: StoredVote; totalsDiffer: boolean };

/** What a run found for one chamber before its first write. */
type Half = {
  listed: ListedVote[];
  listRejected: number;
  outdated: DetailRecord[];
  readable: Fetched<DetailRecord, ReadVote>[];
  failures: Failure<DetailRecord>[];
  /** Why votes were left for the next run, or null if every one was asked for. */
  stoppedBy: string | null;
};

type HouseHalf = Half & {
  shortLists: ShortList[];
  /** The votes of the short lists that failed in an earlier run, as labels. */
  unreadRetryLast: string[];
};

type SenateHalf = Half & {
  /** The sessions without a menu of their own, which have not begun. */
  menusMissing: string[];
  /** The links between IDs that are new or have changed. */
  newLisIds: (typeof senateLisIds.$inferInsert)[];
};

/** The vote's name in summaries, such as "119-2-74", which also serves as a map key. */
function labelOf({ congress, session, number }: VoteKey): string {
  return `${congress}-${session}-${number}`;
}

/**
 * The sessions of the covered Congresses that can have begun. The second begins in the year
 * after the Congress starts, but the calendar does not tell on which day.
 */
function possibleSessions(now: Date) {
  return startedCongresses(now).flatMap((congress) => {
    const isFirstYear = now.getUTCFullYear() === congressStartYear(congress);
    return (isFirstYear ? [1] : [1, 2]).map((session) => ({
      congress,
      session,
    }));
  });
}

/**
 * The list of a session, or an empty one if the API does not have the session yet. `distinct`
 * counts each malformed entry, because one may not say which vote it is.
 */
async function fetchSession(
  client: CongressClient,
  congress: number,
  session: number,
): Promise<ShortList & { items: (HouseVoteListItem | null)[] }> {
  const path = `/house-vote/${congress}/${session}`;
  let requests = 0;
  try {
    const { items, count } = await client.getList(
      path,
      houseVoteListPage,
      {},
      () => {
        requests += 1;
      },
    );
    const malformed = items.filter((item) => item === null).length;
    const labels = new Set(
      items.flatMap((item) => (item ? labelOf(item) : [])),
    );
    return { path, items, distinct: labels.size + malformed, count };
  } catch (error) {
    // A 404 on a later page is a list cut short, not a session without one.
    const isAbsent =
      error instanceof CongressApiError &&
      error.status === 404 &&
      requests === 1;
    if (isAbsent) return { path, items: [], distinct: 0, count: 0 };
    throw error;
  }
}

/**
 * The House votes of every covered Congress that has started, each once, and the number of
 * malformed entries. A short list adds neither, so that no run takes it for the whole.
 */
async function fetchLists(client: CongressClient, now: Date) {
  // Keyed by vote, because a vote can be on two pages when the list changes between them.
  const listed = new Map<string, HouseVoteListItem>();
  const shortLists: (ShortList & VoteSession)[] = [];
  let listRejected = 0;
  for (const { congress, session } of possibleSessions(now)) {
    const { items, ...list } = await fetchSession(client, congress, session);
    if (list.distinct < list.count) {
      shortLists.push({ ...list, congress, session });
      continue;
    }
    for (const item of items) {
      if (item === null) listRejected += 1;
      else listed.set(labelOf(item), item);
    }
  }
  if (listRejected >= minUnusableToFailRun && listed.size === 0) {
    throw new Error(
      `votes: none of the ${listRejected} listed votes could be read`,
    );
  }
  return { listed: [...listed.values()], listRejected, shortLists };
}

/** The summary's field with the votes of a chamber to try last. */
const retryLastKeys = {
  house: "retryLast",
  senate: "senateRetryLast",
} satisfies Record<Chamber, string>;

/**
 * The last run that kept such a list, and the votes it left to be tried after all others, as
 * labels in the order to try them. That can be a failed run with a short list. A run that
 * was rolled back or skipped keeps none, so it is passed over.
 */
async function findRetryLast(db: SourceContext["db"], chamber: Chamber) {
  const key = retryLastKeys[chamber];
  const [run] = await db
    .select({ startedAt: ingestRuns.startedAt, summary: ingestRuns.summary })
    .from(ingestRuns)
    .where(
      and(
        eq(ingestRuns.source, votes.id),
        sql`${ingestRuns.summary} -> ${key}::text is not null`,
      ),
    )
    .orderBy(desc(ingestRuns.startedAt), desc(ingestRuns.id))
    .limit(1);
  const labels = run?.summary[key];
  return {
    startedAt: run?.startedAt ?? null,
    labels: Array.isArray(labels) ? labels.map(String) : [],
  };
}

/**
 * The listed votes that are not stored, or were stored under another stamp: oldest first, then
 * those that failed before, in the order the last run left them.
 */
async function findOutdated<Item extends ListedVote>(
  db: SourceContext["db"],
  chamber: Chamber,
  listed: Item[],
): Promise<(Item & DetailRecord)[]> {
  const stored = await db
    .select({
      congress: votesTable.congress,
      session: votesTable.session,
      number: votesTable.number,
      listStamp: votesTable.listStamp,
    })
    .from(votesTable)
    .where(eq(votesTable.chamber, chamber));
  const stamps = new Map(stored.map((vote) => [labelOf(vote), vote.listStamp]));
  const { startedAt, labels } = await findRetryLast(db, chamber);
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
  { congress, session, number, label }: VoteKey & DetailRecord,
): Promise<HouseAnswer | null> {
  const path = `/house-vote/${congress}/${session}/${number}`;
  const detail = await client.get(path, houseVoteDetail);
  if (labelOf(detail) !== label) return null;
  const members = await client.get(`${path}/members`, houseVoteMembers);
  return labelOf(members) === label ? { detail, members } : null;
}

/** Splits the answers into votes that can be stored and votes the rules reject. */
function readVotes<Item extends DetailRecord, Answer>(
  fetched: Fetched<Item, Answer>[],
  read: (record: Item, answer: Answer) => ReadVote,
) {
  const readable: Fetched<DetailRecord, ReadVote>[] = [];
  const rejected: Failure<DetailRecord>[] = [];
  for (const { record, detail: answer } of fetched) {
    try {
      readable.push({ record, detail: read(record, answer) });
    } catch (error) {
      if (!(error instanceof VoteError)) throw error;
      rejected.push({ record, reason: "invalid" });
    }
  }
  return { readable, rejected };
}

function readHouseVote(
  item: HouseVoteListItem,
  { detail, members }: HouseAnswer,
): ReadVote {
  const vote = houseVote(item, detail, members);
  const totalsDiffer =
    !isElection(vote.question) &&
    partyTotalsDiffer(detail.partyTotals, vote.positions);
  return { vote, totalsDiffer };
}

async function fetchHouse(ctx: SourceContext): Promise<HouseHalf> {
  const { listed, listRejected, shortLists } = await fetchLists(
    ctx.congress,
    ctx.now,
  );
  const outdated = await findOutdated(ctx.db, "house", listed);
  const { fetched, failures, stoppedBy } = await fetchDetails(
    ctx,
    outdated,
    requestsPerVote,
    fetchHouseVote,
  );
  const { readable, rejected } = readVotes(fetched, readHouseVote);
  const { labels } = await findRetryLast(ctx.db, "house");
  return {
    listed,
    listRejected,
    shortLists,
    unreadRetryLast: labels.filter((label) =>
      shortLists.some(({ congress, session }) =>
        label.startsWith(`${congress}-${session}-`),
      ),
    ),
    outdated,
    readable,
    failures: [...failures, ...rejected],
    stoppedBy,
  };
}

/**
 * A file that the Senate half cannot do without is not usable. The message goes into the
 * summary, so it never holds an error's text.
 */
class SenateStopped extends Error {
  override name = "SenateStopped";
}

/** The answer to a request the Senate half depends on. `name` names it in the summary. */
async function required<T>(name: string, request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (error) {
    if (!(error instanceof SenateError)) throw error;
    throw new SenateStopped(`${name}: ${failureReason(error)}`);
  }
}

/**
 * The entries of a session's menu, or in `absence` how the site answered that it has none. For
 * a new Congress it can send the newest menu there is, which is another session's.
 */
async function fetchMenu(
  client: SenateClient,
  congress: number,
  session: number,
) {
  const absent = (absence: string) => ({ items: [], absence });
  return required(
    `menu ${congress}-${session}`,
    client.get(menuUrl(congress, session), senateMenu).then(
      (menu) =>
        menu.congress === congress && menu.session === session
          ? { items: menu.items, absence: null }
          : absent("mismatch"),
      (error) => {
        if (!(error instanceof SenateError && error.isMissing)) throw error;
        const { status } = error;
        return absent(
          status === 200 || status === 404 ? "missing" : String(status),
        );
      },
    ),
  );
}

/** The Senate votes of every covered Congress that has started, like `fetchLists`. */
async function fetchMenus(
  client: SenateClient,
  now: Date,
  storedSessions: ReadonlySet<string>,
) {
  const listed = new Map<string, SenateMenuItem>();
  const menusMissing: string[] = [];
  let listRejected = 0;
  for (const { congress, session } of possibleSessions(now)) {
    const { items, absence } = await fetchMenu(client, congress, session);
    if (absence !== null) {
      const label = `${congress}-${session}`;
      // This session has begun, so the site has stopped serving its menu.
      if (storedSessions.has(label)) {
        throw new SenateStopped(`menu ${label}: ${absence}`);
      }
      menusMissing.push(label);
    }
    for (const item of items) {
      if (item === null) listRejected += 1;
      else listed.set(labelOf(item), item);
    }
  }
  if (listRejected >= minUnusableToFailRun && listed.size === 0) {
    throw new SenateStopped("menus: no usable entry");
  }
  return { listed: [...listed.values()], listRejected, menusMissing };
}

/** A name as it is compared: its case and the space around it do not count. */
function comparableName(name: string | null): string {
  return (name ?? "").trim().toLowerCase();
}

/** A middle name or initial does not count, because only some sources write it. */
function firstWord(name: string | null): string {
  return comparableName(name).split(/\s+/)[0] ?? "";
}

function nameKey(congress: number, state: string, lastName: string | null) {
  return JSON.stringify([congress, state, comparableName(lastName)]);
}

/**
 * The stored members with a Senate term, by Congress, state, and last name. The member data has
 * only the sitting senators, so this is how one who has left is linked.
 */
async function findSenatorsByName(db: SourceContext["db"]) {
  const rows = await db
    .selectDistinct({
      bioguideId: members.bioguideId,
      firstName: members.firstName,
      lastName: members.lastName,
      congress: memberTerms.congress,
      state: memberTerms.stateCode,
    })
    .from(memberTerms)
    .innerJoin(members, eq(members.bioguideId, memberTerms.bioguideId))
    .where(eq(memberTerms.chamber, "senate"));
  return Map.groupBy(rows, ({ congress, state, lastName }) =>
    nameKey(congress, state, lastName),
  );
}

/** Throws a SenateStopped if the member data or a menu cannot be used. */
async function fetchSenate(ctx: SourceContext): Promise<SenateHalf> {
  const { db, now, clock, deadline, detailConcurrency } = ctx;
  const client = createSenateClient({ fetch: ctx.fetch, delay: ctx.delay });

  const knownIds = new Map(
    (await db.select().from(senateLisIds)).map((row) => [
      row.lisMemberId,
      row.bioguideId,
    ]),
  );
  const senatorsByName = await findSenatorsByName(db);
  const storedSessions = new Set(
    (
      await db
        .selectDistinct({
          congress: votesTable.congress,
          session: votesTable.session,
        })
        .from(votesTable)
        .where(eq(votesTable.chamber, "senate"))
    ).map(({ congress, session }) => `${congress}-${session}`),
  );
  const currentIds = await required(
    "member data",
    client.get(memberDataUrl, senateMembers),
  );
  const { listed, listRejected, menusMissing } = await fetchMenus(
    client,
    now,
    storedSessions,
  );
  const outdated = await findOutdated(db, "senate", listed);

  const { fetched, failures, stoppedBy } = await fetchRecords(
    {
      // The Senate has no allowance of requests. The number of votes is limited instead.
      budget: { remaining: Number.POSITIVE_INFINITY },
      clock,
      deadline,
      detailConcurrency: Math.min(
        detailConcurrency ?? maxOpenRequests,
        maxOpenRequests,
      ),
    },
    outdated.slice(0, maxSenateVotes),
    1,
    async ({ congress, session, number, label }) => {
      const address = voteFileUrl(congress, session, number);
      const file = await client.get(address, senateVoteFile);
      return labelOf(file) === label ? file : null;
    },
  );
  // A senator who has left is only in the links stored earlier, or is matched by name.
  const bioguideIds = new Map([...knownIds, ...currentIds]);
  const findBioguideId = (
    congress: number,
    member: SenateVoteFile["members"][number],
  ) => {
    const { lis_member_id: lisId, state, last_name: lastName } = member;
    // Two senators could share a blank ID, so it must not link either of them.
    const hasId = lisIdPattern.test(lisId);
    const linked = hasId ? bioguideIds.get(lisId) : undefined;
    if (linked !== undefined) return linked;
    const sameLastName =
      senatorsByName.get(nameKey(congress, state, lastName)) ?? [];
    const firstName = firstWord(member.first_name);
    const matches = sameLastName.filter(
      (senator) =>
        firstName !== "" && firstWord(senator.firstName) === firstName,
    );
    const [match] = matches;
    if (match === undefined || matches.length > 1) return null;
    if (hasId) bioguideIds.set(lisId, match.bioguideId);
    return match.bioguideId;
  };
  const { readable, rejected } = readVotes(
    fetched,
    (item: SenateMenuItem & DetailRecord, file: SenateVoteFile) => ({
      vote: senateVote(item, file, (member) =>
        findBioguideId(file.congress, member),
      ),
      totalsDiffer: false,
    }),
  );
  return {
    listed,
    listRejected,
    menusMissing,
    outdated,
    readable,
    failures: [...failures, ...rejected],
    stoppedBy: stoppedBy ?? (outdated.length > maxSenateVotes ? "cap" : null),
    newLisIds: [...bioguideIds]
      .filter(([lisId, bioguideId]) => knownIds.get(lisId) !== bioguideId)
      .map(([lisMemberId, bioguideId]) => ({ lisMemberId, bioguideId })),
  };
}

/** The columns that our own rules fill. */
function classify({
  chamber,
  question,
  subject,
  voteType,
  resultText,
  amendment,
}: Pick<
  StoredVote,
  "chamber" | "question" | "subject" | "voteType" | "resultText" | "amendment"
>) {
  const kind = voteKind({
    chamber,
    question,
    subject,
    voteType,
    hasAmendment: amendment !== null,
    // The Senate asks "On the Nomination" for one or many nominations and for nothing else.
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
          subject: votesTable.subject,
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
  const { bill, tieBreaker, positions, voteType: _voteType, ...fields } = vote;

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
      tieBreakerBy: tieBreaker?.by ?? null,
      tieBreakerCast: tieBreaker?.cast ?? null,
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

/** Stores what was fetched for one chamber, and works out what is left for the next run. */
async function storeHalf(tx: Tx, half: Half) {
  const { listed, outdated, readable } = half;
  let unmatched = 0;
  const totalsDifferIds: string[] = [];
  const stored = new Set<string>();
  const { storedCount, rejected } = await storeDetails(
    tx,
    readable,
    async (savepoint, { label }, { vote, totalsDiffer }) => {
      await storeVote(savepoint, vote);
      // Not reached for a vote that Postgres rejects.
      stored.add(label);
      unmatched += vote.positions.filter(
        ({ bioguideId }) => bioguideId === null,
      ).length;
      if (totalsDiffer) totalsDifferIds.push(label);
    },
  );
  const failures = [...half.failures, ...rejected];
  // Votes that keep failing must not fail every run in which no other vote is waiting.
  const newFailures = failures.filter(({ record }) => record.failedAt === null);
  // Votes that failed before and were not reached keep their place. The ones that failed
  // now go behind them, so every one of them gets its turn.
  const failedNow = failures.map(({ record }) => record.label);
  const notReached = outdated.filter(
    ({ label, failedAt }) =>
      failedAt !== null && !stored.has(label) && !failedNow.includes(label),
  );
  return {
    storedCount,
    unchanged: listed.length - outdated.length,
    failures,
    isNothingUsable:
      storedCount === 0 && newFailures.length >= minUnusableToFailRun,
    retryLast: [...notReached.map(({ label }) => label), ...failedNow],
    // Failed votes are among them, because the next run asks for those again.
    pending: outdated.length - storedCount,
    unmatched,
    totalsDifferIds,
  };
}

async function storeHouse(tx: Tx, half: HouseHalf): Promise<RunSummary> {
  const { storedCount, unchanged, failures, totalsDifferIds, ...result } =
    await storeHalf(tx, half);
  if (result.isNothingUsable) {
    const examples = failures
      .slice(0, 3)
      .map(({ record, reason }) => `${record.label}: ${reason}`);
    throw new Error(
      `votes: none of the ${failures.length} votes tried could be stored (${examples.join(", ")}, ...)`,
    );
  }
  const { failed, failedIds } = summarizeFailures(
    "votes",
    failures,
    storedCount + unchanged,
  );
  return {
    listed: half.listed.length,
    fetched: storedCount,
    unchanged,
    failed,
    failedIds,
    [retryLastKeys.house]: [...half.unreadRetryLast, ...result.retryLast],
    listRejected: half.listRejected,
    pending: result.pending,
    unmatched: result.unmatched,
    totalsDiffer: totalsDifferIds.length,
    totalsDifferIds: totalsDifferIds.slice(0, maxNamedVotes),
    stoppedBy: half.stoppedBy,
  };
}

/**
 * Never throws for a fault of the Senate's files, because that would undo the House's votes.
 * The summary names the fault instead.
 */
async function storeSenate(tx: Tx, half: SenateHalf): Promise<RunSummary> {
  if (half.newLisIds.length > 0) {
    await tx
      .insert(senateLisIds)
      .values(half.newLisIds)
      .onConflictDoUpdate({
        target: senateLisIds.lisMemberId,
        set: { bioguideId: sql`excluded.bioguide_id` },
      });
  }
  const { storedCount, unchanged, failures, ...result } = await storeHalf(
    tx,
    half,
  );
  const isFault =
    result.isNothingUsable || isLastingFault(failures, storedCount + unchanged);
  return {
    senateListed: half.listed.length,
    senateFetched: storedCount,
    senateUnchanged: unchanged,
    senateFailed: failures.length,
    senateFailedIds: nameFailures(failures),
    [retryLastKeys.senate]: result.retryLast,
    senateListRejected: half.listRejected,
    senatePending: result.pending,
    senateUnmatched: result.unmatched,
    senateMenusMissing: half.menusMissing,
    senateStoppedBy: isFault ? "fault" : half.stoppedBy,
  };
}

/** The Senate's fields when its half stopped before it knew which votes there are. */
async function stoppedSenateSummary(
  db: SourceContext["db"],
  { message }: SenateStopped,
): Promise<RunSummary> {
  const { labels } = await findRetryLast(db, "senate");
  return {
    senateListed: null,
    senateFetched: 0,
    senateUnchanged: null,
    senateFailed: 0,
    senateFailedIds: [],
    // The next run reads the list of the last run that kept one, which will be this one.
    [retryLastKeys.senate]: labels,
    senateListRejected: 0,
    senatePending: null,
    senateUnmatched: 0,
    senateMenusMissing: [],
    senateStoppedBy: message,
  };
}

/** The roll-call votes of the covered Congresses, with how each member voted. */
export const votes: Source = {
  id: "votes",
  requestBudget: 2000,
  async run(ctx) {
    const { db, tx, congress: client } = ctx;
    const budget = client.remaining;

    // Commits its own batches, so it holds no lock once the requests start.
    const reclassified = await reclassify(ctx);

    // Fetch everything before the first use of `tx`, so no table is locked while a request
    // is in flight.
    const house = await fetchHouse(ctx);
    const senate = await fetchSenate(ctx).catch(async (error: unknown) => {
      if (!(error instanceof SenateStopped)) throw error;
      return { stoppedSummary: await stoppedSenateSummary(db, error) };
    });

    const houseSummary = await storeHouse(tx, house);
    const senateSummary =
      "stoppedSummary" in senate
        ? senate.stoppedSummary
        : await storeSenate(tx, senate);
    return endRun("votes", house.shortLists, {
      ...houseSummary,
      reclassified,
      requests: budget - client.remaining,
      ...senateSummary,
    });
  },
};
