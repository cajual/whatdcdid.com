import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import {
  billMilestones,
  deriveStage,
  MILESTONES_VERSION,
} from "../../congress/bill-stage";
import type { CongressClient } from "../../congress/client";
import {
  congressEnded,
  congressStarted,
  coveredCongresses,
} from "../../congress/congresses";
import {
  type BillActionItem,
  type BillCosponsorItem,
  type BillDetail,
  type BillListItem,
  type BillSummaryItem,
  billActionsPage,
  billCosponsorsPage,
  billDetail,
  billListPage,
  billSummariesPage,
} from "../../congress/schemas";
import {
  type BillStage,
  billActions,
  billCosponsors,
  billCostEstimates,
  billSummaries,
  bills as billsTable,
} from "../../db/schema";
import {
  compareFailedAt,
  compareText,
  type DetailRecord,
  endRun,
  type Fetched,
  fetchDetails,
  isShort,
  maxFailedIds,
  type ShortList,
  storeDetails,
  summarizeFailures,
} from "../details";
import type { Source, SourceContext, Tx } from "../types";

// The detail and its three lists, when each list fits on one page.
const minRequestsPerBill = 4;
// Asking again for the last hour covers a change that was not in the list yet.
const listOverlapMs = 60 * 60 * 1000;
// Postgres takes at most 65,535 values in one statement, and the first list has 21,000 bills.
const rowsPerStatement = 1000;

// The end of a Congress does not change these: the bill is finished, or it can still reach
// the president or be signed.
const stagesThatOutliveCongress: BillStage[] = [
  "law",
  "vetoed",
  "veto-overridden",
  "pocket-vetoed",
  "sent-to-states",
  "agreed-to",
  "failed-house",
  "failed-senate",
  "died",
  "passed-both",
  "to-president",
];

type BillKey = Pick<BillListItem, "congress" | "type" | "number">;

type Candidate = BillKey &
  DetailRecord & {
    listUpdateDate: string;
    /** What the detail looked like when it was last stored, or null if it never was. */
    detailVersion: string | null;
  };

/** A bill's detail and lists, or only its cost estimates if the stored ones are up to date. */
type BillAnswer = ChangedBill | UnchangedBill;

type CostEstimates = Pick<BillDetail, "costEstimates" | "costEstimatesDropped">;

type UnchangedBill = { detail: null } & CostEstimates;

type ChangedBill = {
  detail: BillDetail;
  version: string;
  actions: BillActionItem[];
  cosponsors: BillCosponsorItem[];
  summaries: BillSummaryItem[];
};

/** The bill's name in summaries, such as "119 hr 1", which also serves as a map key. */
function labelOf({ congress, type, number }: BillKey): string {
  return `${congress} ${type} ${number}`;
}

/** `items` in groups that fit in one statement. There are none if `items` is empty. */
function* inChunks<Item>(items: Item[]): Generator<Item[]> {
  for (let start = 0; start < items.length; start += rowsPerStatement) {
    yield items.slice(start, start + rowsPerStatement);
  }
}

/**
 * The bills of every covered Congress that has started, each once. A short list adds none, so
 * that no run takes it for the whole.
 */
async function fetchLists(
  client: CongressClient,
  now: Date,
  since: Date | null,
): Promise<{
  listed: BillListItem[];
  shortLists: (ShortList & { congress: number })[];
}> {
  const params: Record<string, string> = {};
  if (since !== null) {
    const from = new Date(since.getTime() - listOverlapMs);
    // The API rejects milliseconds.
    params.fromDateTime = `${from.toISOString().slice(0, 19)}Z`;
  }
  // Keyed by bill, because one insert cannot write the same row twice and a bill can be on
  // two pages when the list changes between them. The later answer wins. No `sort` is sent:
  // with `updateDate desc`, a list of three days lost 5 of its 897 bills on 2026-12-31. The
  // API's default order, which is not newest first, lost none.
  const listed = new Map<string, BillListItem>();
  const shortLists: (ShortList & { congress: number })[] = [];
  for (const congress of coveredCongresses) {
    if (!congressStarted(congress, now)) continue;
    const path = `/bill/${congress}`;
    const { items, count } = await client.getList(path, billListPage, params);
    const distinct = new Set(items.map(labelOf)).size;
    if (isShort({ distinct, count })) {
      shortLists.push({ congress, path, distinct, count });
      continue;
    }
    for (const item of items) listed.set(labelOf(item), item);
  }
  return { listed: [...listed.values()], shortLists };
}

/**
 * The listed bills and the stored ones still waiting for their detail, in the order to fetch
 * them: the oldest change first, then the bills that failed before, oldest failure first.
 */
async function findCandidates(
  db: SourceContext["db"],
  listed: BillListItem[],
): Promise<Candidate[]> {
  const stored = await db
    .select({
      congress: billsTable.congress,
      type: billsTable.type,
      number: billsTable.number,
      listUpdateDate: billsTable.listUpdateDate,
      needsDetail: billsTable.needsDetail,
      detailVersion: billsTable.detailVersion,
      failedAt: billsTable.detailFailedAt,
    })
    .from(billsTable);
  const candidates = new Map<string, Candidate>();
  const storedByLabel = new Map(stored.map((bill) => [labelOf(bill), bill]));
  for (const [label, { needsDetail, ...bill }] of storedByLabel) {
    if (needsDetail) candidates.set(label, { ...bill, label });
  }
  for (const { congress, type, number, listUpdateDate } of listed) {
    const label = labelOf({ congress, type, number });
    const known = storedByLabel.get(label);
    candidates.set(label, {
      congress,
      type,
      number,
      listUpdateDate,
      label,
      detailVersion: known?.detailVersion ?? null,
      failedAt: known?.failedAt ?? null,
    });
  }
  return [...candidates.values()].sort(
    (a, b) =>
      compareFailedAt(a, b) ||
      compareText(a.listUpdateDate, b.listUpdateDate) ||
      a.congress - b.congress ||
      compareText(a.type, b.type) ||
      a.number - b.number,
  );
}

/**
 * Changes whenever the bill does, as far as the detail shows. The counts are in it because
 * nobody has shown that the update date moves with every new action or cosponsor. Pages read
 * the count of actions from it, so `displayStage` and `displayStageSql` have to change with
 * the format.
 */
function versionOf(detail: BillDetail): string {
  const { updateDate, actionCount, cosponsorCount, summaryCount } = detail;
  return [updateDate, actionCount, cosponsorCount, summaryCount].join("|");
}

/**
 * The bill's answer, or null if it is for another bill. Calls `onOther` as soon as the detail is
 * not the stored one, because a later request can still fail.
 */
async function fetchBill(
  client: CongressClient,
  candidate: Candidate,
  onOther: () => void,
): Promise<BillAnswer | null> {
  const { congress, type, number, label, detailVersion } = candidate;
  const path = `/bill/${congress}/${type}/${number}`;
  const detail = await client.get(path, billDetail);
  if (labelOf(detail) !== label) {
    onOther();
    return null;
  }
  const version = versionOf(detail);
  if (version === detailVersion) {
    const { costEstimates, costEstimatesDropped } = detail;
    return { detail: null, costEstimates, costEstimatesDropped };
  }
  onOther();
  // A list the detail counts as empty is not worth a request.
  return {
    detail,
    version,
    actions:
      detail.actionCount > 0
        ? await client.getAll(`${path}/actions`, billActionsPage)
        : [],
    cosponsors:
      detail.cosponsorCount > 0
        ? await client.getAll(`${path}/cosponsors`, billCosponsorsPage)
        : [],
    summaries:
      detail.summaryCount > 0
        ? await client.getAll(`${path}/summaries`, billSummariesPage)
        : [],
  };
}

async function upsertListed(tx: Tx, listed: BillListItem[]) {
  for (const chunk of inChunks(listed)) {
    await tx
      .insert(billsTable)
      .values(chunk.map((bill) => ({ ...bill, needsDetail: true })))
      .onConflictDoUpdate({
        target: [billsTable.congress, billsTable.type, billsTable.number],
        set: {
          title: sql`excluded.title`,
          originChamber: sql`excluded.origin_chamber`,
          introducedDate: sql`excluded.introduced_date`,
          latestActionDate: sql`excluded.latest_action_date`,
          latestActionText: sql`excluded.latest_action_text`,
          listUpdateDate: sql`excluded.list_update_date`,
          needsDetail: true,
        },
      });
  }
}

/** Finds the row ID of a candidate. Call it after the listed bills are stored. */
async function loadIds(tx: Tx): Promise<(candidate: Candidate) => number> {
  // Every candidate is waiting for its detail at this point.
  const pending = await tx
    .select({
      id: billsTable.id,
      congress: billsTable.congress,
      type: billsTable.type,
      number: billsTable.number,
    })
    .from(billsTable)
    .where(eq(billsTable.needsDetail, true));
  const ids = new Map(pending.map((bill) => [labelOf(bill), bill.id]));
  return ({ label }) => {
    const id = ids.get(label);
    if (id === undefined) throw new Error(`bills: ${label} is not stored`);
    return id;
  };
}

/**
 * Replaces a bill's cost estimates. Nothing in a detail's version shows that an estimate was added,
 * so this also runs for a bill that is otherwise unchanged. A bill with one that could not be read
 * does not count as loaded, so that its page does not call the list complete.
 */
async function storeCostEstimates(
  tx: Tx,
  billId: number,
  { costEstimates, costEstimatesDropped }: CostEstimates,
) {
  await tx
    .delete(billCostEstimates)
    .where(eq(billCostEstimates.billId, billId));
  const rows = costEstimates.map((estimate, position) => ({
    ...estimate,
    billId,
    position,
  }));
  for (const chunk of inChunks(rows)) {
    await tx.insert(billCostEstimates).values(chunk);
  }
  await tx
    .update(billsTable)
    .set({ costEstimatesLoaded: costEstimatesDropped === 0 })
    .where(eq(billsTable.id, billId));
}

/** Stores the estimates of a bill whose detail is otherwise the stored one. */
async function storeUnchanged(tx: Tx, billId: number, bill: UnchangedBill) {
  await storeCostEstimates(tx, billId, bill);
  await tx
    .update(billsTable)
    .set({ needsDetail: false, newerDetailSeen: false, detailFailedAt: null })
    .where(eq(billsTable.id, billId));
}

/** The summary's fields about estimates that could not be read, with the first bills that had one. */
function summarizeDroppedEstimates(fetched: Fetched<Candidate, BillAnswer>[]) {
  const dropped = fetched
    .map(({ record, detail: answer }) => ({
      label: record.label,
      count: (answer.detail ?? answer).costEstimatesDropped,
    }))
    .filter(({ count }) => count > 0);
  return {
    droppedEstimates: dropped.reduce((total, { count }) => total + count, 0),
    droppedEstimateIds: dropped
      .slice(0, maxFailedIds)
      .map(({ label, count }) => `${label}: ${count}`),
  };
}

async function storeBill(
  tx: Tx,
  billId: number,
  { detail, version, actions, cosponsors, summaries }: ChangedBill,
  now: Date,
) {
  const toRow = <Item>(item: Item, position: number) => ({
    ...item,
    billId,
    position,
  });
  await tx.delete(billActions).where(eq(billActions.billId, billId));
  for (const rows of inChunks(actions.map(toRow))) {
    await tx.insert(billActions).values(rows);
  }
  await tx.delete(billCosponsors).where(eq(billCosponsors.billId, billId));
  for (const rows of inChunks(cosponsors.map(toRow))) {
    await tx.insert(billCosponsors).values(rows);
  }
  await tx.delete(billSummaries).where(eq(billSummaries.billId, billId));
  for (const rows of inChunks(summaries.map(toRow))) {
    await tx.insert(billSummaries).values(rows);
  }
  await storeCostEstimates(tx, billId, detail);

  const { type, title, laws } = detail;
  await tx
    .update(billsTable)
    .set({
      // The list gave these too, but the detail is newer and matches the actions.
      title,
      latestActionDate: detail.latestActionDate,
      latestActionText: detail.latestActionText,
      sponsorBioguideId: detail.sponsorBioguideId,
      policyArea: detail.policyArea,
      laws,
      sourceUrl: detail.sourceUrl,
      stage: deriveStage({
        type,
        title,
        actions,
        laws,
        congressEnded: congressEnded(detail.congress, now),
      }),
      ...billMilestones({ type, title, laws, actions }),
      milestonesVersion: MILESTONES_VERSION,
      detailVersion: version,
      needsDetail: false,
      newerDetailSeen: false,
      detailFailedAt: null,
    })
    .where(eq(billsTable.id, billId));
}

/** The stored actions of each bill, newest first. A bill without any has no entry. */
async function loadActions(tx: Tx, billIds: number[]) {
  const actions = await tx
    .select()
    .from(billActions)
    .where(inArray(billActions.billId, billIds))
    .orderBy(asc(billActions.billId), asc(billActions.position));
  return Map.groupBy(actions, ({ billId }) => billId);
}

/**
 * Fills the milestones of the bills whose detail was stored before `MILESTONES_VERSION`, from
 * their stored actions. Each batch is committed on its own, so a run that is killed or
 * reaches the deadline leaves the rest for the next one.
 */
async function fillMilestones({ db, clock, deadline }: SourceContext) {
  let filled = 0;
  while (clock() < deadline) {
    const count = await db.transaction(async (batch) => {
      const outdated = await batch
        .select({
          id: billsTable.id,
          type: billsTable.type,
          title: billsTable.title,
          laws: billsTable.laws,
        })
        .from(billsTable)
        .where(
          and(
            isNotNull(billsTable.detailVersion),
            or(
              isNull(billsTable.milestonesVersion),
              ne(billsTable.milestonesVersion, MILESTONES_VERSION),
            ),
          ),
        )
        .orderBy(asc(billsTable.id))
        .limit(rowsPerStatement)
        // No other run can store new actions between the read and the write below. Skipping
        // a bill that is being written keeps this from waiting past the deadline.
        .for("update", { skipLocked: true });
      const actionsByBill = await loadActions(
        batch,
        outdated.map(({ id }) => id),
      );
      // Most bills have no dates, so one statement for each set of dates is few statements.
      const billsByDates = Map.groupBy(outdated, (bill) =>
        JSON.stringify(
          billMilestones({
            ...bill,
            actions: actionsByBill.get(bill.id) ?? [],
          }),
        ),
      );
      for (const [dates, sameDates] of billsByDates) {
        await batch
          .update(billsTable)
          .set({
            ...(JSON.parse(dates) as ReturnType<typeof billMilestones>),
            milestonesVersion: MILESTONES_VERSION,
          })
          .where(
            inArray(
              billsTable.id,
              sameDates.map(({ id }) => id),
            ),
          );
      }
      return outdated.length;
    });
    filled += count;
    if (count < rowsPerStatement) break;
  }
  // Printed at once, because the run that follows can still fail or be killed.
  if (filled > 0) console.log(`bills milestones filled for ${filled} bills`);
}

/**
 * Whether nothing shows that a bill changed since its detail was stored: no fetch found another
 * detail, and what the list last gave is no newer. The list gives the day of a change and no time,
 * so a later change on the day of the detail shows only in the latest action. Null or false if no
 * detail is stored.
 */
const noChangeSeenSince = and(
  eq(billsTable.newerDetailSeen, false),
  // The version starts with the detail's own update time. See `versionOf`.
  sql`left(${billsTable.listUpdateDate}, 10) <= left(${billsTable.detailVersion}, 10)`,
  sql`(${billsTable.latestActionDate} is null or exists (
    select 1 from ${billActions}
    where ${billActions.billId} = ${billsTable.id}
      and ${billActions.actionDate} = ${billsTable.latestActionDate}
      and ${billActions.text} is not distinct from ${billsTable.latestActionText}
  ))`,
);

/**
 * Works out again the stage of each fetched bill that its Congress left unfinished, so that
 * it becomes "died" even if the API never lists the bill again. That includes a bill that still
 * needs its detail, if nothing has shown a change since the stored one. With a change it keeps
 * its last stage until the detail is stored, and so does every bill of a Congress in `unread`,
 * whose list may have left out a change.
 */
async function closeEndedCongresses(tx: Tx, now: Date, unread: number[]) {
  const ended = coveredCongresses.filter(
    (congress) => congressEnded(congress, now) && !unread.includes(congress),
  );
  const unfinished = await tx
    .select({
      id: billsTable.id,
      type: billsTable.type,
      title: billsTable.title,
      laws: billsTable.laws,
      stage: billsTable.stage,
    })
    .from(billsTable)
    .where(
      and(
        inArray(billsTable.congress, ended),
        // The stored actions have to be all of them. A bill with a change waiting may have
        // passed since, and one that was only listed has no actions yet.
        or(eq(billsTable.needsDetail, false), noChangeSeenSince),
        or(
          isNull(billsTable.stage),
          notInArray(billsTable.stage, stagesThatOutliveCongress),
        ),
      ),
    );
  for (const chunk of inChunks(unfinished)) {
    const actionsByBill = await loadActions(
      tx,
      chunk.map(({ id }) => id),
    );
    const changed = chunk
      .map((bill) => ({
        id: bill.id,
        before: bill.stage,
        stage: deriveStage({
          ...bill,
          actions: actionsByBill.get(bill.id) ?? [],
          congressEnded: true,
        }),
      }))
      .filter(({ before, stage }) => stage !== before);
    for (const [stage, rows] of Map.groupBy(changed, (bill) => bill.stage)) {
      await tx
        .update(billsTable)
        .set({ stage })
        .where(
          inArray(
            billsTable.id,
            rows.map(({ id }) => id),
          ),
        );
    }
  }
}

/** The bills of the covered Congresses, with their actions, cosponsors, and summaries. */
export const bills: Source = {
  id: "bills",
  requestBudget: 6000,
  async run(ctx) {
    const { db, tx, now, since, congress: client } = ctx;
    const budget = client.remaining;

    // Commits its own batches, so it holds no lock once the requests start.
    await fillMilestones(ctx);

    // Fetch everything before the first use of `tx`, so no table is locked while a request
    // is in flight.
    const { listed, shortLists } = await fetchLists(client, now, since);
    const candidates = await findCandidates(db, listed);
    const seenOther: Candidate[] = [];
    const { fetched, failures, stoppedBy } = await fetchDetails(
      ctx,
      candidates,
      minRequestsPerBill,
      (api, candidate) =>
        fetchBill(api, candidate, () => seenOther.push(candidate)),
    );
    const unchanged: Fetched<Candidate, UnchangedBill>[] = [];
    const changed: Fetched<Candidate, ChangedBill>[] = [];
    for (const { record, detail: answer } of fetched) {
      if (answer.detail === null) unchanged.push({ record, detail: answer });
      else changed.push({ record, detail: answer });
    }

    await upsertListed(tx, listed);
    const idOf = await loadIds(tx);
    // Taken back below for each bill that is stored.
    await tx
      .update(billsTable)
      .set({ newerDetailSeen: true })
      .where(inArray(billsTable.id, seenOther.map(idOf)));
    const upToDate = await storeDetails(
      tx,
      unchanged,
      (savepoint, candidate, bill) =>
        storeUnchanged(savepoint, idOf(candidate), bill),
    );
    const { storedCount, rejected } = await storeDetails(
      tx,
      changed,
      (savepoint, candidate, bill) =>
        storeBill(savepoint, idOf(candidate), bill, now),
    );
    failures.push(...upToDate.rejected, ...rejected);
    await tx
      .update(billsTable)
      .set({ detailFailedAt: now })
      .where(
        inArray(
          billsTable.id,
          failures.map(({ record }) => idOf(record)),
        ),
      );
    const failureSummary = summarizeFailures(
      "bills",
      failures,
      storedCount + upToDate.storedCount,
    );
    await closeEndedCongresses(
      tx,
      now,
      shortLists.map(({ congress }) => congress),
    );

    return endRun("bills", shortLists, {
      listed: listed.length,
      fetched: storedCount,
      unchanged: upToDate.storedCount,
      ...failureSummary,
      ...summarizeDroppedEstimates(fetched),
      pending: await tx.$count(billsTable, eq(billsTable.needsDetail, true)),
      requests: budget - client.remaining,
      stoppedBy,
    });
  },
};
