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

test("an order without a usable number keeps its place without one", () => {
  expect(parsed({ executive_order_number: null })?.executiveOrderNumber).toBe(
    null,
  );
  expect(
    parsed({ executive_order_number: "14444-A" })?.executiveOrderNumber,
  ).toBe(null);
});

test("empty notes are no notes", () => {
  const { items } = documentsPage.parse(recorded);
  expect(
    items.find((item) => item?.documentNumber === "2025-09796"),
  ).toMatchObject({ executiveOrderNumber: 14299, dispositionNotes: null });
});

test("a document can lack a president, a PDF, and a signing date", () => {
  expect(
    parsed({ president: null, pdf_url: null, signing_date: null }),
  ).toMatchObject({
    presidentId: null,
    presidentName: null,
    pdfUrl: null,
    signedOn: null,
  });
});

test.each([
  { document_number: "" },
  { title: null },
  { title: "a\u0000b" },
  { publication_date: "2026-02-30" },
  { publication_date: null },
  { signing_date: "December 11" },
  { html_url: "javascript:alert(1)" },
  { html_url: "https://example.com/documents/1" },
  { pdf_url: "http://www.govinfo.gov/a.pdf" },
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
