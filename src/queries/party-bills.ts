import {
  and,
  count,
  eq,
  isNotNull,
  isNull,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import type { Db } from "../db/client";
import { type BillType, billCosponsors, bills, billTypes } from "../db/schema";
import { lastUpdated } from "../ingest/freshness";
import {
  partiesInNameOrder,
  type SponsorParty,
  sponsorPartyOf,
} from "../lib/parties";
import { type Step, stagesAt, stagesHidingPassage } from "../lib/party-bills";
import type { DisplayStage } from "../lib/stages";
import { partiesDuring } from "./as-of";
import { displayStageSql } from "./bill-rows";
import {
  current,
  datesNotCurrent,
  type StageCount,
  stageCounts,
} from "./bills";
import { isFilter, isStorable } from "./bounds";
import { inSnapshot } from "./snapshot";

// The rules are in docs/wiki/party-bills.md.

export interface PartyBills {
  /** What a member of the party is called. Null when the sponsor or their party is not recorded. */
  party: string | null;
  letter: string | null;
  /** The filter that limits the bills list to the party, if it has one. */
  filter: SponsorParty | null;
  /** Without the reserved numbers that were never used. */
  introduced: number;
  /** Those whose details are loaded, which all are when the party is known. */
  loaded: number;
  /** The loaded ones at that stage now. */
  inCommittee: number;
  /** The loaded ones that reached each step or went further. */
  reached: Record<Step, number>;
  /** Those with a cosponsor, not withdrawn, of a known party that is not the sponsor's. */
  crossParty: number;
}

export interface PartyBillsPage {
  /** In order of the party's name, with the bills without one last. */
  rows: PartyBills[];
  /** The bills that `rows` leaves out, so that both add up to the total of the bills list. */
  reservedNumbers: number;
  /** The loaded bills that may have passed a chamber, but whose dates are not current. */
  undated: number;
  /** For every bill of the type. */
  counts: StageCount[];
  updated: Date | null;
}

/** The bills by the party of their sponsor in the Congress, in one snapshot. */
export function partyBillsPage(
  db: Db,
  { congress, type }: { congress: number; type?: BillType | undefined },
): Promise<PartyBillsPage> {
  return inSnapshot(db, async (snapshot) => {
    const updated = await lastUpdated(snapshot, ["members", "bills"]);
    if (!isStorable(congress) || !isFilter(type, billTypes)) {
      return { rows: [], reservedNumbers: 0, undated: 0, counts: [], updated };
    }
    const parties = await partiesDuring(snapshot, congress);
    // The rule for a member's party is in TypeScript, so the queries get its result.
    const names = JSON.stringify(
      Object.fromEntries([...parties].map(([id, { name }]) => [id, name])),
    );
    const partyOf = (member: SQL | typeof bills.sponsorBioguideId) =>
      sql<string | null>`${names}::jsonb ->> ${member}`;
    const ofList = and(
      eq(bills.congress, congress),
      type && eq(bills.type, type),
    );

    const [counted, crossed, counts] = await Promise.all([
      snapshot
        .select({
          party: partyOf(bills.sponsorBioguideId),
          stored: count(),
          introduced: countIf(isIntroduced),
          loaded: countIf(isLoaded),
          inCommittee: countIf(and(isLoaded, isAt(["in-committee"]))),
          oneChamber: countIf(and(isLoaded, passedOneChamber)),
          undated: countIf(
            and(isLoaded, isAt(stagesHidingPassage), datesNotCurrent),
          ),
          bothChambers: countIf(and(isLoaded, passedBothChambers)),
          president: countIf(and(isLoaded, isAt(stagesAt.president))),
          law: countIf(and(isLoaded, isAt(stagesAt.law))),
        })
        .from(bills)
        .where(ofList)
        .groupBy(sql`1`),
      snapshot
        .select({
          party: partyOf(bills.sponsorBioguideId),
          count: sql<number>`count(distinct ${bills.id})::int`,
        })
        .from(billCosponsors)
        .innerJoin(bills, eq(bills.id, billCosponsors.billId))
        .where(
          and(
            ofList,
            isLoaded,
            isNull(billCosponsors.withdrawnDate),
            // Not true when either party is not known.
            sql`${partyOf(sql`${billCosponsors.bioguideId}`)} <> ${partyOf(bills.sponsorBioguideId)}`,
          ),
        )
        .groupBy(sql`1`),
      stageCounts(snapshot, { congress, type }),
    ]);

    const byParty = new Map(counted.map((row) => [row.party, row]));
    const inOrder = partiesInNameOrder(
      counted.map(({ party, introduced }) => ({ party, count: introduced })),
    );
    return {
      rows: inOrder.flatMap(({ party }) => {
        const row = byParty.get(party);
        if (!row || row.introduced === 0) return [];
        return {
          party,
          letter: sponsorPartyOf(party),
          filter: sponsorPartyOf(party),
          introduced: row.introduced,
          loaded: row.loaded,
          inCommittee: row.inCommittee,
          reached: {
            introduced: row.loaded,
            "one-chamber": row.oneChamber,
            "both-chambers": row.bothChambers,
            president: row.president,
            law: row.law,
          },
          crossParty: crossed.find((each) => each.party === party)?.count ?? 0,
        };
      }),
      reservedNumbers: counted.reduce(
        (sum, { stored, introduced }) => sum + stored - introduced,
        0,
      ),
      undated: counted.reduce((sum, row) => sum + row.undated, 0),
      counts,
      updated,
    };
  });
}

// A reserved number has no action, as in `eventDays`.
const isIntroduced = isNotNull(bills.latestActionDate);
const isLoaded = and(isIntroduced, isNotNull(bills.detailVersion));

const isAt = (stages: readonly DisplayStage[]) =>
  sql`${displayStageSql} in ${stages}`;

const passedOneChamber = or(
  isAt(stagesAt["one-chamber"]),
  isNotNull(current(bills.passedHouseOn)),
  isNotNull(current(bills.passedSenateOn)),
);

const passedBothChambers = or(
  isAt(stagesAt["both-chambers"]),
  sql`${displayStageSql} = 'agreed-to' and ${bills.type} in ('hconres', 'sconres')`,
);

const countIf = (condition: SQL | undefined) =>
  sql<number>`(count(*) filter (where ${condition}))::int`;
