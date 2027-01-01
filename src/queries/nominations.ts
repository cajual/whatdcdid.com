import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  notExists,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { knownActionCodes } from "../congress/nomination-outcome";
import type { Db } from "../db/client";
import {
  ingestRuns,
  type NominationOutcome,
  nominationActions,
  nominationPositions,
  nominations,
  votes,
} from "../db/schema";
import { PAGE_SIZE, type Page } from "./bill-rows";
import { clampPage, isFilter, isStorable } from "./bounds";
import { inSnapshot } from "./snapshot";

// The rules are in docs/wiki/nominations-page.md.

/**
 * What a page says became of a civilian nomination. Each is in exactly one state. `list` names a
 * list of people, whose actions are not loaded, and `waiting` was never loaded in full.
 */
export const nominationStates = [
  "confirmed",
  "rejected",
  "withdrawn",
  "returned",
  "no-final-action",
  "list",
  "waiting",
] as const satisfies (
  | NominationOutcome
  | "no-final-action"
  | "list"
  | "waiting"
)[];

export type NominationState = (typeof nominationStates)[number];

export interface NominationFilters {
  congress: number;
  state?: NominationState | undefined;
  /** As Congress.gov writes it. */
  organization?: string | undefined;
}

export interface NominationPost {
  positionTitle: string | null;
  introText: string | null;
  nomineeCount: number | null;
}

export interface NominationRow {
  citation: string;
  organization: string | null;
  description: string | null;
  receivedOn: string;
  latestActionOn: string | null;
  latestActionText: string | null;
  state: NominationState;
  outcomeOn: string | null;
  /** The roll call that decided it, and whether this site has that vote. */
  vote: { session: number; number: number; isStored: boolean } | null;
  /** Whether a change waits to be loaded that the state does not show yet. */
  updateWaiting: boolean;
  posts: NominationPost[];
}

/** Why the numbers may be off, from the last successful run. */
export interface NominationGaps {
  rejected: number;
  malformedOrganizations: number;
  unlisted: number;
}

export interface NominationsPage {
  /** Civilian nominations in each state that has any, whatever the filter on the state. */
  stateCounts: { state: NominationState; count: number }[];
  /** All of the Congress, whatever the filters. */
  civilian: number;
  military: number;
  /** Those that have civilian nominations, by name. */
  organizations: string[];
  /** Civilian nominations without an organization, which no organization's list has. */
  withoutOrganization: number;
  /** Civilian nominations in `stateCounts` whose state may be out of date. */
  updatesWaiting: number;
  /** Those without an outcome that have an action of a kind the rules do not know. */
  unknownActions: number;
  list: Page<NominationRow>;
  updated: Date | null;
  gaps: NominationGaps;
}

const state = sql<NominationState>`case
  when ${nominations.rulesVersion} is not null then coalesce(${nominations.outcome}, 'no-final-action')
  when ${nominations.isList} then 'list'
  else 'waiting' end`;

/** A nomination that the Senate split stays stored, and its parts stand for it. */
function current(db: Db, congress: number): SQL | undefined {
  const part = alias(nominations, "part");
  return and(
    eq(nominations.congress, congress),
    sql`(${nominations.partNumber} > 0 or ${notExists(
      db
        .select({ one: sql`1` })
        .from(part)
        .where(
          and(
            eq(part.congress, nominations.congress),
            eq(part.number, nominations.number),
            sql`${part.partNumber} > 0`,
          ),
        ),
    )})`,
  );
}

async function freshness(
  db: Db,
): Promise<{ updated: Date | null; gaps: NominationGaps }> {
  const [run] = await db
    .select({ finishedAt: ingestRuns.finishedAt, summary: ingestRuns.summary })
    .from(ingestRuns)
    .where(
      and(
        eq(ingestRuns.source, "nominations"),
        eq(ingestRuns.status, "succeeded"),
        isNotNull(ingestRuns.finishedAt),
      ),
    )
    .orderBy(desc(ingestRuns.finishedAt))
    .limit(1);
  const field = (name: string) =>
    Number((run?.summary as Record<string, unknown> | null)?.[name] ?? 0);
  return {
    updated: run?.finishedAt ?? null,
    gaps: {
      rejected: field("rejected"),
      malformedOrganizations: field("malformedOrganizations"),
      unlisted: field("unlisted"),
    },
  };
}

/** What the page of nominations shows, in one snapshot. */
export function nominationsPage(
  db: Db,
  filters: NominationFilters & { page: number },
): Promise<NominationsPage> {
  const { congress, state: only, organization } = filters;
  return inSnapshot(db, async (snapshot) => {
    const page = clampPage(filters.page);
    const inCongress = isStorable(congress)
      ? current(snapshot, congress)
      : sql`false`;
    const hasUnknownAction = sql`exists (${snapshot
      .select({ one: sql`1` })
      .from(nominationActions)
      .where(
        and(
          eq(nominationActions.nominationId, nominations.id),
          sql`(${isNull(nominationActions.actionCode)} or not ${inArray(nominationActions.actionCode, [...knownActionCodes])})`,
        ),
      )})`;
    const groups = await snapshot
      .select({
        isMilitary: nominations.isMilitary,
        organization: nominations.organization,
        state,
        count: count(),
        updatesWaiting: sql<number>`(count(*) filter (where ${nominations.needsDetail} and ${state} <> 'waiting'))::int`,
        unknownActions: sql<number>`(count(*) filter (where ${state} = 'no-final-action' and ${hasUnknownAction}))::int`,
      })
      .from(nominations)
      .where(inCongress)
      .groupBy(nominations.isMilitary, nominations.organization, state);
    const sum = (
      some: typeof groups,
      field: "count" | "updatesWaiting" | "unknownActions" = "count",
    ) => some.reduce((total, group) => total + group[field], 0);

    const civilian = groups.filter(({ isMilitary }) => !isMilitary);
    const ofOrganization = civilian.filter(
      (group) =>
        organization === undefined || group.organization === organization,
    );
    const stateCounts = nominationStates
      .map((value) => ({
        state: value,
        count: sum(ofOrganization.filter((group) => group.state === value)),
      }))
      .filter((counted) => counted.count > 0);
    const total = isFilter(only, nominationStates)
      ? stateCounts
          .filter((counted) => !only || counted.state === only)
          .reduce((all, counted) => all + counted.count, 0)
      : 0;

    const rows =
      total > (page - 1) * PAGE_SIZE
        ? await snapshot
            .select({
              id: nominations.id,
              citation: nominations.citation,
              organization: nominations.organization,
              description: nominations.description,
              receivedOn: nominations.receivedOn,
              latestActionOn: nominations.latestActionOn,
              latestActionText: nominations.latestActionText,
              state,
              outcomeOn: nominations.outcomeOn,
              session: nominations.outcomeVoteSession,
              number: nominations.outcomeVoteNumber,
              voteId: votes.id,
              needsDetail: nominations.needsDetail,
            })
            .from(nominations)
            .leftJoin(
              votes,
              and(
                eq(votes.congress, nominations.congress),
                eq(votes.chamber, "senate"),
                eq(votes.session, nominations.outcomeVoteSession),
                eq(votes.number, nominations.outcomeVoteNumber),
                // The session is worked out from the day, so the day has to agree too.
                eq(votes.votedOn, nominations.outcomeOn),
              ),
            )
            .where(
              and(
                inCongress,
                eq(nominations.isMilitary, false),
                only && eq(state, only),
                organization === undefined
                  ? undefined
                  : eq(nominations.organization, organization),
              ),
            )
            .orderBy(
              desc(nominations.receivedOn),
              desc(nominations.number),
              asc(nominations.partNumber),
            )
            .limit(PAGE_SIZE)
            .offset((page - 1) * PAGE_SIZE)
        : [];
    const posts =
      rows.length > 0
        ? await snapshot
            .select()
            .from(nominationPositions)
            .where(
              inArray(
                nominationPositions.nominationId,
                rows.map(({ id }) => id),
              ),
            )
            .orderBy(
              asc(nominationPositions.nominationId),
              asc(nominationPositions.ordinal),
            )
        : [];
    const postsOf = Map.groupBy(posts, ({ nominationId }) => nominationId);

    return {
      stateCounts,
      civilian: sum(civilian),
      military: sum(groups.filter(({ isMilitary }) => isMilitary)),
      organizations: [
        ...new Set(civilian.flatMap((group) => group.organization ?? [])),
      ].sort((a, b) => a.localeCompare(b, "en-US")),
      withoutOrganization: sum(
        civilian.filter((group) => group.organization === null),
      ),
      updatesWaiting: sum(ofOrganization, "updatesWaiting"),
      unknownActions: sum(ofOrganization, "unknownActions"),
      list: {
        items: rows.map(
          ({ id, session, number, voteId, needsDetail, ...row }) => ({
            ...row,
            vote:
              session === null || number === null
                ? null
                : { session, number, isStored: voteId !== null },
            updateWaiting: needsDetail && row.state !== "waiting",
            posts: (postsOf.get(id) ?? []).map(
              ({ positionTitle, introText, nomineeCount }) => ({
                positionTitle,
                introText,
                nomineeCount,
              }),
            ),
          }),
        ),
        total,
        page,
        pages: Math.ceil(total / PAGE_SIZE),
      },
      ...(await freshness(snapshot)),
    };
  });
}
