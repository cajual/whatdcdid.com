import { and, asc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import type { CongressClient } from "../../congress/client";
import { congressStarted, coveredCongresses } from "../../congress/congresses";
import {
  NOMINATION_RULES_VERSION,
  nominationOutcome,
} from "../../congress/nomination-outcome";
import {
  type NominationAction,
  type NominationDetail,
  type NominationKey,
  type NominationListItem,
  type NominationPosition,
  nominationActionsPage,
  nominationCitation,
  nominationDetail,
  nominationListPage,
  nominationPath,
} from "../../congress/nominations";
import {
  nominationActions,
  nominationPositions,
  nominations as nominationsTable,
} from "../../db/schema";
import {
  compareFailedAt,
  compareText,
  type DetailRecord,
  fetchDetails,
  storeDetails,
  summarizeFailures,
} from "../details";
import type { Source, Tx } from "../types";

// The list, the rules, and the limits are in docs/wiki/integration-nominations.md.

// The most the API gives in one page.
const pageSize = "250";
// The detail and the actions, which fit on one page.
const requestsPerNomination = 2;
// Postgres takes at most 65,535 values in one statement.
const rowsPerStatement = 1000;

/** A listed nomination. `item` is null if a field that every nomination needs is malformed. */
type Entry = {
  key: NominationKey & { updateDate: string };
  item: NominationListItem | null;
};

type Stored = typeof nominationsTable.$inferSelect;

type Candidate = NominationKey & DetailRecord & { listUpdateDate: string };

/** `actions` is null for a list of people, whose actions are not loaded. */
type Answer = { detail: NominationDetail; actions: NominationAction[] | null };

/** The nomination's name in summaries, such as "119 PN937-3", which also serves as a map key. */
function labelOf(nomination: NominationKey): string {
  return `${nomination.congress} ${nominationCitation(nomination)}`;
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
      { limit: pageSize, ...params },
    );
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

  const first = await fetchPage({});
  let page = first;
  let until: string | undefined;
  while (page.entries.length < page.count) {
    const oldest = page.entries.at(-1)?.key.updateDate;
    if (oldest === undefined || oldest === until) {
      throw new Error(
        `nominations: a page of the list of ${congress} does not reach past ${until ?? "its start"}`,
      );
    }
    until = oldest;
    page = await fetchPage({ toDateTime: until });
  }
  const newest = first.entries[0]?.key.updateDate;
  if (until !== undefined && newest !== undefined) {
    // A nomination that changed in the meantime has left the pages that came after.
    await fetchPage({ fromDateTime: newest });
  }
  // A succeeded run makes the pages look up to date, so a list with a gap must fail.
  if (entries.size < first.count) {
    throw new Error(
      `nominations: the list of ${congress} has ${entries.size} of its ${first.count} nominations`,
    );
  }
  return entries;
}

/** The row to store. A malformed field keeps the value stored before. */
function toRow(item: NominationListItem, before: Stored | undefined) {
  const { organization, description, latestAction, ...fields } = item;
  return {
    ...fields,
    organization:
      organization === undefined
        ? (before?.organization ?? null)
        : organization,
    description:
      description === undefined ? (before?.description ?? null) : description,
    ...(latestAction === undefined
      ? {
          latestActionOn: before?.latestActionOn ?? null,
          latestActionText: before?.latestActionText ?? null,
        }
      : {
          latestActionOn: latestAction?.actionDate ?? null,
          latestActionText: latestAction?.text ?? null,
        }),
    // The list has all that is stored about a military nomination.
    needsDetail:
      !item.isMilitary &&
      (!before ||
        before.needsDetail ||
        before.listUpdateDate !== item.listUpdateDate),
  };
}

type Row = ReturnType<typeof toRow>;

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

/** The detail and the actions, or null if they are not those of the listed nomination. */
async function fetchNomination(
  client: CongressClient,
  candidate: Candidate,
): Promise<Answer | null> {
  const path = nominationPath(candidate);
  const detail = await client.get(path, nominationDetail);
  // An answer older than the list would be stored as up to date, and never be asked for again.
  if (
    labelOf(detail) !== labelOf(candidate) ||
    detail.updateDate < candidate.listUpdateDate
  ) {
    return null;
  }
  if (detail.isList) return { detail, actions: null };
  const { actions, count } = await client.get(
    `${path}/actions`,
    nominationActionsPage,
    { limit: pageSize },
  );
  // With an action missing, or none at all, a nomination could wrongly look unfinished.
  if (actions.length === 0 || actions.length !== count) return null;
  return { detail, actions };
}

/** Replaces the posts. A malformed field keeps the value stored for the post before. */
async function storePositions(
  tx: Tx,
  nominationId: number,
  positions: NominationPosition[],
) {
  const own = eq(nominationPositions.nominationId, nominationId);
  const stored = new Map(
    (await tx.select().from(nominationPositions).where(own)).map((row) => [
      row.ordinal,
      row,
    ]),
  );
  await tx.delete(nominationPositions).where(own);
  if (positions.length === 0) return;
  await tx.insert(nominationPositions).values(
    positions.map((position) => {
      const before = stored.get(position.ordinal);
      const keep = <T>(value: T | undefined, old: T | undefined) =>
        value === undefined ? old : value;
      return {
        nominationId,
        ordinal: position.ordinal,
        positionTitle: keep(position.positionTitle, before?.positionTitle),
        organization: keep(position.organization, before?.organization),
        introText: keep(position.introText, before?.introText),
        nomineeCount: keep(position.nomineeCount, before?.nomineeCount),
      };
    }),
  );
}

async function storeNomination(
  tx: Tx,
  nominationId: number,
  { detail, actions }: Answer,
) {
  await storePositions(tx, nominationId, detail.positions);
  await tx
    .delete(nominationActions)
    .where(eq(nominationActions.nominationId, nominationId));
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
      .map(({ congress, number, partNumber, listUpdateDate }): Candidate => {
        const label = labelOf({ congress, number, partNumber });
        const failedAt = stored.get(label)?.detailFailedAt ?? null;
        return {
          congress,
          number,
          partNumber,
          listUpdateDate,
          label,
          failedAt,
        };
      })
      // The newest change first, and those that failed before after all others.
      .sort(
        (a, b) =>
          compareFailedAt(a, b) ||
          compareText(b.listUpdateDate, a.listUpdateDate) ||
          b.congress - a.congress ||
          b.number - a.number ||
          b.partNumber - a.partNumber,
      );
    const { fetched, failures, stoppedBy } = await fetchDetails(
      ctx,
      candidates,
      requestsPerNomination,
      fetchNomination,
    );

    await upsertListed(
      tx,
      rows.filter((row) => {
        const before = stored.get(labelOf(row));
        return (
          !before ||
          listColumns.some((column) => before[column] !== row[column])
        );
      }),
    );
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
        storeNomination(savepoint, idOf(candidate), answer),
    );
    failures.push(...rejected);
    await tx
      .update(nominationsTable)
      .set({ detailFailedAt: now })
      .where(
        inArray(
          nominationsTable.id,
          failures.map(({ record }) => idOf(record)),
        ),
      );
    const failureSummary = summarizeFailures(
      "nominations",
      failures,
      storedCount,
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
    const split = unlisted.filter(
      ({ congress, number, partNumber }) =>
        partNumber === 0 && listedParts.has(`${congress} ${number}`),
    );
    return {
      listed: listed.size,
      military: items.filter(({ isMilitary }) => isMilitary).length,
      fetched: storedCount,
      ...failureSummary,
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
      split: split.length,
      unlisted: unlisted.length - split.length,
      requests: budget - client.remaining,
      stoppedBy,
    };
  },
};
