import { readFileSync } from "node:fs";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeEach, expect, test } from "vitest";
import { createCongressClient } from "../../congress/client";
import { createDb } from "../../db/client";
import { presidentialDocuments } from "../../db/schema";
import { runSource } from "../run";
import { presidentialDocuments as source } from "./presidential-documents";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

const now = new Date("2026-12-31T12:00:00Z");
const later = new Date("2026-12-31T12:30:00Z");
const deadline = new Date("2026-12-31T12:50:00Z");

const recorded = JSON.parse(
  readFileSync(
    new URL(
      "../../../test/fixtures/federal-register/documents.shortened.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
const all: Record<string, unknown>[] = recorded.results;
const [order = {}] = all;

const answer = (results: unknown[], more: object = {}) => ({
  count: results.length,
  results,
  ...more,
});

/** Runs the source once. Each request gets the next answer. */
async function run(answers: unknown[], at = now, clock = at) {
  const requests: string[] = [];
  const result = await runSource(
    {
      db,
      clock: () => clock,
      fetch: async (input) => {
        requests.push(String(input));
        const body = answers[requests.length - 1];
        return body === undefined
          ? new Response("", { status: 503 })
          : Response.json(body);
      },
      // The source has no budget, so a request to Congress.gov would fail.
      createCongressClient: (budget) =>
        createCongressClient({ fetch, apiKey: "unused", budget }),
      secrets: [],
      deadline,
    },
    source,
  );
  return { ...result, requests };
}

const stored = () =>
  db
    .select()
    .from(presidentialDocuments)
    .orderBy(asc(presidentialDocuments.documentNumber));
const numbers = async () =>
  (await stored()).map(({ documentNumber }) => documentNumber);

beforeEach(async () => {
  await db.execute("truncate table presidential_documents, ingest_runs");
});

afterAll(close);

test("a run stores every document but the reprint of one", async () => {
  const { status, summary, requests } = await run([recorded]);
  expect(status).toBe("succeeded");
  expect(summary).toEqual({
    listed: 12,
    stored: 11,
    unchanged: 0,
    rejected: 0,
    malformedFields: 0,
    malformedSubtypes: 0,
    malformedSigningDates: 0,
    malformedPresidents: 0,
    corrections: 1,
    unlisted: 0,
    unknownSubtypes: 0,
    withoutPresident: 0,
    requests: 1,
  });
  expect(
    new URL(requests[0] ?? "").searchParams.get(
      "conditions[publication_date][gte]",
    ),
  ).toBe("2025-01-20");
  expect(await numbers()).not.toContain("R1-2026-03829");
  expect((await stored()).at(-1)).toEqual({
    documentNumber: "2026-25792",
    kind: "executive-order",
    subtype: "Executive Order",
    title: order.title,
    executiveOrderNumber: 14444,
    signedOn: "2026-12-11",
    publishedOn: "2026-12-17",
    presidentId: "donald-trump",
    presidentName: "Donald Trump",
    htmlUrl: order.html_url,
    pdfUrl: order.pdf_url,
    dispositionNotes: null,
    fetchedAt: now,
  });
});

test("a second run writes only what changed, and deletes nothing that is no longer listed", async () => {
  await run([recorded]);
  const changed = { ...order, disposition_notes: "Revoked by: EO 14445" };
  const { summary } = await run([answer([changed, all[1]])], later);
  expect(summary).toMatchObject({
    listed: 2,
    stored: 1,
    unchanged: 1,
    unlisted: 9,
  });
  const rows = await stored();
  expect(rows).toHaveLength(11);
  expect(rows.at(-1)).toMatchObject({
    dispositionNotes: "Revoked by: EO 14445",
    fetchedAt: later,
  });
  expect(rows.at(-2)?.fetchedAt).toEqual(now);
});

test("the run follows the next page, and counts a document on both pages once", async () => {
  const next =
    "https://www.federalregister.gov/api/v1/documents?page=2&per_page=1000";
  const { summary, requests } = await run([
    answer(all.slice(0, 2), { count: 3, next_page_url: next }),
    answer(all.slice(1, 3), { count: 3 }),
  ]);
  expect(requests[1]).toBe(next);
  expect(summary).toMatchObject({ listed: 3, stored: 3, requests: 2 });
});

const nextPage = "https://www.federalregister.gov/api/v1/documents?page=2";

test("a document on two pages does not stand in for a missing one", async () => {
  const { status, error } = await run([
    answer(all.slice(0, 2), { count: 4, next_page_url: nextPage }),
    answer(all.slice(1, 3), { count: 4 }),
  ]);
  expect(status).toBe("failed");
  expect(error).toContain("the list has 3 of its 4 documents");
  expect(await stored()).toEqual([]);
});

test("neither does an unreadable one on two pages", async () => {
  const unreadable = { ...order, document_number: "a", title: null };
  const { status, error } = await run([
    answer([order, unreadable], { count: 3, next_page_url: nextPage }),
    answer([unreadable], { count: 3 }),
  ]);
  expect(status).toBe("failed");
  expect(error).toContain("the list has 2 of its 3 documents");
});

test.each([
  ["missing", {}],
  ["empty", { ...order, document_number: "" }],
  ["null", { ...order, document_number: null }],
  ["in something that is not a document", null],
])(
  "a number that is %s fails the run, because the document could be on another page too",
  async (_, item) => {
    const { status, error } = await run([
      answer([item], { count: 2, next_page_url: nextPage }),
      answer([order], { count: 2 }),
    ]);
    expect(status).toBe("failed");
    expect(error).toContain("does not match the schema at results.0");
    expect(await stored()).toEqual([]);
  },
);

test("a document that is readable on one of two pages is stored and not rejected", async () => {
  const unreadable = { ...order, title: null };
  for (const pages of [
    [order, unreadable],
    [unreadable, order],
  ]) {
    const { summary } = await run([
      answer(pages.slice(0, 1), { count: 1, next_page_url: nextPage }),
      answer(pages.slice(1), { count: 1 }),
    ]);
    expect(summary).toMatchObject({ listed: 1, rejected: 0 });
  }
  expect(await numbers()).toEqual(["2026-25792"]);
});

test("a run that reaches the deadline between two pages fails and stores nothing", async () => {
  const next = "https://www.federalregister.gov/api/v1/documents?page=2";
  const { status, error, requests } = await run(
    [answer(all.slice(0, 2), { count: 3, next_page_url: next })],
    now,
    deadline,
  );
  expect(status).toBe("failed");
  expect(error).toContain("the deadline passed after page 1 of the list");
  expect(requests).toHaveLength(1);
  expect(await stored()).toEqual([]);
});

test("a list of one page is complete, however late it is", async () => {
  const { status, summary } = await run([recorded], now, deadline);
  expect(status).toBe("succeeded");
  expect(summary).toMatchObject({ stored: 11 });
});

test("a list in which every document is a correction fails the run", async () => {
  await run([answer(all)]);
  const before = await stored();
  const { status, error } = await run(
    [answer(all.map((each) => ({ ...each, correction_of: "2026-1" })))],
    later,
  );
  expect(status).toBe("failed");
  expect(error).toContain("every one of the");
  expect(await stored()).toEqual(before);
});

test("a stored document that is now a correction is counted as unlisted, and an unreadable one is not", async () => {
  const [, second = {}, third = {}] = all;
  await run([answer([order, second, third])]);
  // From before the term, so the list never has it.
  await db
    .update(presidentialDocuments)
    .set({ publishedOn: "2025-01-19" })
    .where(eq(presidentialDocuments.documentNumber, "2026-25792"));
  const { summary } = await run(
    [
      answer([
        { ...second, correction_of: "2026-1" },
        { ...third, title: null },
        all[3],
      ]),
    ],
    later,
  );
  expect(summary).toMatchObject({ corrections: 1, rejected: 1, unlisted: 1 });
  expect(await stored()).toHaveLength(4);
});

test("a malformed optional field is stored as null and counted, and the document is kept", async () => {
  const { summary } = await run([
    answer([
      { ...order, pdf_url: "ftp://a", signing_date: "soon" },
      { ...order, document_number: "a", pdf_url: "", signing_date: "" },
    ]),
  ]);
  expect(summary).toMatchObject({
    stored: 2,
    rejected: 0,
    malformedFields: 2,
  });
  const empty = { signedOn: null, pdfUrl: null };
  expect(await stored()).toEqual([
    expect.objectContaining(empty),
    expect.objectContaining(empty),
  ]);
});

test("a value that can no longer be read does not replace the one stored", async () => {
  await run([answer([order])]);
  const before = await stored();
  const { status, summary } = await run(
    [
      answer([
        {
          ...order,
          subtype: 7,
          executive_order_number: "none",
          signing_date: "soon",
          president: { identifier: "a" },
          pdf_url: "ftp://a",
          disposition_notes: 7,
        },
      ]),
    ],
    later,
  );
  expect(status).toBe("succeeded");
  expect(summary).toMatchObject({
    stored: 0,
    unchanged: 1,
    malformedFields: 6,
  });
  expect(await stored()).toEqual(before);
});

test("a stored signing date later than the new publication date is not kept", async () => {
  await run([answer([{ ...order, signing_date: "2026-12-17" }])]);
  const moved = { ...order, publication_date: "2026-12-16" };
  await run([answer([{ ...moved, signing_date: "soon" }])], later);
  expect(await stored()).toEqual([
    expect.objectContaining({ signedOn: null, publishedOn: "2026-12-16" }),
  ]);
});

test("a document published later than tomorrow is rejected, and one stored before stays", async () => {
  await run([answer([order, { ...order, document_number: "a" }])]);
  const { summary } = await run(
    [
      answer([
        { ...order, publication_date: "2027-01-01" },
        { ...order, document_number: "a", publication_date: "2027-01-02" },
        { ...order, document_number: "b", publication_date: "2062-12-17" },
      ]),
    ],
    later,
  );
  expect(summary).toMatchObject({ listed: 3, rejected: 2, unlisted: 0 });
  expect(
    (await stored()).map((row) => [row.documentNumber, row.publishedOn]),
  ).toEqual(
    expect.arrayContaining([
      [order.document_number, "2027-01-01"],
      ["a", order.publication_date],
    ]),
  );
});

test("a field that is now empty does replace the one stored", async () => {
  await run([answer([order])]);
  await run([answer([{ ...order, pdf_url: "", signing_date: null }])], later);
  expect(await stored()).toEqual([
    expect.objectContaining({ signedOn: null, pdfUrl: null }),
  ]);
});

test("a malformed document, a new subtype, and a missing president are counted", async () => {
  const { summary } = await run([
    answer([
      order,
      { ...order, document_number: "a", title: null },
      { ...order, document_number: "b", subtype: "Royal Decree" },
      { ...order, document_number: "c", president: null },
    ]),
  ]);
  expect(summary).toMatchObject({
    listed: 4,
    stored: 3,
    rejected: 1,
    unknownSubtypes: 1,
    withoutPresident: 1,
  });
  expect(
    (await stored()).find(({ subtype }) => subtype === "Royal Decree"),
  ).toMatchObject({ kind: "other" });
});

test.each([
  [
    "no usable document",
    [answer([{ document_number: "a" }, { document_number: "b" }])],
    "none of the 2 listed documents could be read",
  ],
  [
    "fewer documents than it counts",
    [answer([order], { count: 5 })],
    "the list has 1 of its 5 documents",
  ],
  ["an empty list", [{ count: 0 }], "the list has no documents"],
  ["an error", [], "GET /api/v1/documents.json: 503"],
  [
    "a next page that fails",
    [
      answer([order], {
        count: 2,
        next_page_url:
          "https://www.federalregister.gov/api/v1/documents?page=2",
      }),
    ],
    "GET /api/v1/documents: 503",
  ],
  [
    "a next page elsewhere",
    [answer([order], { count: 2, next_page_url: "https://example.com/" })],
    "is not on https://www.federalregister.gov/api/v1/",
  ],
])("%s fails the run and changes nothing", async (_, answers, error) => {
  await run([recorded]);
  const before = await stored();
  const result = await run(answers, later);
  expect(result.status).toBe("failed");
  expect(result.error).toContain(error);
  expect(await stored()).toEqual(before);
});

test("a list whose pages never end fails the run", async () => {
  const next = "https://www.federalregister.gov/api/v1/documents?page=2";
  const { status, error, requests } = await run(
    Array.from({ length: 30 }, () => answer([order], { next_page_url: next })),
  );
  expect(status).toBe("failed");
  expect(error).toContain("more than 20 pages");
  expect(requests).toHaveLength(20);
});

test("the malformed fields that can change a number are counted one by one, and only once", async () => {
  const { summary } = await run([
    answer([
      { ...order, subtype: 7, signing_date: "2027-12-11", president: "x" },
      { ...order, document_number: "a", signing_date: "soon" },
      { ...order, document_number: "b", pdf_url: "ftp://a" },
      { ...order, document_number: "c", subtype: "Royal Decree" },
      { ...order, document_number: "d", president: null },
      // It counts nowhere, so its kind is missing from no number.
      {
        ...order,
        document_number: "e",
        president: null,
        subtype: "Royal Decree",
      },
    ]),
  ]);
  expect(summary).toMatchObject({
    malformedFields: 5,
    malformedSubtypes: 1,
    malformedSigningDates: 2,
    malformedPresidents: 1,
    // Not the first document, whose kind and president could not be read.
    unknownSubtypes: 1,
    withoutPresident: 2,
  });
});
