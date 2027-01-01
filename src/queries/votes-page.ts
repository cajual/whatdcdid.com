import type { Db } from "../db/client";
import { chambers } from "../db/schema";
import { furthestGroup, type NormGroup, type NormMeasure } from "../lib/norms";
import { sumOf, tallied } from "../lib/party-votes";
import { coversCongress } from "../lib/votes-overview";
import { linkedTallies } from "./member-votes";
import { type VoteTally, voteTallies } from "./party-votes";
import { inSnapshot } from "./snapshot";
import { type VoteFilters, type VotesListPage, votesListPage } from "./votes";

// The list of votes, and what its page shows of the whole Congress beside it. When each part is
// there is in docs/wiki/votes-pages.md.

/** How many members of a chamber a callout names. */
const FURTHEST = 4;

export interface VotesOverview {
  /** Every vote of the Congress, by month, chamber, and kind. */
  tallies: VoteTally[];
  /** For each chamber that the list shows, those furthest from its median. */
  norms: Record<NormMeasure, NormGroup[]>;
}

export interface VotesPage extends VotesListPage {
  /** Null for a list that does not stand for the whole Congress, or has no vote. */
  overview: VotesOverview | null;
}

async function readOverview(
  db: Db,
  { congress, chamber: only }: VoteFilters,
): Promise<VotesOverview> {
  const tallies = await voteTallies(db, congress);
  const members = await Promise.all(
    chambers.map(async (chamber) => {
      const held = sumOf(tallied(tallies, { chamber })).votes;
      const isShown = held > 0 && (!only || only === chamber);
      return {
        chamber,
        held,
        tallies: isShown ? await linkedTallies(db, { congress, chamber }) : [],
      };
    }),
  );
  const furthest = (measure: NormMeasure) =>
    members.flatMap(({ chamber, held, tallies: own }) => {
      return furthestGroup(chamber, measure, own, held, FURTHEST) ?? [];
    });
  return {
    tallies,
    norms: { missed: furthest("missed"), "with-party": furthest("with-party") },
  };
}

/** What the page shows, in one snapshot. */
export function votesPage(
  db: Db,
  request: VoteFilters & { page: number },
  now: Date,
): Promise<VotesPage> {
  const hasOverview = coversCongress(request);
  return inSnapshot(db, async (snapshot) => {
    const list = await votesListPage(snapshot, request, now, {
      overview: hasOverview,
    });
    return {
      ...list,
      overview:
        hasOverview && list.votes.total > 0
          ? await readOverview(snapshot, request)
          : null,
    };
  });
}
