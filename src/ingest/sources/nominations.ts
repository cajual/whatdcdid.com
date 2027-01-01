import {
  and,
  asc,
  count,
  eq,
  gte,
  inArray,
  isNotNull,
  ne,
  sql,
} from "drizzle-orm";
import { CongressApiError, type CongressClient } from "../../congress/client";
import { congressStarted, coveredCongresses } from "../../congress/congresses";
import {
  hasUnknownActionAfterOutcome,
  NOMINATION_RULES_VERSION,
  nominationOutcome,
  noOutcome,
  readsLikeOutcome,
} from "../../congress/nomination-outcome";
import {
  type NominationAction,
  type NominationDetail,
  type NominationKey,
  type NominationListItem,
  nominationActionsPage,
  nominationCitation,
  nominationDetail,
  nominationListPage,
  nominationPath,
} from "../../congress/nominations";
import { outcomeIsCurrent } from "../../db/nominations";
import {
  nominationActions,
  nominationPositions,
  nominations as nominationsTable,
} from "../../db/schema";
import {
  compareFailedAt,
  compareText,
  type DetailRecord,
  type Failure,
  type Fetched,
  fetchDetails,
  nameFailures,
  storeDetails,
  summarizeFailures,
} from "../details";
import type { Source, Tx } from "../types";

// The list, the rules, and the limits are in docs/wiki/integration-nominations.md.

// The most the API gives in one page.
const pageSize = 250;
// For reading actions again, so that the pages end elsewhere.
const otherPageSize = 200;
// How often the nominations of one second are read by offset before the run fails.
const maxReadsOfSecond = 5;
// The detail and the actions. No nomination that we saw has more actions than a page.
const requestsPerNomination = 2;
// Postgres takes at most 65,535 values in one statement.
const rowsPerStatement = 1000;
const maxUnlistedIds = 10;

/** A listed nomination. `item` is null if a field that every nomination needs is malformed. */
type Entry = {
  key: NominationKey & { updateDate: string };
  item: NominationListItem | null;
};

type Stored = typeof nominationsTable.$inferSelect;

type Candidate = NominationKey &
  DetailRecord &
  Pick<Row, "listUpdateDate" | "latestActionOn" | "latestActionText"> & {
    storedActions: number;
    hasNewLatestAction: boolean;
  };

/** `actions` is null for a list of people, whose actions are not loaded. */
type Answer = { detail: NominationDetail; actions: NominationAction[] | null };

/** The answer has not caught up with the list. The reason is stored in the summary. */
type Lagging = {
  lagging:
    | "no actions"
    | "other number of actions"
    | "an action on two pages"
    | "without the latest action";
};

/** The nomination's name in summaries, such as "119 PN937-3", which also serves as a map key. */
function labelOf(nomination: NominationKey): string {
  return `${nomination.congress} ${nominationCitation(nomination)}`;
}

function compareKey(a: NominationKey, b: NominationKey): number {
  return (
    a.congress - b.congress ||
    a.number - b.number ||
    a.partNumber - b.partNumber
  );
}

function secondBefore(time: string): string {
  return new Date(Date.parse(time) - 1000).toISOString().replace(".000Z", "Z");
}

/**
 * Every nomination of a Congress, each once. Each request asks for the nominations updated up to
 * the time at which the page before it ended. Paging by offset loses some: the API puts
 * nominations with one update time in an order that differs from page to page.
 */
async function fetchList(
  client: CongressClient,
  congress: number,
): Promise<Map<string, Entry>> {
  const entries = new Map<string, Entry>();
  const fetchPage = async (params: Record<string, string>) => {
    const page = await client.get(
      `/nomination/${congress}`,
      nominationListPage,
      { limit: String(pageSize), ...params },
    );
    const labels = new Set(page.entries.map(({ key }) => labelOf(key)));
    if (labels.size < page.entries.length) {
      // Whether a page holds all it counts could then not be told.
      throw new Error(
        `nominations: a page of the list of ${congress} has a nomination twice`,
      );
    }
    let previous: string | null = null;
    for (const entry of page.entries) {
      const updated = entry.key.updateDate;
      if (
        entry.key.congress !== congress ||
        (previous !== null && updated > previous)
      ) {
        // The next request relies on both.
        throw new Error(
          `nominations: the list of ${congress} is out of order or has another Congress at ${labelOf(entry.key)}`,
        );
      }
      previous = updated;
      const label = labelOf(entry.key);
      const known = entries.get(label);
      if (!known || known.key.updateDate <= updated) {
        entries.set(label, entry);
      }
    }
    return page;
  };

  /**
   * Reads the nominations of one second by offset, for when a page does not hold them. That can
   * lose some, and others with another size of the pages, so it goes on until all were seen.
   */
  const fetchSecond = async (second: string) => {
    const seen = new Set<string>();
    let count = 0;
    for (let attempt = 0; attempt < maxReadsOfSecond; attempt++) {
      let offset = 0;
      let page: Awaited<ReturnType<typeof fetchPage>>;
      do {
        page = await fetchPage({
          limit: String(pageSize - 25 * attempt),
          fromDateTime: second,
          toDateTime: second,
          offset: String(offset),
        });
        if (page.count !== count) {
          // One that was seen has changed and left, and would make up for one that was not.
          seen.clear();
          count = page.count;
        }
        for (const { key } of page.entries) seen.add(labelOf(key));
        offset += page.entries.length;
      } while (page.entries.length > 0 && offset < page.count);
      if (seen.size >= count) return;
    }
    throw new Error(
      `nominations: the list of ${congress} gave ${seen.size} of the ${count} nominations of ${second}`,
    );
  };

  /** Reads all there is, from a time on if one is given, and returns its first page. */
  const fetchFrom = async (from?: string) => {
    const since: Record<string, string> =
      from === undefined ? {} : { fromDateTime: from };
    const first = await fetchPage(since);
    let page = first;
    let until: string | undefined;
    while (page.entries.length < page.count) {
      const oldest = page.entries.at(-1)?.key.updateDate;
      if (oldest === undefined) {
        throw new Error(
          `nominations: a page of the list of ${congress} is empty, and counts ${page.count}`,
        );
      }
      if (oldest === until) {
        // The whole page is of one second, which has more.
        await fetchSecond(until);
        until = secondBefore(until);
        if (from !== undefined && until < from) break;
      } else {
        until = oldest;
      }
      page = await fetchPage({ ...since, toDateTime: until });
    }
    return first;
  };

  let first: Awaited<ReturnType<typeof fetchFrom>>;
  try {
    first = await fetchFrom();
  } catch (error) {
    // The API gives an empty list for a Congress without nominations. In case it ever says so
    // in the other way, as it does for votes:
    const isMissing = error instanceof CongressApiError && error.status === 404;
    if (isMissing && entries.size === 0) return entries;
    throw error;
  }
  // A nomination that changes between two pages has left those that come after. So what changed
  // is read as well, until that takes only one page or is what it was before. New ones could
  // hide such a gap from the check below.
  let latest = first;
  let from: string | undefined;
  while (latest.entries.length < latest.count) {
    const newest = latest.entries[0]?.key.updateDate;
    const next = await fetchFrom(newest);
    const isSame =
      newest === from &&
      next.entries[0]?.key.updateDate === newest &&
      next.count === latest.count;
    if (isSame) break;
    from = newest;
    latest = next;
  }
  // A succeeded run makes the pages look up to date, so a list with a gap must fail.
  if (entries.size < first.count) {
    throw new Error(
      `nominations: the list of ${congress} has ${entries.size} of its ${first.count} nominations`,
    );
  }
  return entries;
}

function hasNewLatestAction(
  latest: Pick<Stored, "latestActionOn" | "latestActionText">,
  before: Stored | undefined,
): boolean {
  return (
    before?.latestActionOn !== latest.latestActionOn ||
    before.latestActionText !== latest.latestActionText
  );
}

/** The row to store. A malformed field keeps the value stored before. */
function toRow(item: NominationListItem, before: Stored | undefined) {
  const { organization, description, latestAction, ...fields } = item;
  const latest =
    latestAction === undefined
      ? {
          latestActionOn: before?.latestActionOn ?? null,
          latestActionText: before?.latestActionText ?? null,
        }
      : {
          latestActionOn: latestAction?.actionDate ?? null,
          latestActionText: latestAction?.text ?? null,
        };
  return {
    ...fields,
    ...latest,
    organization:
      organization === undefined
        ? (before?.organization ?? null)
        : organization,
    description:
      description === undefined ? (before?.description ?? null) : description,
    // The list has all that is stored about a military nomination.
    needsDetail:
      !item.isMilitary &&
      (!before ||
        before.needsDetail ||
        before.isMilitary ||
        before.listUpdateDate !== item.listUpdateDate ||
        // Nobody has shown that the update time moves with every action.
        hasNewLatestAction(latest, before)),
  };
}

type Row = ReturnType<typeof toRow>;

/**
 * Keeps the stored latest action in place of a new one without words, until the detail is stored.
 * Otherwise the next run could not tell that it is new, and would take a stale detail.
 */
function holdLatestAction(row: Row, before: Stored | undefined): Row {
  const isHeld =
    before &&
    row.needsDetail &&
    row.latestActionOn !== null &&
    row.latestActionText === null;
  if (!isHeld) return row;
  const { latestActionOn, latestActionText } = before;
  return { ...row, latestActionOn, latestActionText };
}

const listColumns = [
  "citation",
  "isMilitary",
  "organization",
  "description",
  "receivedOn",
  "latestActionOn",
  "latestActionText",
  "listUpdateDate",
  "needsDetail",
] as const satisfies (keyof Row)[];

async function upsertListed(tx: Tx, rows: Row[]) {
  for (let start = 0; start < rows.length; start += rowsPerStatement) {
    await tx
      .insert(nominationsTable)
      .values(rows.slice(start, start + rowsPerStatement))
      .onConflictDoUpdate({
        target: [
          nominationsTable.congress,
          nominationsTable.number,
          nominationsTable.partNumber,
        ],
        set: Object.fromEntries(
          listColumns.map((column) => [
            column,
            sql`excluded.${sql.identifier(nominationsTable[column].name)}`,
          ]),
        ),
      });
  }
}

/** All actions, and whether a page has one that an earlier page had. */
async function fetchActions(
  client: CongressClient,
  path: string,
  limit: number,
) {
  const actions: NominationAction[] = [];
  const earlier = new Set<string>();
  let isRepeated = false;
  while (true) {
    const page = await client.get(`${path}/actions`, nominationActionsPage, {
      limit: String(limit),
      ...(actions.length > 0 && { offset: String(actions.length) }),
    });
    const own = page.actions.map((action) => JSON.stringify(action));
    isRepeated ||= own.some((action) => earlier.has(action));
    for (const action of own) earlier.add(action);
    actions.push(...page.actions);
    if (page.actions.length < limit || actions.length >= page.count) {
      return { actions, count: page.count, isRepeated };
    }
  }
}

/** Whether both have each action as often, in whatever order. */
function hasSameActions(a: NominationAction[], b: NominationAction[]): boolean {
  const [one, other] = [a, b].map((actions) =>
    actions.map((action) => JSON.stringify(action)).sort(),
  );
  return JSON.stringify(one) === JSON.stringify(other);
}

/** The detail and the actions, or null if they are about another nomination. */
async function fetchNomination(
  client: CongressClient,
  candidate: Candidate,
): Promise<Answer | Lagging | null> {
  const path = nominationPath(candidate);
  const detail = await client.get(path, nominationDetail);
  if (labelOf(detail) !== labelOf(candidate)) return null;
  if (detail.isList) return { detail, actions: null };
  const { actions, count, isRepeated } = await fetchActions(
    client,
    path,
    pageSize,
  );
  if (isRepeated) {
    // Either the offset gave one action twice and lost another, or two actions are equal. Pages
    // of another size end elsewhere, so they have the same actions only if nothing is lost.
    const again = await fetchActions(client, path, otherPageSize);
    if (!hasSameActions(actions, again.actions)) {
      return { lagging: "an action on two pages" };
    }
  }
  // With an action missing, or none at all, a nomination could wrongly look unfinished.
  if (actions.length === 0) return { lagging: "no actions" };
  if (actions.length !== count || actions.length !== detail.actionCount) {
    return { lagging: "other number of actions" };
  }
  // The detail's update time does not tell: after a bulk update it can stay behind for good.
  const {
    latestActionOn,
    latestActionText,
    storedActions,
    hasNewLatestAction,
  } = candidate;
  const hasLatest =
    latestActionText === null
      ? // Any action of that day could be an earlier one, so news must come with one more.
        actions.length >= storedActions + (hasNewLatestAction ? 1 : 0) &&
        actions.every(({ actedOn }) => actedOn <= (latestActionOn ?? "")) &&
        actions.some(({ actedOn }) => actedOn === latestActionOn)
      : actions.some(
          ({ actedOn, text }) =>
            actedOn === latestActionOn && text === latestActionText,
        );
  if (latestActionOn !== null && !hasLatest) {
    return { lagging: "without the latest action" };
  }
  return { detail, actions };
}

/** Removes the posts and the actions. */
async function clearDetails(tx: Tx, nominationIds: number[]) {
  await tx
    .delete(nominationPositions)
    .where(inArray(nominationPositions.nominationId, nominationIds));
  await tx
    .delete(nominationActions)
    .where(inArray(nominationActions.nominationId, nominationIds));
}

async function storeNomination(
  tx: Tx,
  nominationId: number,
  { latestActionOn, latestActionText }: Candidate,
  { detail, actions }: Answer,
) {
  await clearDetails(tx, [nominationId]);
  if (detail.positions.length > 0) {
    // A malformed field becomes null. The stored post with the same ordinal can be another one,
    // so its value must not stay.
    await tx
      .insert(nominationPositions)
      .values(
        detail.positions.map((position) => ({ ...position, nominationId })),
      );
  }
  if (actions) {
    await tx.insert(nominationActions).values(
      actions.map((action, position) => ({
        ...action,
        nominationId,
        position,
      })),
    );
  }
  await tx
    .update(nominationsTable)
    .set({
      // It can have been held back until now.
      latestActionOn,
      latestActionText,
      isList: detail.isList,
      ...nominationOutcome(detail.congress, actions ?? []),
      rulesVersion: actions ? NOMINATION_RULES_VERSION : null,
      needsDetail: false,
      detailFailedAt: null,
    })
    .where(eq(nominationsTable.id, nominationId));
}

/** Reads the outcome again, from the stored actions, where older rules chose it. */
async function applyNewRules(tx: Tx) {
  const outdated = await tx
    .select({ id: nominationsTable.id, congress: nominationsTable.congress })
    .from(nominationsTable)
    .where(
      and(
        isNotNull(nominationsTable.rulesVersion),
        ne(nominationsTable.rulesVersion, NOMINATION_RULES_VERSION),
      ),
    );
  for (const { id, congress } of outdated) {
    const actions = await tx
      .select()
      .from(nominationActions)
      .where(eq(nominationActions.nominationId, id))
      .orderBy(asc(nominationActions.position));
    await tx
      .update(nominationsTable)
      .set({
        ...nominationOutcome(congress, actions),
        rulesVersion: NOMINATION_RULES_VERSION,
      })
      .where(eq(nominationsTable.id, id));
  }
}

/** A nomination that was civilian can have become military, and then has no outcome. */
async function clearMilitary(tx: Tx, rows: Row[], stored: Map<string, Stored>) {
  const ids = rows.flatMap((row) => {
    const before = stored.get(labelOf(row));
    return row.isMilitary && before && !before.isMilitary ? before.id : [];
  });
  if (ids.length === 0) return;
  await clearDetails(tx, ids);
  await tx
    .update(nominationsTable)
    .set({
      ...noOutcome,
      isList: null,
      rulesVersion: null,
      detailFailedAt: null,
    })
    .where(inArray(nominationsTable.id, ids));
}

/** Counts the listed nominations whose outcome is current, and those it may be wrong for. */
async function countOutcomes(tx: Tx, listed: Map<string, Entry>) {
  const current = (
    await tx.select().from(nominationsTable).where(outcomeIsCurrent)
  ).filter((row) => listed.has(labelOf(row)));
  const latestActions = await tx
    .select({
      nominationId: nominationActions.nominationId,
      actionCode: nominationActions.actionCode,
      actedOn: nominationActions.actedOn,
    })
    .from(nominationActions)
    .innerJoin(
      nominationsTable,
      eq(nominationsTable.id, nominationActions.nominationId),
    )
    .where(
      and(
        outcomeIsCurrent,
        gte(nominationActions.actedOn, nominationsTable.outcomeOn),
      ),
    )
    .orderBy(
      asc(nominationActions.nominationId),
      asc(nominationActions.position),
    );
  const byNomination = Map.groupBy(
    latestActions,
    ({ nominationId }) => nominationId,
  );
  return {
    outcomesRead: current.length,
    unknownAfterOutcome: current.filter(({ id }) =>
      hasUnknownActionAfterOutcome(byNomination.get(id) ?? []),
    ).length,
    outcomeOnlyInText: current.filter(
      ({ outcome, latestActionText }) =>
        outcome === null && readsLikeOutcome(latestActionText),
    ).length,
  };
}

/**
 * The nominations of the covered Congresses. The list gives every one in each run. The detail and
 * the actions are loaded for the civilian ones, over as many runs as they take, and the actions
 * only for those that do not name a list of people.
 */
export const nominations: Source = {
  id: "nominations",
  requestBudget: 500,
  async run(ctx) {
    const { db, tx, now, congress: client } = ctx;
    const budget = client.remaining;
    const congresses = coveredCongresses.filter((congress) =>
      congressStarted(congress, now),
    );

    // Fetch everything before the first use of `tx`, so no table is locked while a request
    // is in flight.
    const stored = new Map(
      (
        await db
          .select()
          .from(nominationsTable)
          .where(inArray(nominationsTable.congress, congresses))
      ).map((row) => [labelOf(row), row]),
    );
    const actionCounts = new Map(
      (
        await db
          .select({ id: nominationActions.nominationId, actions: count() })
          .from(nominationActions)
          .groupBy(nominationActions.nominationId)
      ).map(({ id, actions }) => [id, actions]),
    );
    const listed = new Map<string, Entry>();
    for (const congress of congresses) {
      const entries = await fetchList(client, congress);
      if (
        entries.size === 0 &&
        stored.values().some((row) => row.congress === congress)
      ) {
        throw new Error(
          `nominations: the list of ${congress} is empty, and some are stored`,
        );
      }
      for (const [label, entry] of entries) listed.set(label, entry);
    }
    // A Congress that has just begun can have none, but not every Congress.
    if (listed.size === 0) throw new Error("nominations: the list is empty");

    const items = [...listed.values()].flatMap(({ item }) => item ?? []);
    if (items.length === 0) {
      throw new Error(
        `nominations: none of the ${listed.size} listed nominations could be read`,
      );
    }
    const rows = items.map((item) => toRow(item, stored.get(labelOf(item))));
    const candidates = rows
      .filter(({ needsDetail }) => needsDetail)
      .map((row): Candidate => {
        const label = labelOf(row);
        const before = stored.get(label);
        return {
          ...row,
          label,
          failedAt: before?.detailFailedAt ?? null,
          storedActions: (before && actionCounts.get(before.id)) ?? 0,
          hasNewLatestAction: hasNewLatestAction(row, before),
        };
      })
      // The oldest change first, so that newer ones cannot hold it up, and those that failed or
      // lagged before after all others.
      .sort(
        (a, b) =>
          compareFailedAt(a, b) ||
          compareText(a.listUpdateDate, b.listUpdateDate) ||
          compareKey(a, b),
      );
    const {
      fetched: answers,
      failures,
      stoppedBy,
    } = await fetchDetails(
      ctx,
      candidates,
      requestsPerNomination,
      fetchNomination,
    );
    // After a bulk update most details can lag. As failures they would fail the run, which
    // takes back the list, and every run after it.
    const fetched: Fetched<Candidate, Answer>[] = [];
    const lagging: Failure<Candidate>[] = [];
    for (const { record, detail } of answers) {
      if ("lagging" in detail) lagging.push({ record, reason: detail.lagging });
      else fetched.push({ record, detail });
    }

    await upsertListed(
      tx,
      rows.flatMap((listedRow) => {
        const before = stored.get(labelOf(listedRow));
        const row = holdLatestAction(listedRow, before);
        const isChanged =
          !before ||
          listColumns.some((column) => before[column] !== row[column]);
        return isChanged ? row : [];
      }),
    );
    await clearMilitary(tx, rows, stored);
    const pending = await tx
      .select()
      .from(nominationsTable)
      .where(eq(nominationsTable.needsDetail, true));
    const ids = new Map(pending.map((row) => [labelOf(row), row.id]));
    const idOf = ({ label }: Candidate) => {
      const id = ids.get(label);
      if (id === undefined) {
        throw new Error(`nominations: ${label} is not stored`);
      }
      return id;
    };
    const { storedCount, rejected } = await storeDetails(
      tx,
      fetched,
      (savepoint, candidate, answer) =>
        storeNomination(savepoint, idOf(candidate), candidate, answer),
    );
    failures.push(...rejected);
    // Lagging ones are marked too, so that they cannot hold up the others in the next run.
    await tx
      .update(nominationsTable)
      .set({ detailFailedAt: now })
      .where(
        inArray(
          nominationsTable.id,
          [...failures, ...lagging].map(({ record }) => idOf(record)),
        ),
      );
    const failureSummary = summarizeFailures(
      "nominations",
      failures,
      // A detail that lags was answered without a fault.
      storedCount + lagging.length,
    );
    await applyNewRules(tx);

    const unlisted = [...stored]
      .filter(([label]) => !listed.has(label))
      .map(([, row]) => row);
    // The list has the parts in place of a nomination that was split, and pages leave it out.
    const listedParts = new Set(
      [...listed.values()].flatMap(({ key }) =>
        key.partNumber > 0 ? `${key.congress} ${key.number}` : [],
      ),
    );
    const isSplit = ({ congress, number, partNumber }: NominationKey) =>
      partNumber === 0 && listedParts.has(`${congress} ${number}`);
    const vanished = unlisted.filter((row) => !isSplit(row)).sort(compareKey);
    return {
      listed: listed.size,
      military: items.filter(({ isMilitary }) => isMilitary).length,
      fetched: storedCount,
      ...failureSummary,
      lagging: lagging.length,
      laggingIds: nameFailures(lagging),
      // One that is no longer listed is not asked for again, so it is not waiting.
      pending:
        pending.filter((row) => listed.has(labelOf(row))).length - storedCount,
      rejected: listed.size - items.length,
      malformedOrganizations: items.filter(
        ({ organization }) => organization === undefined,
      ).length,
      malformedDescriptions: items.filter(
        ({ description }) => description === undefined,
      ).length,
      malformedLatestActions: items.filter(
        ({ latestAction }) => latestAction === undefined,
      ).length,
      malformedPositionFields: fetched
        .flatMap(({ detail: { detail } }) => detail.positions)
        .flatMap((position) => Object.values(position))
        .filter((value) => value === undefined).length,
      ...(await countOutcomes(tx, listed)),
      split: unlisted.length - vanished.length,
      unlisted: vanished.length,
      unlistedIds: vanished.slice(0, maxUnlistedIds).map(labelOf),
      requests: budget - client.remaining,
      stoppedBy,
    };
  },
};
