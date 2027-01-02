import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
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
import { outcomeIsCurrent } from "../db/nominations";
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
 * list of people, whose actions are not loaded, `waiting` has no current detail, and `unlisted` never
 * gets one, because it left the list before it was loaded.
 */
export const nominationStates = [
  "confirmed",
  "rejected",
  "withdrawn",
  "returned",
  "no-final-action",
  "list",
  "waiting",
  "unlisted",
] as const satisfies (
  | NominationOutcome
  | "no-final-action"
  | "list"
  | "waiting"
  | "unlisted"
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
  posts: NominationPost[];
}

/** Why the numbers may be off, from the last successful run. */
export interface NominationGaps {
  rejected: number;
  malformedOrganizations: number;
  /** Of this Congress if the run names them all, and otherwise of every Congress. */
  unlisted: number;
  /** Those of this Congress that the run names. */
  unlistedIds: string[];
  /** How many more are no longer listed, of any Congress. The run names only the first ones. */
  unnamed: number;
  lagging: number;
  unknownAfterOutcome: number;
  outcomeOnlyInText: number;
}

export interface NominationsPage {
  /** The one in force. One that no stored nomination has is dropped. */
  organization: string | undefined;
  hasUnknownOrganization: boolean;
  /** Civilian nominations in each state that has any, and in the one that is chosen. */
  stateCounts: { state: NominationState; count: number }[];
  /** All of the Congress, whatever the filters. */
  civilian: number;
  military: number;
  /** Those that have civilian nominations, and the one that is chosen, by name. */
  organizations: string[];
  /** Civilian nominations without an organization, which no organization's list has. */
  withoutOrganization: number;
  /** As many as the list of each has, with the same limit on the state. The largest first. */
  organizationCounts: { organization: string; count: number }[];
  /** How many of the confirmed ones took how many days from their receipt, the fewest first. */
  confirmedDays: { days: number; count: number }[];
  /**
   * The roll call that confirmed more of them than any other. Null if two confirmed as many, if it
   * confirmed one, and on a page that is not the first of the whole list.
   */
  largestVote: { number: number; votedOn: string; count: number } | null;
  /** Those without an outcome that have an action of a kind the rules do not know. */
  unknownActions: number;
  list: Page<NominationRow>;
  updated: Date | null;
  gaps: NominationGaps;
}

/** `unlistedIds` are those of the Congress that the query is limited to. */
const stateSql = (unlistedIds: string[]) => sql<NominationState>`case
  when ${outcomeIsCurrent} then coalesce(${nominations.outcome}, 'no-final-action')
  when ${nominations.isList} and not ${nominations.needsDetail} then 'list'
  when ${inArray(nominations.citation, unlistedIds)} then 'unlisted'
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
  congress: number,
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
  const summary = run?.summary as Record<string, unknown> | null | undefined;
  const field = (name: string) => Number(summary?.[name] ?? 0);
  // Such as "119 PN2". The run names only the first ones.
  const named = summary?.unlistedIds;
  const ids = Array.isArray(named) ? named.map(String) : [];
  const unlistedIds = ids.flatMap((id) => {
    const [of, citation] = id.split(" ");
    return Number(of) === congress && citation ? citation : [];
  });
  return {
    updated: run?.finishedAt ?? null,
    gaps: {
      rejected: field("rejected"),
      malformedOrganizations: field("malformedOrganizations"),
      unlisted:
        ids.length === field("unlisted")
          ? unlistedIds.length
          : field("unlisted"),
      unlistedIds,
      unnamed: Math.max(0, field("unlisted") - ids.length),
      lagging: field("lagging"),
      unknownAfterOutcome: field("unknownAfterOutcome"),
      outcomeOnlyInText: field("outcomeOnlyInText"),
    },
  };
}

const isBehind = (state: NominationState) =>
  state === "waiting" || state === "unlisted";

/** The civilian nominations of a Congress in each state that has any, as on their own page. */
export async function nominationsSummary(
  db: Db,
  congress: number,
): Promise<{
  stateCounts: NominationsPage["stateCounts"];
  /** When the last successful run finished. */
  updated: Date | null;
}> {
  const { updated, gaps } = await freshness(db, congress);
  const stateCounts = isStorable(congress)
    ? await db
        .select({ state: stateSql(gaps.unlistedIds), count: count() })
        .from(nominations)
        .where(and(current(db, congress), eq(nominations.isMilitary, false)))
        .groupBy(sql`1`)
    : [];
  return { stateCounts, updated };
}

/** Whether the list of a Congress has a civilian nomination under an organization. */
export async function hasNominationsUnder(
  db: Db,
  congress: number,
  organization: string,
): Promise<boolean> {
  const found = await db
    .select({ one: sql`1` })
    .from(nominations)
    .where(
      and(
        current(db, congress),
        eq(nominations.isMilitary, false),
        eq(nominations.organization, organization),
      ),
    )
    .limit(1);
  return found.length > 0;
}

/** Whether a Congress has a Senate roll call on a nomination, which the list of votes would show. */
export async function hasNominationVotes(
  db: Db,
  congress: number,
): Promise<boolean> {
  const found = await db
    .select({ one: sql`1` })
    .from(votes)
    .where(
      and(
        eq(votes.congress, congress),
        eq(votes.chamber, "senate"),
        eq(votes.kind, "nomination"),
      ),
    )
    .limit(1);
  return found.length > 0;
}

/** What the page of nominations shows, in one snapshot. */
export function nominationsPage(
  db: Db,
  filters: NominationFilters & { page: number },
): Promise<NominationsPage> {
  const { congress, state: only } = filters;
  return inSnapshot(db, async (snapshot) => {
    const page = clampPage(filters.page);
    const inCongress = isStorable(congress)
      ? current(snapshot, congress)
      : sql`false`;
    const { updated, gaps } = await freshness(snapshot, congress);
    const state = stateSql(gaps.unlistedIds);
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
        state: state.as("state"),
        count: count(),
        unknownActions: sql<number>`(count(*) filter (where ${state} = 'no-final-action' and ${hasUnknownAction}))::int`,
      })
      .from(nominations)
      .where(inCongress)
      .groupBy(nominations.isMilitary, nominations.organization, sql`"state"`);
    const sum = (
      some: typeof groups,
      field: "count" | "unknownActions" = "count",
    ) => some.reduce((total, group) => total + group[field], 0);

    const asked = filters.organization;
    const isKnown =
      asked === undefined ||
      groups.some((group) => group.organization === asked) ||
      (
        await snapshot
          .select({ one: sql`1` })
          .from(nominations)
          .where(eq(nominations.organization, asked))
          .limit(1)
      ).length > 0;
    const organization = isKnown ? asked : undefined;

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
      .filter((counted) => counted.count > 0 || counted.state === only);
    const total = isFilter(only, nominationStates)
      ? stateCounts
          .filter((counted) => !only || counted.state === only)
          .reduce((all, counted) => all + counted.count, 0)
      : 0;

    const organizations = [
      ...new Set(
        [...civilian, { organization }].flatMap(
          (group) => group.organization ?? [],
        ),
      ),
    ].sort((a, b) => a.localeCompare(b, "en-US"));
    const organizationCounts = organizations
      .map((name) => ({
        organization: name,
        count: sum(
          civilian.filter(
            (group) =>
              group.organization === name && (!only || group.state === only),
          ),
        ),
      }))
      .filter(
        (counted) => counted.count > 0 || counted.organization === organization,
      )
      .sort((a, b) => b.count - a.count);

    const ofCivilians = and(
      inCongress,
      eq(nominations.isMilitary, false),
      organization === undefined
        ? undefined
        : eq(nominations.organization, organization),
    );
    const days = sql<number>`${nominations.outcomeOn} - ${nominations.receivedOn}`;
    const confirmedDays = await snapshot
      .select({ days, count: count() })
      .from(nominations)
      .where(
        and(
          ofCivilians,
          eq(state, "confirmed"),
          gte(nominations.outcomeOn, nominations.receivedOn),
        ),
      )
      .groupBy(days)
      .orderBy(days);

    const isWhole = page === 1 && !only && organization === undefined;
    const confirmed = stateCounts.find(
      (counted) => counted.state === "confirmed",
    );
    const [first, second] =
      isWhole && confirmed && confirmed.count > 1
        ? await snapshot
            .select({
              number: nominations.outcomeVoteNumber,
              votedOn: nominations.outcomeOn,
              count: count(),
            })
            .from(nominations)
            .where(
              and(
                ofCivilians,
                eq(state, "confirmed"),
                isNotNull(nominations.outcomeVoteNumber),
              ),
            )
            // The numbers start again with each session, which the day tells apart.
            .groupBy(nominations.outcomeVoteNumber, nominations.outcomeOn)
            .orderBy(desc(count()))
            .limit(2)
        : [];
    const largestVote =
      first?.number != null &&
      first.votedOn !== null &&
      first.count > 1 &&
      first.count !== second?.count
        ? { number: first.number, votedOn: first.votedOn, count: first.count }
        : null;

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
            .where(and(ofCivilians, only && eq(state, only)))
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
      organization,
      hasUnknownOrganization: !isKnown,
      stateCounts,
      civilian: sum(civilian),
      military: sum(groups.filter(({ isMilitary }) => isMilitary)),
      organizations,
      withoutOrganization: sum(
        civilian.filter((group) => group.organization === null),
      ),
      organizationCounts,
      confirmedDays,
      largestVote,
      unknownActions: sum(ofOrganization, "unknownActions"),
      list: {
        items: rows.map(
          ({ id, session, number, voteId, outcomeOn, ...row }) => ({
            ...row,
            // Without the current detail, the outcome that is stored can be an old one.
            outcomeOn: isBehind(row.state) ? null : outcomeOn,
            vote:
              isBehind(row.state) || session === null || number === null
                ? null
                : { session, number, isStored: voteId !== null },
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
      updated,
      gaps,
    };
  });
}
