import { expect, test } from "vitest";
import { presidentialDocumentKinds } from "../db/schema";
import type { MonthCount } from "../queries/president";
import {
  billOutcomes,
  chartDescription,
  chartMonths,
  countOf,
  documentGapSentences,
  documentLabel,
  documentsHeading,
  formatMonth,
  kindDefinitions,
  kindWords,
  monthLabels,
  noPresidentSentences,
  notesOf,
  parsePresidentParams,
  presidentPath,
} from "./president";

const months: MonthCount[] = [
  { month: "2025-01", kind: "executive-order", count: 45 },
  { month: "2025-01", kind: "notice", count: 2 },
  { month: "2025-03", kind: "memorandum", count: 1 },
  { month: "2025-03", kind: "proclamation", count: 3 },
];
const march = new Date("2025-03-31T12:00:00Z");

test("the address leaves out what is not in force", () => {
  expect(presidentPath({})).toBe("/president");
  expect(presidentPath({ page: 1 })).toBe("/president");
  expect(presidentPath({ kind: "notice", congress: 119, page: 2 })).toBe(
    "/president?kind=notice&congress=119&page=2",
  );
});

test.each([
  ["kind=executive-order&page=3", { kind: "executive-order", page: 3 }],
  ["kind=decree&page=0", { kind: undefined, page: 1 }],
  ["kind=", { kind: undefined, page: 1 }],
  ["", { kind: undefined, page: 1 }],
])("the query %o is read as %o", (query, expected) => {
  expect(parsePresidentParams(new URLSearchParams(query))).toEqual(expected);
});

test("each kind has its words, and a definition", () => {
  for (const kind of presidentialDocumentKinds) {
    expect(kindDefinitions[kind], kind).toMatch(/^[A-Z].+\.$/);
  }
  expect(kindWords["executive-order"].many).toBe("Executive orders");
});

test("only an executive order with a number is named by it", () => {
  const order = {
    kind: "executive-order",
    executiveOrderNumber: 14444,
  } as const;
  expect(documentLabel(order)).toBe("Executive Order 14444");
  expect(documentLabel({ ...order, executiveOrderNumber: null })).toBe(
    "Executive order",
  );
  expect(documentLabel({ kind: "notice", executiveOrderNumber: null })).toBe(
    "Notice",
  );
});

test("a count is that of a kind, or of all of them", () => {
  expect(countOf(months)).toBe(51);
  expect(countOf(months, "proclamation")).toBe(3);
  expect(countOf(months, "other")).toBe(0);
});

test("the count of the list has the word for its kind", () => {
  expect(documentsHeading(51)).toBe("51 documents");
  expect(documentsHeading(1)).toBe("1 document");
  expect(documentsHeading(1298, "executive-order")).toBe(
    "1,298 executive orders",
  );
  expect(documentsHeading(1, "other")).toBe("1 other document");
});

test("the chart has every month of the term, also one without a document", () => {
  expect(chartMonths(months, march)).toEqual([
    { month: "2025-01", counts: [45, 0, 2], total: 47 },
    { month: "2025-02", counts: [0, 0, 0], total: 0 },
    { month: "2025-03", counts: [0, 3, 1], total: 4 },
  ]);
  const later = chartMonths(months, new Date("2026-12-31T23:00:00Z"));
  expect(later).toHaveLength(24);
  expect(later.at(-1)?.month).toBe("2026-12");
  // A month that is counted is in the chart, even if this clock has not reached it.
  const early = chartMonths(months, new Date("2025-01-31T00:00:00Z"));
  expect(early.reduce((sum, { total }) => sum + total, 0)).toBe(
    countOf(months),
  );
});

test("the chart in words gives its range and its highest month", () => {
  expect(chartDescription(chartMonths(months, march))).toBe(
    "Bar chart of the documents signed in each month from January 2025 to March 2025. Each bar has a part for executive orders, one for proclamations, and one for all other kinds. A document without a signing date is in the month it was published. The month with the most was January 2025, with 47: executive orders 45, proclamations 0, all other kinds 2.",
  );
});

test("of several months with the most, the chart in words names the last and says there are others", () => {
  const tied: MonthCount[] = [
    { month: "2025-01", kind: "notice", count: 3 },
    { month: "2025-02", kind: "executive-order", count: 3 },
    { month: "2025-03", kind: "notice", count: 1 },
  ];
  expect(
    chartDescription(chartMonths(tied, new Date("2025-03-15T00:00:00Z"))),
  ).toMatch(
    / One of the months with the most was February 2025, with 3: executive orders 3, proclamations 0, all other kinds 0\.$/,
  );
});

test("months are named in full, and an axis names one in six or one in twelve", () => {
  expect(formatMonth("2025-01")).toBe("January 2025");
  const labels = (count: number) =>
    monthLabels(
      Array.from(
        { length: count },
        (_, index) =>
          `${2025 + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`,
      ),
    );
  expect(labels(24)).toEqual([
    { index: 0, text: "Jan 2025" },
    { index: 6, text: "Jul 2025" },
    { index: 12, text: "Jan 2026" },
    { index: 18, text: "Jul 2026" },
  ]);
  expect(labels(48).map(({ index }) => index)).toEqual([0, 12, 24, 36]);
  // A label at the right edge would leave the chart, so it waits for room.
  expect(labels(22).at(-1)?.index).toBe(12);
  expect(labels(23).at(-1)?.index).toBe(18);
  // From here one in six would run together at 320 pixels.
  expect(labels(25).map(({ index }) => index)).toEqual([0, 12]);
  expect(labels(29).at(-1)?.index).toBe(12);
  expect(labels(30).at(-1)?.index).toBe(24);
  expect(labels(1).map(({ index }) => index)).toEqual([0]);
});

test("the notes are given line by line, and long ones are folded", () => {
  expect(notesOf(null)).toBeNull();
  expect(notesOf("Amends: EO 1\r\nSee: EO 2\r\n")).toEqual({
    lines: ["Amends: EO 1", "See: EO 2"],
    isLong: false,
  });
  expect(notesOf(`See: ${"EO 1; ".repeat(40)}`)?.isLong).toBe(true);
});

test("a bill that became law over a veto counts as a law, and each count has its list", () => {
  expect(
    billOutcomes(119, [
      { stage: "law", count: 80 },
      { stage: "veto-overridden", count: 1 },
      { stage: "vetoed", count: 2 },
      { stage: "in-committee", count: 900 },
    ]),
  ).toMatchObject([
    {
      label: "Became law",
      count: 81,
      href: "/bills?congress=119&stage=became-law#list",
    },
    {
      label: "Vetoed",
      count: 2,
      href: "/bills?congress=119&stage=vetoed#list",
    },
  ]);
  expect(
    billOutcomes(119, [{ stage: "pocket-vetoed", count: 1 }]).at(-1),
  ).toMatchObject({ label: "Pocket vetoed", count: 1 });
});

test("each way in which the numbers can be off has one text, and only if it happened", () => {
  const none = {
    rejected: 0,
    malformed: 0,
    unlisted: 0,
    unknownSubtypes: 0,
    withoutPresident: 0,
    otherPresident: 0,
  };
  const all = (count: number) => ({
    rejected: count,
    malformed: count,
    unlisted: count,
    unknownSubtypes: count,
    withoutPresident: count,
    otherPresident: count,
  });
  expect(documentGapSentences(none, "president")).toEqual([]);
  expect(documentGapSentences(all(1), "president")).toEqual([
    "1 document in the Federal Register's list could not be read, so the numbers of documents may be up to 1 too low.",
    "1 detail of a document (its kind, signing date, or president) could not be read, so the numbers of documents may be off by up to 1.",
    "The Federal Register no longer lists 1 document stored here, or lists it as a correction of another, so the numbers of documents may be up to 1 too high.",
    "1 document has no kind, or one this site does not know, so it is under “Other documents” if it counts here. If it belongs to another kind, the number of that kind may be 1 too low.",
    "1 document names no president and is not counted, so the numbers of documents may be up to 1 too low.",
    "1 document from the current term names another president and is not counted, so the numbers of documents may be up to 1 too low.",
  ]);
  expect(documentGapSentences(all(1200), "president")).toEqual([
    "1,200 documents in the Federal Register's list could not be read, so the numbers of documents may be up to 1,200 too low.",
    "1,200 details of documents (kinds, signing dates, or presidents) could not be read, so the numbers of documents may be off by up to 1,200.",
    "The Federal Register no longer lists 1,200 documents stored here, or lists them as corrections of others, so the numbers of documents may be up to 1,200 too high.",
    "1,200 documents have no kind, or one this site does not know, so those that count here are under “Other documents”. If some belong to other kinds, the numbers of those kinds may be too low, by up to 1,200 in all.",
    "1,200 documents name no president and are not counted, so the numbers of documents may be up to 1,200 too low.",
    "1,200 documents from the current term name another president and are not counted, so the numbers of documents may be up to 1,200 too low.",
  ]);
  // The home page has only the number of executive orders, and no "Other documents".
  const unknown = (count: number) =>
    documentGapSentences({ ...none, unknownSubtypes: count }, "home");
  expect(unknown(1)).toEqual([
    "1 document has no kind, or one this site does not know, and is not counted as an executive order. If it is one, the number of executive orders may be 1 too low.",
  ]);
  expect(unknown(3)).toEqual([
    "3 documents have no kind, or one this site does not know, and are not counted as executive orders. If some are, the number of executive orders may be up to 3 too low.",
  ]);
  expect(documentGapSentences({ ...none, rejected: 2 }, "home")).toEqual([
    "2 documents in the Federal Register's list could not be read, so the number of executive orders may be up to 2 too low.",
  ]);
});

test("without a president, the reasons are what is stored without one and what could not be read", () => {
  expect(noPresidentSentences(0, 0)).toEqual([]);
  expect(noPresidentSentences(1, 1)).toEqual([
    "1 document from the current term is stored here without the name of a president that this site could read, so it is not shown.",
    "1 document in the Federal Register's list could not be read, and it may be from the current term.",
  ]);
  expect(noPresidentSentences(1200, 2)).toEqual([
    "1,200 documents from the current term are stored here without the name of a president that this site could read, so they are not shown.",
    "2 documents in the Federal Register's list could not be read, and some may be from the current term.",
  ]);
});
