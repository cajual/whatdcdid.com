import {
  and,
  asc,
  count,
  countDistinct,
  desc,
  eq,
  inArray,
  isNull,
} from "drizzle-orm";
import type { Db } from "../db/client";
import {
  billCosponsors,
  bills,
  type Chamber,
  chambers,
  memberParties,
  members,
  memberTerms,
} from "../db/schema";
import {
  describeMember,
  latestParty,
  latestTerm,
  type MemberAsOf,
  type Office,
  type Party,
  partiesInOrder,
  partyDuring,
  termsInOrder,
  toOffice,
  toParty,
} from "./as-of";
import {
  type BillRow,
  emptyPage,
  newestAction,
  type Page,
  pageOfBills,
} from "./bill-rows";
import { isFilter, isMemberId, isStorable } from "./bounds";
import { inSnapshot } from "./snapshot";

export type MemberRow = MemberAsOf & {
  /** Whether Congress.gov lists them as a member now, whichever Congress is asked for. */
  currentMember: boolean | null;
  /**
   * Whether they still hold the seat shown: they are a member now, and it is from their
   * last term in the Congress. It says nothing about a Congress that has ended. Null when
   * the record does not say which of their terms is the last.
   */
  serving: boolean | null;
};

/** A chamber or a state that does not exist matches nobody. The page drops such a filter. */
export async function listMembers(
  db: Db,
  {
    congress,
    chamber,
    state,
  }: {
    congress: number;
    chamber?: Chamber | undefined;
    state?: string | undefined;
  },
): Promise<MemberRow[]> {
  if (
    !isStorable(congress) ||
    !isFilter(chamber, chambers) ||
    (state !== undefined && !/^[A-Z]{2}$/.test(state))
  ) {
    return [];
  }
  const inCongress = eq(memberTerms.congress, congress);
  const [rows, parties] = await inSnapshot(db, (snapshot) =>
    Promise.all([
      snapshot
        .select({ member: members, term: memberTerms })
        .from(memberTerms)
        .innerJoin(members, eq(members.bioguideId, memberTerms.bioguideId))
        .where(inCongress)
        .orderBy(
          asc(members.lastName),
          asc(members.firstName),
          asc(members.bioguideId),
          ...termsInOrder,
        ),
      snapshot
        .select()
        .from(memberParties)
        .where(
          inArray(
            memberParties.bioguideId,
            snapshot
              .select({ bioguideId: memberTerms.bioguideId })
              .from(memberTerms)
              .where(inCongress),
          ),
        )
        .orderBy(...partiesInOrder),
    ]),
  );
  const partiesById = Map.groupBy(parties, ({ bioguideId }) => bioguideId);

  // The filters apply here and not in the query, because `serving` needs the last term of
  // all. A Map keeps the order in which its keys were added.
  const rowsById = Map.groupBy(rows, ({ member }) => member.bioguideId);
  return [...rowsById].flatMap(([bioguideId, own]) => {
    const terms = own.map(({ term }) => term);
    const candidates = chamber
      ? terms.filter((term) => term.chamber === chamber)
      : terms;
    const shown = latestTerm(candidates);
    const member = own[0]?.member;
    if (!member || candidates.length === 0) return [];
    const places = shown ? [shown] : candidates;
    if (state && !places.some(({ stateCode }) => stateCode === state)) {
      return [];
    }

    const last = latestTerm(terms);
    const party = partyDuring(partiesById.get(bioguideId) ?? [], congress);
    return {
      ...describeMember(member, shown, party),
      currentMember: member.currentMember,
      serving: member.currentMember === true && (last ? shown === last : null),
    };
  });
}

export type MemberPage = MemberAsOf & {
  sourceUrl: string;
  /** Null until the detail is fetched. */
  currentMember: boolean | null;
  /** In the Congresses the site covers, oldest first. */
  terms: (Office & {
    congress: number;
    startYear: number;
    endYear: number | null;
  })[];
  /** Oldest first. Within a year, the order says nothing about which came first. */
  partyHistory: (Party & { startYear: number })[];
  /** The total of `listSponsored`. Only a bill whose detail is stored has a sponsor. */
  sponsoredCount: number;
  /** Leaves out the bills they withdrew from. */
  cosponsoredCount: number;
};

export async function getMember(
  db: Db,
  bioguideId: string,
): Promise<MemberPage | null> {
  if (!isMemberId(bioguideId)) return null;
  const [[member], terms, parties, [sponsored], [cosponsored]] =
    await inSnapshot(db, (snapshot) =>
      Promise.all([
        snapshot
          .select()
          .from(members)
          .where(eq(members.bioguideId, bioguideId)),
        snapshot
          .select()
          .from(memberTerms)
          .where(eq(memberTerms.bioguideId, bioguideId))
          .orderBy(asc(memberTerms.congress), ...termsInOrder),
        snapshot
          .select()
          .from(memberParties)
          .where(eq(memberParties.bioguideId, bioguideId))
          .orderBy(...partiesInOrder),
        snapshot
          .select({ total: count() })
          .from(bills)
          .where(eq(bills.sponsorBioguideId, bioguideId)),
        snapshot
          .select({ total: countDistinct(billCosponsors.billId) })
          .from(billCosponsors)
          .where(
            and(
              eq(billCosponsors.bioguideId, bioguideId),
              isNull(billCosponsors.withdrawnDate),
            ),
          ),
      ]),
    );
  if (!member) return null;

  const newestCongress = terms.at(-1)?.congress;
  const term = latestTerm(
    terms.filter(({ congress }) => congress === newestCongress),
  );
  // Without a term there is no Congress to place them in, so the party is the last one.
  const party = newestCongress
    ? partyDuring(parties, newestCongress)
    : latestParty(parties);
  return {
    ...describeMember(member, term, party),
    sourceUrl: member.sourceUrl,
    currentMember: member.currentMember,
    terms: terms.map((term) => ({
      congress: term.congress,
      ...toOffice(term),
      startYear: term.startYear,
      endYear: term.endYear,
    })),
    partyHistory: parties.map((record) => ({
      ...toParty(record),
      startYear: record.startYear,
    })),
    sponsoredCount: sponsored?.total ?? 0,
    cosponsoredCount: cosponsored?.total ?? 0,
  };
}

/** The bills a member sponsored, in every Congress the site covers. */
export async function listSponsored(
  db: Db,
  bioguideId: string,
  page: number,
): Promise<Page<BillRow>> {
  if (!isMemberId(bioguideId)) return emptyPage(page);
  return pageOfBills(
    db,
    eq(bills.sponsorBioguideId, bioguideId),
    [newestAction, desc(bills.congress), asc(bills.type), asc(bills.number)],
    page,
  );
}
