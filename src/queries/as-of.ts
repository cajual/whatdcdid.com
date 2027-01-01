import { asc, inArray } from "drizzle-orm";
import { congressStartYear } from "../congress/congresses";
import {
  type MemberDetailState,
  memberDetailState,
} from "../congress/member-detail";
import type { Db } from "../db/client";
import {
  type Chamber,
  memberParties,
  members,
  memberTerms,
} from "../db/schema";
import { memberTitle, partyLetter, partyName, seat } from "../lib/format";

// A member described as of one Congress. The rules are in docs/wiki/queries.md.

export type Term = typeof memberTerms.$inferSelect;
export type PartyRecord = typeof memberParties.$inferSelect;

export interface Party {
  letter: string;
  name: string;
}

export interface Office {
  title: string;
  chamber: Chamber;
  stateCode: string;
  seat: string;
}

/** A field is null when the stored records do not settle it. */
export type MemberAsOf = {
  bioguideId: string;
  name: string;
  party: Party | null;
} & (Office | { [Field in keyof Office]: null });

/** A member on a bill's page, with whether their stored details are up to date. */
export type BillMember = MemberAsOf & { detailState: MemberDetailState };

/**
 * Oldest first. Of two that start in one year, the one that ended first comes first, and an
 * open one comes last, where Postgres puts nulls in an ascending sort. Terms with the same
 * years keep the stored order, which does not say which came first.
 */
export const termsInOrder = [
  asc(memberTerms.startYear),
  asc(memberTerms.endYear),
  asc(memberTerms.position),
];

/**
 * Oldest first. Within a year this is the stored order, which does not say which came
 * first. By year and not by position alone, because Congress.gov gives some members'
 * party history newest first.
 */
export const partiesInOrder = [
  asc(memberParties.startYear),
  asc(memberParties.position),
];

/**
 * The last of these terms, given in the order of `termsInOrder`. Undefined when there are
 * none, and when terms for different seats have its years, because nothing stored says
 * which came last.
 */
export function latestTerm(terms: Term[]): Term | undefined {
  const last = terms.at(-1);
  const settled = terms.every(
    (term) =>
      term.startYear !== last?.startYear ||
      term.endYear !== last.endYear ||
      (term.chamber === last.chamber &&
        term.stateCode === last.stateCode &&
        term.district === last.district),
  );
  return settled ? last : undefined;
}

/**
 * The newest of these records. Undefined when there are none, and when different parties
 * start in the newest year, because nothing stored says which came last.
 */
export function latestParty(parties: PartyRecord[]): PartyRecord | undefined {
  const newestYear = Math.max(...parties.map(({ startYear }) => startYear));
  const [first, ...others] = parties.filter(
    ({ startYear }) => startYear === newestYear,
  );
  return others.every(
    ({ partyAbbreviation }) => partyAbbreviation === first?.partyAbbreviation,
  )
    ? first
    : undefined;
}

/** The party a member was last in before the next Congress started. */
export function partyDuring(
  parties: PartyRecord[],
  congress: number,
): PartyRecord | undefined {
  const nextStart = congressStartYear(congress + 1);
  return latestParty(parties.filter(({ startYear }) => startYear < nextStart));
}

/** The party of every stored member during the Congress. One whose party is not known is left out. */
export async function partiesDuring(
  db: Db,
  congress: number,
): Promise<Map<string, Party>> {
  const records = await db.select().from(memberParties);
  const byMember = Map.groupBy(records, ({ bioguideId }) => bioguideId);
  return new Map(
    [...byMember].flatMap(([bioguideId, own]) => {
      const record = partyDuring(own, congress);
      return record ? [[bioguideId, toParty(record)] as const] : [];
    }),
  );
}

export function toParty(record: PartyRecord): Party {
  return {
    letter: partyLetter(record.partyAbbreviation),
    name: partyName(record.partyName),
  };
}

export function toOffice(term: Term): Office {
  const { chamber, stateCode } = term;
  return {
    title: memberTitle(chamber, term.memberType),
    chamber,
    stateCode,
    seat: seat(stateCode, term.district, chamber),
  };
}

export function describeMember(
  member: {
    bioguideId: string;
    directOrderName: string | null;
    invertedOrderName: string;
  },
  term: Term | undefined,
  party: PartyRecord | undefined,
): MemberAsOf {
  return {
    bioguideId: member.bioguideId,
    // The list gives only "Hern, Kevin". The other form comes with the detail.
    name: member.directOrderName ?? member.invertedOrderName,
    party: party ? toParty(party) : null,
    ...(term
      ? toOffice(term)
      : { title: null, chamber: null, stateCode: null, seat: null }),
  };
}

/**
 * The members with these IDs, as of the Congress. One who served in both chambers during it
 * is described by the term in `chamber`, and one with no term there by their last.
 */
export async function membersAsOf(
  db: Db,
  bioguideIds: string[],
  congress: number,
  chamber: Chamber,
): Promise<Map<string, BillMember>> {
  if (bioguideIds.length === 0) return new Map();
  const [people, terms, parties] = await Promise.all([
    db.select().from(members).where(inArray(members.bioguideId, bioguideIds)),
    db
      .select()
      .from(memberTerms)
      .where(inArray(memberTerms.bioguideId, bioguideIds))
      .orderBy(...termsInOrder),
    db
      .select()
      .from(memberParties)
      .where(inArray(memberParties.bioguideId, bioguideIds))
      .orderBy(...partiesInOrder),
  ]);
  const termsById = Map.groupBy(terms, ({ bioguideId }) => bioguideId);
  const partiesById = Map.groupBy(parties, ({ bioguideId }) => bioguideId);
  return new Map(
    people.map((member) => {
      const { bioguideId } = member;
      const during = (termsById.get(bioguideId) ?? []).filter(
        (term) => term.congress === congress,
      );
      const inChamber = during.filter((term) => term.chamber === chamber);
      const term = latestTerm(inChamber.length > 0 ? inChamber : during);
      const party = partyDuring(partiesById.get(bioguideId) ?? [], congress);
      return [
        bioguideId,
        {
          ...describeMember(member, term, party),
          detailState: memberDetailState(member),
        },
      ];
    }),
  );
}
