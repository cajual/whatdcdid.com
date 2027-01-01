import { and, count, desc, eq, gte, sql } from "drizzle-orm";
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
 * The president who signed last in the current term, with the number of executive orders, or null
 * without a document that names one, with the number of documents that do not. On the first day of
 * a term both presidents can sign, so of two who signed last on the same day it is the one who
 * signed nothing before the term. Only then does the day of publication decide.
 */
async function currentPresident(db: Db): Promise<{
  president: { id: string; name: string; orders: number } | null;
  unnamed: number;
}> {
  const { kind, presidentId, presidentName, signedOn, publishedOn } =
    presidentialDocuments;
  // Null for a document without a usable president, so that those are one group.
  const id = sql<
    string | null
  >`case when ${presidentName} is not null then ${presidentId} end`;
  const [last] = await db
    .select({
      id,
      name: sql<string | null>`max(${presidentName})`,
      documents: sql<number>`(count(*) filter (where ${inTerm}))::int`,
      orders: sql<number>`(count(*) filter (where ${and(inTerm, eq(kind, "executive-order"))}))::int`,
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
    )
    .limit(1);
  return last?.id && last.name
    ? {
        president: { id: last.id, name: last.name, orders: last.orders },
        unnamed: 0,
      }
    : { president: null, unnamed: last?.documents ?? 0 };
}

/**
 * The executive orders the current president signed in this term, or null without a document from
 * it that names a president, with the number of documents that do not.
 */
export async function signedOrders(
  db: Db,
): Promise<{ orders: number | null; unnamed: number }> {
  const { president, unnamed } = await currentPresident(db);
  return { orders: president?.orders ?? null, unnamed };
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
  /** Every bill of the Congress by stage. */
  billCounts: StageCount[];
  updated: Date | null;
  sources: string[];
  gaps: DocumentGaps;
}> {
  return inSnapshot(db, async (snapshot) => {
    const page = clampPage(requestedPage);
    const { president, unnamed } = await currentPresident(snapshot);
    const billCounts = await stageCounts(snapshot, { congress });
    const {
      updated: documentsUpdated,
      othersUpdated,
      hasOthers,
      gaps,
    } = await documentsFreshness(snapshot, ["bills"]);
    // Until documents are first loaded, the page is as old as its bills.
    const freshness = {
      ...withDocuments(
        { updated: othersUpdated, sources: ["Congress.gov"] },
        { updated: documentsUpdated, hasOthers },
      ),
      gaps,
    };
    if (!president) {
      return {
        president: null,
        unnamed,
        months: [],
        documents: emptyPage(page),
        billCounts,
        ...freshness,
      };
    }

    const signed = and(
      inTerm,
      eq(presidentialDocuments.presidentId, president.id),
    );
    const month = sql<string>`to_char(${day}, 'YYYY-MM')`;
    const months = await snapshot
      .select({ month, kind: presidentialDocuments.kind, count: count() })
      .from(presidentialDocuments)
      .where(signed)
      .groupBy(month, presidentialDocuments.kind)
      .orderBy(month, presidentialDocuments.kind);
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
      billCounts,
      ...freshness,
    };
  });
}
