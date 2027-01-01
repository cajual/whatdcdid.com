import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { documentsPage, documentsUrl } from "./schemas";

const fixture = (name: string) =>
  JSON.parse(
    readFileSync(
      new URL(`../../test/fixtures/federal-register/${name}`, import.meta.url),
      "utf8",
    ),
  );
const recorded = fixture("documents.shortened.json");
const [order] = recorded.results;

/** The document that the first recorded one becomes with these fields changed. */
const parsed = (changes: Record<string, unknown>) =>
  documentsPage.parse({ count: 1, results: [{ ...order, ...changes }] })
    .items[0];

test("the address asks for every presidential document published from a day on", () => {
  const url = new URL(documentsUrl("2025-01-20"));
  expect(url.origin + url.pathname).toBe(
    "https://www.federalregister.gov/api/v1/documents.json",
  );
  expect(url.searchParams.getAll("conditions[type][]")).toEqual(["PRESDOCU"]);
  expect(url.searchParams.get("conditions[publication_date][gte]")).toBe(
    "2025-01-20",
  );
  expect(url.searchParams.get("order")).toBe("newest");
  expect(url.searchParams.get("per_page")).toBe("2000");
  expect(url.searchParams.getAll("fields[]").toSorted()).toEqual(
    Object.keys(order).toSorted(),
  );
});

test("an executive order keeps the words of the Federal Register", () => {
  expect(documentsPage.parse(recorded).items[0]).toEqual({
    documentNumber: "2026-25792",
    kind: "executive-order",
    subtype: "Executive Order",
    title:
      "Providing for the Closing of Executive Departments and Agencies of the Federal Government on December 24, 2026",
    executiveOrderNumber: 14444,
    signedOn: "2026-12-11",
    publishedOn: "2026-12-17",
    presidentId: "donald-trump",
    presidentName: "Donald Trump",
    htmlUrl: order.html_url,
    pdfUrl: order.pdf_url,
    dispositionNotes: null,
    isCorrection: false,
    malformedFields: 0,
    malformedColumns: [],
  });
});

test("every recorded document can be read, and only the reprint is a correction", () => {
  const { items, count, next } = documentsPage.parse(recorded);
  expect(count).toBe(12);
  expect(next).toBeUndefined();
  expect(items).not.toContain(null);
  expect(new Set(items.map((item) => item?.kind))).toEqual(
    new Set([
      "executive-order",
      "proclamation",
      "memorandum",
      "determination",
      "notice",
      "presidential-order",
      "other",
    ]),
  );
  expect(
    items
      .filter((item) => item?.isCorrection)
      .map((item) => item?.documentNumber),
  ).toEqual(["R1-2026-03829"]);
  expect(
    items
      .filter((item) => item?.signedOn === null)
      .map((item) => item?.documentNumber),
  ).toEqual(["2026-25681"]);
});

test("a page names the next one, and an empty list has no results at all", () => {
  const first = fixture("documents.per-page-400.p1.json");
  expect(documentsPage.parse(first)).toMatchObject({
    count: 693,
    next: first.next_page_url,
  });
  expect(
    documentsPage.parse(fixture("documents.per-page-400.p2.json")).next,
  ).toBeUndefined();
  expect(documentsPage.parse(fixture("documents.none.json"))).toEqual({
    items: [],
    rejected: [],
    count: 0,
    next: undefined,
  });
});

test.each(["Royal Decree", null])("a subtype %s is another kind", (subtype) => {
  expect(parsed({ subtype })).toMatchObject({ kind: "other", subtype });
});

test("empty notes are no notes", () => {
  const { items } = documentsPage.parse(recorded);
  expect(
    items.find((item) => item?.documentNumber === "2025-09796"),
  ).toMatchObject({ executiveOrderNumber: 14299, dispositionNotes: null });
});

const optional = {
  subtype: { subtype: null },
  executive_order_number: { executiveOrderNumber: null },
  signing_date: { signedOn: null },
  president: { presidentId: null, presidentName: null },
  pdf_url: { pdfUrl: null },
  disposition_notes: { dispositionNotes: null },
};

test.each(Object.entries(optional))(
  "a document without %s is kept, whether it is null or empty",
  (field, expected) => {
    for (const value of [null, ""]) {
      expect(parsed({ [field]: value })).toMatchObject({
        documentNumber: "2026-25792",
        malformedFields: 0,
        ...expected,
      });
    }
  },
);

test("a document can be signed on the day it is published", () => {
  expect(parsed({ signing_date: "2026-12-17" })).toMatchObject({
    signedOn: "2026-12-17",
    malformedFields: 0,
  });
});

test("a president with an empty identifier and name is none", () => {
  expect(parsed({ president: { identifier: "", name: "" } })).toMatchObject({
    presidentId: null,
    malformedFields: 0,
  });
});

test.each([
  ["subtype", 7],
  ["executive_order_number", "14444-A"],
  ["signing_date", "December 11"],
  ["signing_date", "2026-02-30"],
  // The day after the order was published, which no document can be signed on.
  ["signing_date", "2026-12-18"],
  ["signing_date", "2027-12-11"],
  // The API gives every field it was asked for, so one that is absent is not one without a value.
  ["signing_date", undefined],
  ["president", { identifier: "donald-trump" }],
  ["president", { identifier: "", name: "Donald Trump" }],
  ["pdf_url", "http://www.govinfo.gov/a.pdf"],
  ["pdf_url", "javascript:alert(1)"],
  ["pdf_url", "https://example.com/a.pdf"],
  ["pdf_url", "https://www.govinfo.gov.example.com/a.pdf"],
  ["pdf_url", "https://www.govinfo.gov@example.com/a.pdf"],
  ["disposition_notes", "a\u0000b"],
] as const)(
  "a malformed %s, %o, costs the field and not the document, and is counted",
  (field, value) => {
    expect(parsed({ [field]: value })).toMatchObject({
      documentNumber: "2026-25792",
      malformedFields: 1,
      ...optional[field],
    });
  },
);

test("a text in the field for corrections marks one, and an empty one does not", () => {
  expect(parsed({ correction_of: null })?.isCorrection).toBe(false);
  expect(parsed({ correction_of: "" })?.isCorrection).toBe(false);
  expect(parsed({ correction_of: "2026-1" })?.isCorrection).toBe(true);
});

test.each([[[]], [{}], [{ url: "a" }], [false], [0]])(
  "a field for corrections of another shape, %j, rejects the document",
  (value) => {
    // Read as a correction, every document of a list could be left out without a word.
    expect(parsed({ correction_of: value })).toBeNull();
  },
);

test("a document without the field for corrections is rejected", () => {
  // Without the field a reprint would count as a second document.
  expect(parsed({ correction_of: undefined })).toBeNull();
});

test.each([
  { title: null },
  { title: "a\u0000b" },
  { publication_date: "2026-02-30" },
  { publication_date: null },
  { html_url: "javascript:alert(1)" },
  { html_url: "https://example.com/documents/1" },
])(
  "a document with %o is null, and the rest of the list is kept",
  (changes) => {
    const { items } = documentsPage.parse({
      count: 2,
      results: [{ ...order, ...changes }, order],
    });
    expect(items).toEqual([
      null,
      expect.objectContaining({ kind: "executive-order" }),
    ]);
  },
);
