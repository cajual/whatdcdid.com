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

// Pages link to these addresses, so each may only be on the site that all 693 documents used on
// 2026-12-31. The slash at the end keeps out hosts that only start with the same name.
const pageSite = "https://www.federalregister.gov/";
const pdfSite = "https://www.govinfo.gov/";

/**
 * A field that a document can lack, which the API gives as null or as an empty text. A value that
 * is malformed is null too, but marked, so that it costs the field and not the document.
 */
const optional = <T>(schema: z.ZodType<T>) =>
  z
    .unknown()
    .optional()
    .transform((value) => {
      if (value === null || value === "") {
        return { value: null, isMalformed: false };
      }
      const { success, data } = schema.safeParse(value);
      return { value: success ? data : null, isMalformed: !success };
    });

const president = z.union([
  z
    .object({ identifier: z.literal(""), name: z.literal("") })
    .transform(() => null),
  z.object({ identifier: text, name: text }),
]);

const presidentialDocument = z
  .object({
    document_number: text,
    title: text,
    subtype: optional(text),
    // Text such as "14444".
    executive_order_number: optional(
      z
        .string()
        .regex(/^\d{1,6}$/)
        .transform(Number),
    ),
    signing_date: optional(z.iso.date()),
    publication_date: z.iso.date(),
    president: optional(president),
    html_url: text.startsWith(pageSite),
    pdf_url: optional(text.startsWith(pdfSite)),
    disposition_notes: optional(text),
    // The address of the document it corrects. Without the field a reprint would count as a
    // second document, so it has to be there. A value of another shape rejects the document:
    // read as a correction, it could leave every document of a list out without a word.
    correction_of: z.union([z.null(), z.string()]),
  })
  // Nothing is signed after it is published, so such a date is a mistake. Believed, it could put
  // the document in a month to come, or make its president the one who signed last.
  .transform((document) =>
    document.signing_date.value !== null &&
    document.signing_date.value > document.publication_date
      ? { ...document, signing_date: { value: null, isMalformed: true } }
      : document,
  )
  .transform((document) => ({
    documentNumber: document.document_number,
    kind: kindsBySubtype.get(document.subtype.value) ?? "other",
    subtype: document.subtype.value,
    title: document.title,
    executiveOrderNumber: document.executive_order_number.value,
    signedOn: document.signing_date.value,
    publishedOn: document.publication_date,
    presidentId: document.president.value?.identifier ?? null,
    presidentName: document.president.value?.name ?? null,
    htmlUrl: document.html_url,
    pdfUrl: document.pdf_url.value,
    dispositionNotes: document.disposition_notes.value,
    /** Whether it corrects or reprints a document published before, under a number of its own. */
    isCorrection:
      document.correction_of !== null && document.correction_of !== "",
    /** How many of the fields that are null here had a value that could not be read. */
    malformedFields: [
      document.subtype,
      document.executive_order_number,
      document.signing_date,
      document.president,
      document.pdf_url,
      document.disposition_notes,
    ].filter(({ isMalformed }) => isMalformed).length,
    /** The columns those fields fill, so that a value stored before can be kept. */
    malformedColumns: [
      ...(document.subtype.isMalformed ? (["subtype", "kind"] as const) : []),
      ...(document.executive_order_number.isMalformed
        ? (["executiveOrderNumber"] as const)
        : []),
      ...(document.signing_date.isMalformed ? (["signedOn"] as const) : []),
      ...(document.president.isMalformed
        ? (["presidentId", "presidentName"] as const)
        : []),
      ...(document.pdf_url.isMalformed ? (["pdfUrl"] as const) : []),
      ...(document.disposition_notes.isMalformed
        ? (["dispositionNotes"] as const)
        : []),
    ],
  }));

export type PresidentialDocument = z.infer<typeof presidentialDocument>;

/**
 * A document that is malformed is null, so that it costs one document and not the list. One
 * without a readable number fails the whole page: nothing else tells whether another page has it
 * too, so the list could not be checked for gaps.
 */
export const documentsPage = z
  .object({
    count: z.number().int(),
    // An empty list has none.
    results: z
      .array(
        z.looseObject({ document_number: text }).transform((item) => ({
          document: presidentialDocument.safeParse(item).data ?? null,
          documentNumber: item.document_number,
        })),
      )
      .default([]),
    next_page_url: z.string().optional(),
  })
  .transform(({ count, results, next_page_url: next }) => ({
    items: results.map(({ document }) => document),
    /** The number of each document that is null in `items`. */
    rejected: results.flatMap(({ document, documentNumber }) =>
      document ? [] : documentNumber,
    ),
    count,
    next,
  }));
