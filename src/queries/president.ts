import { and, count, desc, eq, gte, type SQL, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  type PresidentialDocumentKind,
  presidentialDocumentKinds,
  presidentialDocuments,
} from "../db/schema";
import { TERM_START } from "../federal-register/schemas";
import {
  type DocumentGaps,
  documentsFreshness,
  withDocuments,
} from "../ingest/freshness";
import { coversTerm } from "../lib/president-overview";
import { emptyPage, PAGE_SIZE, type Page } from "./bill-rows";
import { type StageCount, stageCounts } from "./bills";
import { clampPage, isFilter } from "./bounds";
import { inSnapshot } from "./snapshot";

// The rules are in docs/wiki/president-page.md.

export type DocumentRow = Omit<
  typeof presidentialDocuments.$inferSelect,
  "subtype" | "presidentId" | "presidentName" | "fetchedAt"
>;

/** The documents of one kind in one month, written as 2026-12. */
export interface MonthCount {
  month: string;
  kind: PresidentialDocumentKind;
  count: number;
}

/** The day a document counts on: when it was signed, or published if no signing date is given. */
const day = sql<string>`coalesce(${presidentialDocuments.signedOn}, ${presidentialDocuments.publishedOn})`;
const inTerm = gte(day, TERM_START);

/**
 * The current president, with the number of executive orders, or null without a document of the
 * term that names one, with the number of documents that do not.
 *
 * It is the one who signed last, if everything another president signed in the term came no later
 * than their first day, and they signed two documents or more. One document can carry the wrong
 * president or the wrong date, and would otherwise replace the whole page. In any other case it is
 * the one with the most documents, and `otherPresident` counts the rest. After a change of
 * president it counts only those without a signing date, because the change does not explain them.
 *
 * On the first day of a term both presidents can sign, so of two who are equal it is the one who
 * signed nothing before the term. Only then does the day of publication decide.
 */
async function currentPresident(db: Db): Promise<{
  president: { id: string; name: string; orders: number } | null;
  unnamed: number;
  otherPresident: number;
}> {
  const { kind, presidentId, presidentName, signedOn, publishedOn } =
    presidentialDocuments;
  // Null for a document without a usable president, so that those are one group.
  const id = sql<
    string | null
  >`case when ${presidentName} is not null then ${presidentId} end`;
  const groups = await db
    .select({
      id,
      name: sql<string | null>`max(${presidentName})`,
      documents: sql<number>`(count(*) filter (where ${inTerm}))::int`,
      orders: sql<number>`(count(*) filter (where ${and(inTerm, eq(kind, "executive-order"))}))::int`,
      signed: sql<number>`(count(${signedOn}) filter (where ${inTerm}))::int`,
      firstSigned: sql<
        string | null
      >`(min(${signedOn}) filter (where ${inTerm}))::text`,
      lastSigned: sql<
        string | null
      >`(max(${signedOn}) filter (where ${inTerm}))::text`,
    })
    .from(presidentialDocuments)
    .groupBy(id)
    .having(sql`bool_or(${inTerm})`)
    .orderBy(
      sql`${id} is null`,
      sql`max(${signedOn}) filter (where ${inTerm}) desc nulls last`,
      sql`coalesce(bool_or(${signedOn} < ${TERM_START}), false)`,
      sql`max(${publishedOn}) filter (where ${inTerm}) desc`,
      id,
    );
  const named = groups.flatMap(({ id, name, ...group }) =>
    id && name ? [{ id, name, ...group }] : [],
  );
  const [last] = named;
  if (!last) {
    return {
      president: null,
      unnamed: groups[0]?.documents ?? 0,
      otherPresident: 0,
    };
  }
  const { firstSigned } = last;
  const isLater =
    firstSigned === null ||
    named.every(
      ({ id, lastSigned }) =>
        id === last.id || lastSigned === null || lastSigned <= firstSigned,
    );
  const president =
    isLater && (firstSigned === null || last.signed > 1)
      ? last
      : named.reduce((most, one) =>
          one.documents > most.documents ? one : most,
        );
  const isExplained = isLater && president === last;
  return {
    president,
    unnamed: 0,
    otherPresident: named
      .filter(({ id }) => id !== president.id)
      .reduce(
        (sum, { documents, signed }) =>
          sum + documents - (isExplained ? signed : 0),
        0,
      ),
  };
}

const signedBy = (presidentId: string) =>
  and(inTerm, eq(presidentialDocuments.presidentId, presidentId));

/** What a president signed in the term, by month and kind, oldest first. */
function signedMonths(db: Db, presidentId: string): Promise<MonthCount[]> {
  const month = sql<string>`to_char(${day}, 'YYYY-MM')`;
  return db
    .select({ month, kind: presidentialDocuments.kind, count: count() })
    .from(presidentialDocuments)
    .where(signedBy(presidentId))
    .groupBy(month, presidentialDocuments.kind)
    .orderBy(month, presidentialDocuments.kind);
}

/**
 * The executive orders the current president signed in this term, or null without a document from
 * it that names a president, every document by month and kind, and the other counts of
 * `currentPresident`.
 */
export async function signedOrders(db: Db): Promise<{
  orders: number | null;
  months: MonthCount[];
  unnamed: number;
  otherPresident: number;
}> {
  const { president, ...others } = await currentPresident(db);
  return {
    orders: president?.orders ?? null,
    months: president ? await signedMonths(db, president.id) : [],
    ...others,
  };
}

/** What the page says about the whole term, beside what the months already tell. */
export interface TermFacts {
  /** The day with the most signed documents, or null if two have as many. */
  busiestDay: { day: string; count: number } | null;
  /** Notices whose title says that they continue a national emergency. */
  emergencyNotices: number;
  /** Executive orders that, by their notes, revoke an earlier document or part of one. */
  revokingOrders: number;
}

/** In one read: the two days with the most documents, each with the sums of every day. */
async function termFacts(db: Db, presidentId: string): Promise<TermFacts> {
  const { kind, title, dispositionNotes, signedOn } = presidentialDocuments;
  const inAll = (condition: SQL | undefined) =>
    sql<number>`(sum(count(*) filter (where ${condition})) over ())::int`;
  const [first, second] = await db
    .select({
      day: signedOn,
      count: count(),
      emergencyNotices: inAll(
        and(
          eq(kind, "notice"),
          sql`${title} ~* '^Continuation of the National Emergenc(y|ies) '`,
        ),
      ),
      // Each note is a line of its own, and "Revoked by" is the other way round. Not a backslash
      // and an s, because the tag would drop the backslash.
      revokingOrders: inAll(
        and(
          eq(kind, "executive-order"),
          sql`${dispositionNotes} ~ '(^|\n)[[:space:]]*Revokes( in part)?:'`,
        ),
      ),
    })
    .from(presidentialDocuments)
    .where(signedBy(presidentId))
    .groupBy(signedOn)
    // Documents without a signing date are one group, which is no day.
    .orderBy(sql`${signedOn} is null`, desc(count()), signedOn)
    .limit(2);
  const isOnlyOne =
    !second || second.day === null || second.count !== first?.count;
  return {
    busiestDay:
      first?.day && isOnlyOne ? { day: first.day, count: first.count } : null,
    emergencyNotices: first?.emergencyNotices ?? 0,
    revokingOrders: first?.revokingOrders ?? 0,
  };
}

/** What the president's page shows, in one snapshot. */
export function presidentPage(
  db: Db,
  {
    kind,
    page: requestedPage,
    congress,
  }: {
    kind?: PresidentialDocumentKind | undefined;
    page: number;
    /** Whose bills are counted. The documents do not depend on it. */
    congress: number;
  },
): Promise<{
  /** The current president's name, or null without a document of the term that names one. */
  president: string | null;
  /** Without a president, how many documents of the term name none. */
  unnamed: number;
  /** For every kind, whatever the filter, oldest first. */
  months: MonthCount[];
  documents: Page<DocumentRow>;
  /** Null for a list that does not stand for the whole term, or without a president. */
  facts: TermFacts | null;
  /** Every bill of the Congress by stage. */
  billCounts: StageCount[];
  updated: Date | null;
  sources: string[];
  gaps: DocumentGaps;
}> {
  return inSnapshot(db, async (snapshot) => {
    const page = clampPage(requestedPage);
    const { president, unnamed, otherPresident } =
      await currentPresident(snapshot);
    const billCounts = await stageCounts(snapshot, { congress });
    const {
      updated: documentsUpdated,
      othersUpdated,
      hasOthers,
      gaps,
    } = await documentsFreshness(snapshot, ["bills"]);
    const hasBills = othersUpdated !== null || billCounts.length > 0;
    // Until documents are first loaded, the page is as old as its bills.
    const freshness = {
      ...withDocuments(
        { updated: othersUpdated, sources: hasBills ? ["Congress.gov"] : [] },
        { updated: documentsUpdated, hasOthers },
      ),
      gaps: { ...gaps, otherPresident },
    };
    if (!president) {
      return {
        president: null,
        unnamed,
        months: [],
        documents: emptyPage(page),
        facts: null,
        billCounts,
        ...freshness,
      };
    }

    const signed = signedBy(president.id);
    const months = await signedMonths(snapshot, president.id);
    const total = months
      .filter((counted) => !kind || counted.kind === kind)
      .reduce((sum, counted) => sum + counted.count, 0);
    const items = isFilter(kind, presidentialDocumentKinds)
      ? await snapshot
          .select({
            documentNumber: presidentialDocuments.documentNumber,
            kind: presidentialDocuments.kind,
            title: presidentialDocuments.title,
            executiveOrderNumber: presidentialDocuments.executiveOrderNumber,
            signedOn: presidentialDocuments.signedOn,
            publishedOn: presidentialDocuments.publishedOn,
            htmlUrl: presidentialDocuments.htmlUrl,
            pdfUrl: presidentialDocuments.pdfUrl,
            dispositionNotes: presidentialDocuments.dispositionNotes,
          })
          .from(presidentialDocuments)
          .where(and(signed, kind && eq(presidentialDocuments.kind, kind)))
          .orderBy(
            desc(day),
            sql`${presidentialDocuments.executiveOrderNumber} desc nulls last`,
            desc(presidentialDocuments.documentNumber),
          )
          .limit(PAGE_SIZE)
          .offset((page - 1) * PAGE_SIZE)
      : [];
    return {
      president: president.name,
      unnamed,
      months,
      documents: { items, total, page, pages: Math.ceil(total / PAGE_SIZE) },
      facts: coversTerm({ kind, page })
        ? await termFacts(snapshot, president.id)
        : null,
      billCounts,
      ...freshness,
    };
  });
}
