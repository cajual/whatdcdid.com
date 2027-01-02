import { afterAll, beforeEach, expect, test } from "vitest";
import { addBill, addDocument } from "../../test/db/rows";
import { createDb } from "../db/client";
import { ingestRuns } from "../db/schema";
import { chartMonths } from "../lib/president";
import { homePage } from "./home";
import { presidentPage, signedOrders } from "./president";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

const read = (list: Partial<Parameters<typeof presidentPage>[1]> = {}) =>
  presidentPage(db, { congress: 119, page: 1, ...list });
const numbers = async (list?: Parameters<typeof read>[0]) =>
  (await read(list)).documents.items.map(
    ({ documentNumber }) => documentNumber,
  );

beforeEach(async () => {
  await db.execute(
    "truncate table presidential_documents, bills, ingest_runs cascade",
  );
});

afterAll(close);

test("without a document there is no president and no count of orders", async () => {
  expect(await read()).toMatchObject({
    president: null,
    months: [],
    documents: { items: [], total: 0 },
    updated: null,
  });
  expect((await signedOrders(db)).orders).toBeNull();
});

test("the president is the one who signed last, and only their documents of the term count", async () => {
  // Published after the new president's first order, but signed before the term.
  await addDocument(db, "outgoing", {
    presidentId: "a",
    presidentName: "President A",
    signedOn: "2025-01-19",
    publishedOn: "2025-02-24",
  });
  // On the first day of the term, by the president whose term ended on it.
  await addDocument(db, "last day", {
    presidentId: "a",
    presidentName: "President A",
    signedOn: "2025-01-20",
  });
  await addDocument(db, "first", { signedOn: "2025-01-20" });
  await addDocument(db, "second", { signedOn: "2025-01-21" });
  await addDocument(db, "an earlier term", { signedOn: "2021-01-19" });
  await addDocument(db, "nobody", { presidentId: null, presidentName: null });
  expect(await numbers()).toEqual(["second", "first"]);
  expect((await read()).president).toBe("President B");
  expect((await signedOrders(db)).orders).toBe(2);
});

test("a document without a signing date decides who is president only if none has one", async () => {
  const before = { presidentId: "a", presidentName: "President A" };
  // Published after the newest order, and signed on a day that is not known.
  await addDocument(db, "late", {
    ...before,
    signedOn: null,
    publishedOn: "2026-12-30",
  });
  expect((await read()).president).toBe("President A");
  await addDocument(db, "signed", { signedOn: "2026-05-01" });
  expect((await read()).president).toBe("President B");
  await addDocument(db, "unsigned", { signedOn: null });
  await db.execute("update presidential_documents set signed_on = null");
  expect((await read()).president).toBe("President A");
});

test("signing dates from before the term do not make a president the current one", async () => {
  const before = { presidentId: "a", presidentName: "President A" };
  await addDocument(db, "a1", { ...before, signedOn: "2025-01-17" });
  // Of the president before, published last, without a signing date.
  await addDocument(db, "a2", {
    ...before,
    signedOn: null,
    publishedOn: "2025-02-24",
  });
  await addDocument(db, "b1", { signedOn: null, publishedOn: "2025-01-28" });
  expect((await read()).president).toBe("President B");
  expect(await numbers()).toEqual(["b1"]);
});

test("of two who signed last on one day, the president is the one who signed nothing before the term", async () => {
  // The one whose term ended has the later publication, and comes first by identifier.
  await addDocument(db, "last week", {
    presidentId: "a",
    presidentName: "President A",
    signedOn: "2025-01-17",
  });
  await addDocument(db, "last day", {
    presidentId: "a",
    presidentName: "President A",
    signedOn: "2025-01-20",
    publishedOn: "2025-03-01",
  });
  await addDocument(db, "first", {
    signedOn: "2025-01-20",
    publishedOn: "2025-01-28",
  });
  expect(await read()).toMatchObject({
    president: "President B",
    gaps: { otherPresident: 0 },
  });
  expect(await numbers()).toEqual(["first"]);
});

const presidentA = { presidentId: "a", presidentName: "President A" };

test.each([
  ["the newest of all", "2026-12-30"],
  ["between those of the president", "2026-03-15"],
])(
  "one document that names another president, %s, does not change the page",
  async (_, signedOn) => {
    for (const month of ["01", "02", "04", "05"]) {
      await addDocument(db, `b${month}`, { signedOn: `2026-${month}-01` });
    }
    const before = await read();
    expect(before.gaps.otherPresident).toBe(0);
    await addDocument(db, "stray", { ...presidentA, signedOn });
    expect(await read()).toEqual({
      ...before,
      gaps: { ...before.gaps, otherPresident: 1 },
    });
    const home = await homePage(db, {
      now: new Date("2026-12-31T12:00:00Z"),
    });
    expect(home.orders).toBe(4);
    expect(home.gaps.otherPresident).toBe(1);
  },
);

test("a document without a signing date that names another president is counted as one that does", async () => {
  for (const month of ["01", "02", "04", "05"]) {
    await addDocument(db, `b${month}`, { signedOn: `2026-${month}-01` });
  }
  const undated = {
    ...presidentA,
    kind: "memorandum" as const,
    signedOn: null,
    publishedOn: "2026-06-01",
  };
  await addDocument(db, "undated", undated);
  const expected = {
    president: "President B",
    documents: { total: 4 },
    gaps: { otherPresident: 1 },
  };
  expect(await read()).toMatchObject(expected);
  expect((await signedOrders(db)).otherPresident).toBe(1);
  // A change of president explains the dated document, and not when the other was signed.
  await addDocument(db, "dated", { ...presidentA, signedOn: "2025-12-31" });
  expect(await read()).toMatchObject(expected);
});

test("a new president takes over with the second document signed after the last of the one before", async () => {
  for (const day of ["01", "02", "03"]) {
    await addDocument(db, `a${day}`, {
      ...presidentA,
      signedOn: `2026-05-${day}`,
    });
  }
  // On the last day of the president before. One alone could be a mistake in the record.
  await addDocument(db, "b1", { signedOn: "2026-05-03" });
  expect(await read()).toMatchObject({
    president: "President A",
    gaps: { otherPresident: 1 },
  });
  await addDocument(db, "b2", { signedOn: "2026-05-04" });
  expect(await read()).toMatchObject({
    president: "President B",
    documents: { total: 2 },
    gaps: { otherPresident: 0 },
  });
});

test("documents from before the term give no number of orders", async () => {
  await addDocument(db, "a", { signedOn: "2025-01-19" });
  expect((await signedOrders(db)).orders).toBeNull();
});

test("documents of the term without a president are counted, and only if nobody else has one", async () => {
  const nobody = { presidentId: null, presidentName: null };
  await addDocument(db, "a", nobody);
  await addDocument(db, "b", { ...nobody, signedOn: null });
  await addDocument(db, "c", { ...nobody, signedOn: "2025-01-19" });
  await addDocument(db, "d", { signedOn: "2025-01-19" });
  expect(await read()).toMatchObject({ president: null, unnamed: 2 });
  expect(await signedOrders(db)).toEqual({
    orders: null,
    months: [],
    unnamed: 2,
    otherPresident: 0,
  });
  await addDocument(db, "e");
  expect(await read()).toMatchObject({ president: "President B", unnamed: 0 });
  expect(await signedOrders(db)).toEqual({
    orders: 1,
    months: [{ month: "2026-05", kind: "executive-order", count: 1 }],
    unnamed: 0,
    otherPresident: 0,
  });
});

test("a president without a name is not shown", async () => {
  await addDocument(db, "a", { presidentName: null });
  expect((await read()).president).toBeNull();
  expect((await signedOrders(db)).orders).toBeNull();
});

test("the documents are counted by month and kind, by the day published without one signed", async () => {
  await addDocument(db, "a", { signedOn: "2025-01-31" });
  await addDocument(db, "b", { signedOn: "2025-01-20" });
  await addDocument(db, "c", { signedOn: "2025-02-01", kind: "notice" });
  await addDocument(db, "d", {
    signedOn: null,
    publishedOn: "2025-03-02",
    kind: "memorandum",
  });
  const { months, documents } = await read({ kind: "notice" });
  // Whatever the filter.
  expect(months).toEqual([
    { month: "2025-01", kind: "executive-order", count: 2 },
    { month: "2025-02", kind: "notice", count: 1 },
    { month: "2025-03", kind: "memorandum", count: 1 },
  ]);
  expect(documents).toMatchObject({ total: 1, pages: 1 });
  expect((await signedOrders(db)).orders).toBe(2);
});

test("the list is newest first, and one day's documents always have the same order", async () => {
  await addDocument(db, "2026-1", {
    signedOn: "2026-05-01",
    executiveOrderNumber: 9,
  });
  await addDocument(db, "2026-2", {
    signedOn: "2026-05-01",
    executiveOrderNumber: 10,
  });
  await addDocument(db, "2026-3", { signedOn: "2026-05-01", kind: "notice" });
  await addDocument(db, "2026-4", { signedOn: "2026-05-01", kind: "notice" });
  await addDocument(db, "2026-5", {
    signedOn: null,
    publishedOn: "2026-05-02",
  });
  await addDocument(db, "2026-6", { signedOn: "2026-05-03" });
  const all = ["2026-6", "2026-5", "2026-2", "2026-1", "2026-4", "2026-3"];
  expect(await numbers()).toEqual(all);
  expect(await numbers({ kind: "notice" })).toEqual(["2026-4", "2026-3"]);
});

test("a page has 50 documents, and one past the end none", async () => {
  for (let index = 1; index <= 51; index += 1) {
    await addDocument(db, `2026-${String(index).padStart(2, "0")}`);
  }
  expect(await numbers()).toHaveLength(50);
  expect(await numbers({ page: 2 })).toEqual(["2026-01"]);
  expect((await read({ page: 3 })).documents).toMatchObject({
    items: [],
    total: 51,
    page: 3,
    pages: 2,
  });
});

test("the bills are those of the Congress asked for", async () => {
  await addBill(db, "hr", 1, { stage: "law" });
  await addBill(db, "hr", 2, { stage: "vetoed" });
  await addBill(db, "hr", 1, { stage: "law", congress: 118 });
  expect((await read()).billCounts).toEqual([
    { stage: "law", count: 1, awaitingUpdate: 0 },
    { stage: "vetoed", count: 1, awaitingUpdate: 0 },
  ]);
  // A number no Congress can have.
  expect((await read({ congress: 0.5 })).billCounts).toEqual([]);
});

test("the page is as old as the older of its sources, and names the documents' once loaded", async () => {
  const older = new Date("2026-12-01T00:00:00Z");
  const newer = new Date("2026-12-02T00:00:00Z");
  const run = (source: string, at: Date) => ({
    source,
    status: "succeeded" as const,
    startedAt: at,
    finishedAt: at,
  });
  await db.insert(ingestRuns).values(run("bills", newer));
  expect(await read()).toMatchObject({
    updated: newer,
    sources: ["Congress.gov"],
  });
  await db.insert(ingestRuns).values(run("presidential-documents", older));
  expect(await read()).toMatchObject({
    updated: older,
    sources: ["Congress.gov", "Federal Register"],
  });
});

test("before anything is loaded the page names no source, and bills are one without a finished run", async () => {
  expect(await read()).toMatchObject({ updated: null, sources: [] });
  await addBill(db, "hr", 1, { stage: "law" });
  expect(await read()).toMatchObject({
    updated: null,
    sources: ["Congress.gov"],
  });
});

test("the gaps are those of the last run that succeeded, also for the home page", async () => {
  const run = (
    day: number,
    status: "succeeded" | "failed",
    summary: Record<string, number>,
  ) => {
    const at = new Date(Date.UTC(2026, 11, day));
    return {
      source: "presidential-documents",
      status,
      startedAt: at,
      finishedAt: at,
      summary,
    };
  };
  const none = {
    rejected: 0,
    malformed: 0,
    unlisted: 0,
    unknownSubtypes: 0,
    withoutPresident: 0,
    otherPresident: 0,
  };
  expect((await read()).gaps).toEqual(none);
  // A run from before the fields existed says nothing.
  await db.insert(ingestRuns).values(run(1, "succeeded", { rejected: 4 }));
  expect((await read()).gaps).toEqual({ ...none, rejected: 4 });
  const same = {
    rejected: 1,
    unlisted: 3,
    unknownSubtypes: 4,
    withoutPresident: 5,
  };
  const summary = {
    ...same,
    // Two of these, such as a link to a PDF, change no number.
    malformedFields: 8,
    malformedSubtypes: 1,
    malformedSigningDates: 2,
    malformedPresidents: 3,
  };
  const gaps = { ...none, ...same, malformed: 6 };
  await db
    .insert(ingestRuns)
    .values([run(2, "succeeded", summary), run(3, "failed", {})]);
  expect((await read()).gaps).toEqual(gaps);
  const home = await homePage(db, {
    now: new Date("2026-12-15T12:00:00Z"),
  });
  expect(home.gaps).toEqual(gaps);
});

test("every document that counts is in a month of the chart", async () => {
  await addDocument(db, "a", { signedOn: "2025-01-20" });
  await addDocument(db, "b", { signedOn: "2026-12-31" });
  await addDocument(db, "c", { signedOn: null, publishedOn: "2026-12-31" });
  const { months, documents } = await read();
  const shown = chartMonths(months, new Date("2026-12-31T23:59:59Z"));
  expect(documents.total).toBe(3);
  expect(shown.reduce((sum, { total }) => sum + total, 0)).toBe(3);
});

test("with only the documents loaded, both pages have their time and name only their source", async () => {
  const at = new Date("2026-12-01T00:00:00Z");
  await db.insert(ingestRuns).values({
    source: "presidential-documents",
    status: "succeeded",
    startedAt: at,
    finishedAt: at,
  });
  expect(await read()).toMatchObject({
    updated: at,
    sources: ["Federal Register"],
  });
  const home = await homePage(db, {
    now: new Date("2026-12-15T12:00:00Z"),
  });
  expect(home).toMatchObject({
    lastUpdated: at,
    sources: ["Federal Register"],
  });
});

test("with one of the other sources never loaded, the pages keep saying so and name them all", async () => {
  const at = new Date("2026-12-01T00:00:00Z");
  await db.insert(ingestRuns).values(
    ["presidential-documents", "votes"].map((source) => ({
      source,
      status: "succeeded" as const,
      startedAt: at,
      finishedAt: at,
    })),
  );
  const home = () =>
    homePage(db, {
      now: new Date("2026-12-15T12:00:00Z"),
    });
  // Neither bills nor members.
  expect(await home()).toMatchObject({
    lastUpdated: null,
    sources: ["Congress.gov", "Senate.gov", "Federal Register"],
  });
  await db.insert(ingestRuns).values({
    source: "bills",
    status: "succeeded",
    startedAt: at,
    finishedAt: at,
  });
  // Bills, but not members.
  expect((await home()).lastUpdated).toBeNull();
  expect((await home()).sources).toContain("Congress.gov");
  await db.execute("delete from ingest_runs where source = 'votes'");
  expect((await home()).lastUpdated).toBeNull();
  expect((await home()).sources).toContain("Congress.gov");
});

const factsOf = async () => (await read()).facts;

test("the facts about the term name the busiest day, unless two have as many", async () => {
  await addDocument(db, "a", { signedOn: "2025-01-20" });
  await addDocument(db, "b", { signedOn: "2025-01-20" });
  await addDocument(db, "c", { signedOn: "2025-02-01" });
  // None of these has a day on which it was signed in this term by this president.
  for (const name of ["d", "e", "f"]) {
    await addDocument(db, name, { signedOn: null, publishedOn: "2025-03-01" });
    await addDocument(db, `before ${name}`, { signedOn: "2025-01-10" });
  }
  expect((await factsOf())?.busiestDay).toEqual({
    day: "2025-01-20",
    count: 2,
  });
  await addDocument(db, "g", { signedOn: "2025-02-01" });
  expect((await factsOf())?.busiestDay).toBeNull();
});

test("without any signing date there is no busiest day", async () => {
  await addDocument(db, "a", { signedOn: null });
  expect(await factsOf()).toEqual({
    busiestDay: null,
    emergencyNotices: 0,
    revokingOrders: 0,
  });
});

test("the facts count notices that continue an emergency and orders that revoke, on every day", async () => {
  const notice = { kind: "notice" as const };
  const continues = "Continuation of the National Emergenc";
  await addDocument(db, "n1", { ...notice, title: `${continues}y on A` });
  await addDocument(db, "n2", {
    ...notice,
    title: `${continues}ies on B`,
    signedOn: "2025-03-01",
  });
  await addDocument(db, "n3", { ...notice, title: "On Declaring One" });
  // Another kind with such a title.
  await addDocument(db, "n4", { kind: "other", title: `${continues}y on C` });
  for (const [index, dispositionNotes] of [
    "Revokes: EO 1, May 1, 2020",
    "See: EO 2\r\nRevokes in part: EO 3",
    "Revoked by: EO 4",
    "See: EO 5",
    null,
    "See: EO 7\n \t Revokes: EO 8",
  ].entries()) {
    await addDocument(db, `o${index}`, {
      dispositionNotes,
      signedOn: `2025-04-0${index + 1}`,
    });
  }
  await addDocument(db, "m", {
    kind: "memorandum",
    dispositionNotes: "Revokes: EO 6",
  });
  expect(await factsOf()).toMatchObject({
    emergencyNotices: 2,
    revokingOrders: 3,
  });
});
