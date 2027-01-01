import { and, count, desc, eq, gte, isNotNull, sql } from "drizzle-orm";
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
 * without a document. On the first day of a term both presidents can sign, so of two who signed
 * last on the same day it is the one whose signing began later. Without any signing date it is
 * the one published last.
 */
async function currentPresident(db: Db) {
  const { kind, presidentId, presidentName, signedOn, publishedOn } =
    presidentialDocuments;
  const [president] = await db
    .select({
      id: sql<string>`${presidentId}`,
      name: sql<string>`max(${presidentName})`,
      orders: sql<number>`(count(*) filter (where ${and(inTerm, eq(kind, "executive-order"))}))::int`,
    })
    .from(presidentialDocuments)
    .where(and(isNotNull(presidentId), isNotNull(presidentName)))
    .groupBy(presidentId)
    .having(sql`bool_or(${inTerm})`)
    .orderBy(
      sql`max(${signedOn}) desc nulls last`,
      sql`min(${signedOn}) desc nulls last`,
      sql`max(${publishedOn}) desc`,
      presidentId,
    )
    .limit(1);
  return president ?? null;
}

/** The executive orders the current president signed in this term, or null before any document is loaded. */
export async function signedOrders(db: Db): Promise<number | null> {
  return (await currentPresident(db))?.orders ?? null;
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
  /** The current president's name, or null before any document is loaded. */
  president: string | null;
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
    const president = await currentPresident(snapshot);
    const billCounts = await stageCounts(snapshot, { congress });
    const {
      updated: documentsUpdated,
      othersUpdated,
      gaps,
    } = await documentsFreshness(snapshot, ["bills"]);
    // Until documents are first loaded, the page is as old as its bills.
    const freshness = {
      ...withDocuments(
        { updated: othersUpdated, sources: ["Congress.gov"] },
        documentsUpdated,
      ),
      gaps,
    };
    if (!president) {
      return {
        president: null,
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
      months,
      documents: { items, total, page, pages: Math.ceil(total / PAGE_SIZE) },
      billCounts,
      ...freshness,
    };
  });
}
