import {
  and,
  asc,
  count,
  eq,
  exists,
  ilike,
  inArray,
  type SQL,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import { startedCongresses } from "../congress/congresses";
import type { Db } from "../db/client";
import { bills, memberParties, members, memberTerms } from "../db/schema";
import { lastUpdated } from "../ingest/freshness";
import { normalizeQuery, parseBillRef, searchWords } from "../lib/search";
import { latestTerm, partiesInOrder, partyDuring, termsInOrder } from "./as-of";
import {
  type BillRow,
  billRowColumns,
  emptyPage,
  newestAction,
  pageOfBills,
  withDisplayStage,
} from "./bill-rows";
import { isStorable } from "./bounds";
import { type MemberRow, memberRow } from "./members";
import { inSnapshot } from "./snapshot";

// What a search matches, and how long it takes, is in docs/wiki/search.md.

/** How many bills, and how many members, a search shows. */
export const SEARCH_LIMIT = 20;

/** Described as of the newest Congress they have a term in. */
export type FoundMember = MemberRow & { congress: number };

export interface SearchPage {
  /** The bill whose number the query is. Nothing else is searched for when there is one. */
  bill: BillRow | null;
  /** The first of those whose title matches. */
  bills: BillRow[];
  billTotal: number;
  members: FoundMember[];
  memberTotal: number;
  lastUpdated: Date | null;
}

const nothing: Omit<SearchPage, "lastUpdated"> = {
  bill: null,
  bills: [],
  billTotal: 0,
  members: [],
  memberTotal: 0,
};

/**
 * Whether text contains the word. What the reader typed is never a wildcard. Titles have both
 * straight and curly apostrophes, so for a word with one, both sides are compared with straight
 * ones. For any other word that would only double the time.
 */
function contains(text: SQLWrapper, word: string): SQL {
  const straight = word.replace(/[‘’]/g, "'");
  const compared = straight.includes("'")
    ? sql`translate(${text}, ${"‘’"}, ${"''"})`
    : sql`${text}`;
  return ilike(compared, `%${straight.replace(/[\\%_]/g, "\\$&")}%`);
}

async function namedBill(
  db: Db,
  congress: number,
  ref: ReturnType<typeof parseBillRef>,
): Promise<BillRow | null> {
  if (!ref) return null;
  const [row] = await db
    .select(billRowColumns)
    .from(bills)
    .where(
      and(
        eq(bills.congress, congress),
        eq(bills.type, ref.type),
        eq(bills.number, ref.number),
      ),
    );
  return row ? withDisplayStage(row) : null;
}

/** Every form of a member's name that is stored, without accents. */
const plainNames = sql`regexp_replace(normalize(concat_ws(' ', ${members.firstName}, ${members.lastName}, ${members.directOrderName}, ${members.invertedOrderName}), NFD), '[\u0300-\u036f]', '', 'g')`;

const withoutAccents = (word: string) =>
  word.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

async function findMembers(
  db: Db,
  words: string[],
  now: Date,
): Promise<{ members: FoundMember[]; total: number }> {
  const started = inArray(memberTerms.congress, startedCongresses(now));
  const where = and(
    exists(
      db
        .select({ one: sql`1` })
        .from(memberTerms)
        .where(and(eq(memberTerms.bioguideId, members.bioguideId), started)),
    ),
    ...words.map((word) => contains(plainNames, withoutAccents(word))),
  );
  const [found, [counted]] = await Promise.all([
    db
      .select()
      .from(members)
      .where(where)
      .orderBy(
        asc(members.lastName),
        asc(members.firstName),
        asc(members.bioguideId),
      )
      .limit(SEARCH_LIMIT),
    db.select({ total: count() }).from(members).where(where),
  ]);
  if (found.length === 0) return { members: [], total: 0 };

  const ids = found.map(({ bioguideId }) => bioguideId);
  const [terms, parties] = await Promise.all([
    db
      .select()
      .from(memberTerms)
      .where(and(inArray(memberTerms.bioguideId, ids), started))
      .orderBy(asc(memberTerms.congress), ...termsInOrder),
    db
      .select()
      .from(memberParties)
      .where(inArray(memberParties.bioguideId, ids))
      .orderBy(...partiesInOrder),
  ]);
  const termsById = Map.groupBy(terms, ({ bioguideId }) => bioguideId);
  const partiesById = Map.groupBy(parties, ({ bioguideId }) => bioguideId);
  return {
    members: found.flatMap((member) => {
      const own = termsById.get(member.bioguideId) ?? [];
      const congress = own.at(-1)?.congress;
      if (congress === undefined) return [];
      const last = latestTerm(own.filter((term) => term.congress === congress));
      const party = partyDuring(
        partiesById.get(member.bioguideId) ?? [],
        congress,
      );
      return { ...memberRow(member, last, last, party), congress };
    }),
    total: counted?.total ?? 0,
  };
}

/**
 * What the search page shows, in one snapshot. It covers the bills of one Congress and the
 * members of every Congress that has started. An empty query finds nothing and reads nothing.
 */
export async function searchPage(
  db: Db,
  { q, congress, now }: { q: string; congress: number; now: Date },
): Promise<SearchPage> {
  const query = normalizeQuery(q);
  const words = searchWords(query);
  if (words.length === 0) return { ...nothing, lastUpdated: null };
  const ref = parseBillRef(query);
  return inSnapshot(db, async (snapshot) => {
    const bill = isStorable(congress)
      ? await namedBill(snapshot, congress, ref)
      : null;
    if (bill) {
      const updated = await lastUpdated(snapshot, ["bills"]);
      return { ...nothing, bill, lastUpdated: updated };
    }
    const [titled, people, updated] = await Promise.all([
      isStorable(congress)
        ? pageOfBills(
            snapshot,
            and(
              eq(bills.congress, congress),
              ...words.map((word) => contains(bills.title, word)),
            ),
            [newestAction, asc(bills.type), asc(bills.number)],
            1,
            SEARCH_LIMIT,
          )
        : emptyPage(1),
      findMembers(snapshot, words, now),
      lastUpdated(snapshot, ["members", "bills"]),
    ]);
    return {
      bill: null,
      bills: titled.items,
      billTotal: titled.total,
      members: people.members,
      memberTotal: people.total,
      lastUpdated: updated,
    };
  });
}
