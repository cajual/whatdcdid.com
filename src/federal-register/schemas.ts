import { z } from "zod";
import type { PresidentialDocumentKind } from "../db/schema";

// The Federal Register's list of presidential documents. See
// docs/wiki/integration-federal-register.md.

/**
 * The day the current presidential term began. It must move at the next inauguration, on
 * January 20, 2029: the ingest asks for documents from this day on, and the pages count them.
 */
export const TERM_START = "2025-01-20";

const fields = [
  "document_number",
  "title",
  "subtype",
  "executive_order_number",
  "signing_date",
  "publication_date",
  "president",
  "html_url",
  "pdf_url",
  "disposition_notes",
  "correction_of",
];

/** The first page of the presidential documents published on `day` or later, newest first. */
export function documentsUrl(day: string): string {
  const params = new URLSearchParams([
    ["conditions[type][]", "PRESDOCU"],
    ["conditions[publication_date][gte]", day],
    ["order", "newest"],
    // The most the API accepts. A term should fit in one page: two years had 693 documents.
    ["per_page", "2000"],
    ...fields.map((field) => ["fields[]", field]),
  ]);
  return `https://www.federalregister.gov/api/v1/documents.json?${params}`;
}

const kindsBySubtype = new Map<string | null, PresidentialDocumentKind>([
  ["Executive Order", "executive-order"],
  ["Proclamation", "proclamation"],
  ["Memorandum", "memorandum"],
  ["Determination", "determination"],
  ["Notice", "notice"],
  ["Presidential Order", "presidential-order"],
  ["Other", "other"],
]);

/** Whether the site has a kind for the subtype. Without one the document is stored as `other`. */
export const isKnownSubtype = (subtype: string | null): boolean =>
  kindsBySubtype.has(subtype);

// Postgres text cannot hold a NUL.
const text = z.string().regex(/^[^\0]+$/);
/** Some documents have an empty text where others have null. */
const optionalText = z
  .string()
  .regex(/^[^\0]*$/)
  .nullish()
  .transform((value) => value || null);

const presidentialDocument = z
  .object({
    document_number: text,
    title: text,
    subtype: optionalText,
    // Text such as "14444". An order whose number is anything else is still an order.
    executive_order_number: z
      .string()
      .regex(/^\d{1,6}$/)
      .transform(Number)
      .nullable()
      .catch(null),
    signing_date: z.iso.date().nullable(),
    publication_date: z.iso.date(),
    president: z.object({ identifier: text, name: text }).nullish(),
    // Pages link to these.
    html_url: text.startsWith("https://www.federalregister.gov/"),
    pdf_url: text.startsWith("https://").nullish(),
    disposition_notes: optionalText,
    correction_of: optionalText,
  })
  .transform((document) => ({
    documentNumber: document.document_number,
    kind: kindsBySubtype.get(document.subtype) ?? "other",
    subtype: document.subtype,
    title: document.title,
    executiveOrderNumber: document.executive_order_number,
    signedOn: document.signing_date,
    publishedOn: document.publication_date,
    presidentId: document.president?.identifier ?? null,
    presidentName: document.president?.name ?? null,
    htmlUrl: document.html_url,
    pdfUrl: document.pdf_url ?? null,
    dispositionNotes: document.disposition_notes,
    /** Whether it corrects or reprints a document published before, under a number of its own. */
    isCorrection: document.correction_of !== null,
  }));

export type PresidentialDocument = z.infer<typeof presidentialDocument>;

/**
 * What tells one unreadable document from another: its number, or all of it if even that cannot
 * be read. Two that differ in nothing then count as one, which can fail a run but not hide a gap.
 */
const rejectedKey = (item: unknown): string =>
  z.object({ document_number: text }).safeParse(item).data?.document_number ??
  JSON.stringify(item);

/** A document that is malformed is null, so that it costs one document and not the list. */
export const documentsPage = z
  .object({
    count: z.number().int(),
    // An empty list has none.
    results: z
      .array(
        z.unknown().transform((item) => ({
          document: presidentialDocument.safeParse(item).data ?? null,
          key: rejectedKey(item),
        })),
      )
      .default([]),
    next_page_url: z.string().optional(),
  })
  .transform(({ count, results, next_page_url: next }) => ({
    items: results.map(({ document }) => document),
    /** The key of each document that is null in `items`. */
    rejected: results.flatMap(({ document, key }) => (document ? [] : key)),
    count,
    next,
  }));
