import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { addJudgment, addOpinion } from "../../test/db/courts";
import {
  addBill,
  addDocument,
  addMember,
  democrat,
  listedOnly,
  reserved,
} from "../../test/db/rows";
import { treasuryRecords } from "../../test/treasury";
import type { StoredVote } from "../congress/votes";
import { createDb } from "../db/client";
import { ingestRuns } from "../db/schema";
import { storeTreasury } from "../ingest/sources/treasury";
import { storeVote } from "../ingest/sources/votes";
import { parseBillsParams } from "../lib/bills-list";
import { activityLists, homeWindow, trackers } from "../lib/home";
import { billsListPage } from "./bills";
import { homePage } from "./home";
import { moneyPage } from "./money";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

// The window is then November 16 to December 15.
const now = new Date("2026-12-15T12:00:00Z");
const read = (congress = 119) => homePage(db, { congress, now });

/** A loaded bill whose milestone dates are filled. */
const dated = { milestonesVersion: 1 };

const bars = ({ activity }: Awaited<ReturnType<typeof read>>) =>
  activity.days.filter(({ house, senate }) => house > 0 || senate > 0);

beforeEach(async () => {
  await db.execute(
    "truncate table votes, bills, members, presidential_documents, nominations, court_opinions, court_arguments, ingest_runs cascade",
  );
});

afterAll(close);

test.each([
  ["2026-12-15T00:00:00Z", "2026-11-16", "2026-12-15"],
  ["2026-12-15T23:59:59.999Z", "2026-11-16", "2026-12-15"],
  ["2026-12-16T00:00:00Z", "2026-11-17", "2026-12-16"],
  // Late in the evening of December 31 in Washington.
  ["2027-01-01T03:00:00Z", "2026-12-03", "2027-01-01"],
])("at %s the window is %s to %s", (at, from, to) => {
  expect(homeWindow(new Date(at))).toEqual({ from, to });
});

test("there are all 30 days, with zeros where nothing happened", async () => {
  await addBill(db, "hr", 1, { actionDays: ["2026-12-01"] });
  const { activity, window } = await read();
  expect(activity.days).toHaveLength(30);
  expect(activity.days[0]?.date).toBe(window.from);
  expect(activity.days.at(-1)?.date).toBe(window.to);
  expect(activity.days.slice(14, 17)).toEqual([
    { date: "2026-11-30", house: 0, senate: 0 },
    { date: "2026-12-01", house: 1, senate: 0 },
    { date: "2026-12-02", house: 0, senate: 0 },
  ]);
});

test("the first and last day count, and the days beside them do not", async () => {
  const dates = ["2026-11-15", "2026-11-16", "2026-12-15", "2026-12-16"];
  for (const [index, date] of dates.entries()) {
    await addBill(db, "s", index + 1, { actionDays: [date] });
  }
  const page = await read();
  expect(page.activity.total).toBe(2);
  expect(bars(page).map(({ date }) => date)).toEqual(dates.slice(1, 3));
});

test("a bill counts once in the total and once on each day, for the chamber where it started", async () => {
  await addBill(db, "sjres", 1, {
    latestActionDate: "2026-12-15",
    actionDays: ["2026-12-01", "2026-12-01", "2026-12-15"],
  });
  await addBill(db, "hconres", 1, { actionDays: ["2026-12-01"] });
  // Listed with a new action, but its detail is not loaded.
  await addBill(db, "s", 2, { ...listedOnly, latestActionDate: "2026-12-01" });
  await addBill(db, "hr", 1, { congress: 120, actionDays: ["2026-12-01"] });
  const page = await read();
  expect(page.activity).toMatchObject({ total: 2, notLoaded: 1 });
  expect(bars(page)).toEqual([
    { date: "2026-12-01", house: 1, senate: 1 },
    { date: "2026-12-15", house: 0, senate: 1 },
  ]);
  const [list] = activityLists(page.activity.byCongress, page.window);
  expect(await listTotal(list?.href ?? "")).toBe(2);
});

const casts = {
  y: ["yea", "Yea"],
  n: ["nay", "Nay"],
  p: ["present", "Present"],
  "-": ["not-voting", "Not Voting"],
  o: ["other", "Somebody"],
} as const;

/** Stores a vote with one member for each letter, such as "yn-" for a yes, a no, and an absence. */
async function addVote(
  chamber: StoredVote["chamber"],
  number: number,
  votedOn: string,
  letters: string,
  fields: Partial<StoredVote> = {},
) {
  await db.transaction((tx) =>
    storeVote(tx, {
      congress: 119,
      chamber,
      session: 2,
      number,
      votedOn,
      votedAt: null,
      question: "On Passage",
      resultText: "Passed",
      voteType: null,
      requirement: null,
      tieBreaker: null,
      bill: null,
      amendment: null,
      subject: null,
      sourceUrl: "https://clerk.house.gov/evs/2026/roll001.xml",
      listStamp: "x",
      positions: [...letters].map((letter, index) => {
        const [cast, castText] = casts[letter as keyof typeof casts];
        return {
          bioguideId: `${chamber === "house" ? "H" : "S"}${index}`,
          name: `Member ${index}`,
          party: "D",
          state: "OK",
          cast,
          castText,
        };
      }),
      ...fields,
    }),
  );
}

const attendance = { question: "Call of the House", voteType: "Quorum" };
const nomination = { question: "On the Nomination" };

describe("the votes", () => {
  test("are the newest six, in the order of their list", async () => {
    for (const number of [1, 2, 3, 4, 5, 6, 7]) {
      await addVote("house", number, `2026-12-0${number}`, "yn");
    }
    await addVote("senate", 9, "2026-12-07", "y", { congress: 120 });
    const { votes } = await read();
    expect(votes.map(({ number }) => number)).toEqual([7, 6, 5, 4, 3, 2]);
    expect(votes[0]).toMatchObject({ chamber: "house", yeas: 1, nays: 1 });
  });

  test("are counted by chamber and kind, over the whole Congress", async () => {
    await addVote("house", 1, "2025-02-01", "yn");
    await addVote("house", 2, "2026-12-02", "pp", attendance);
    await addVote("senate", 1, "2026-12-01", "yy", nomination);
    await addVote("senate", 2, "2026-12-02", "yy", nomination);
    const { held } = await read();
    expect(held).toHaveLength(3);
    expect(held).toEqual(
      expect.arrayContaining([
        { chamber: "house", kind: "passage", count: 1 },
        { chamber: "house", kind: "quorum", count: 1 },
        { chamber: "senate", kind: "nomination", count: 2 },
      ]),
    );
  });

  test("give the member furthest from the median of each chamber", async () => {
    // Member 2 misses two of three votes, and the median of the three members is none.
    await addVote("house", 1, "2026-12-01", "yy-");
    await addVote("house", 2, "2026-12-02", "yy-");
    await addVote("house", 3, "2026-12-03", "yyy");
    await addVote("senate", 1, "2026-12-01", "yyy");
    const { norms } = await read();
    expect(norms).toMatchObject([
      {
        chamber: "house",
        measure: "missed",
        value: 2,
        median: 0,
        others: 0,
        member: { bioguideId: "H2", votes: 3 },
      },
    ]);
  });

  test("leave out of the norms who is not in every vote of the chamber", async () => {
    await addVote("house", 1, "2026-12-01", "yyy");
    // Member 3 came late, and missed the one vote that lists them.
    await addVote("house", 2, "2026-12-02", "yyy-");
    expect((await read()).norms).toEqual([]);
    await addVote("house", 3, "2026-12-03", "y-y-");
    expect((await read()).norms).toMatchObject([
      { measure: "missed", value: 1, member: { bioguideId: "H1" } },
    ]);
  });

  test("the page says whose data it shows and which chamber's votes may be behind", async () => {
    const run = (source: string, summary = {}) => ({
      source,
      status: "succeeded" as const,
      startedAt: now,
      finishedAt: now,
      summary,
    });
    await db
      .insert(ingestRuns)
      .values([
        run("bills"),
        run("members"),
        run("votes", { senateStoppedBy: "fault" }),
      ]);
    expect(await read()).toMatchObject({
      sources: ["Congress.gov", "Senate.gov"],
      behind: [{ chamber: "senate", since: null }],
    });
    await db.execute(
      `update ingest_runs set summary = '{"stoppedBy": "budget", "senateStoppedBy": null}' where source = 'votes'`,
    );
    expect((await read()).behind).toEqual([{ chamber: "house", since: null }]);
  });

  test("before votes were ever loaded, the page's age is that of the bills and members", async () => {
    const run = (
      source: string,
      finishedAt: Date,
      status: "succeeded" | "failed" = "succeeded",
    ) => ({ source, status, startedAt: finishedAt, finishedAt });
    const older = new Date("2026-12-15T09:00:00Z");
    await db
      .insert(ingestRuns)
      .values([run("bills", now), run("votes", now, "failed")]);
    // Without the members the page still lacks a part that it always had.
    expect((await read()).lastUpdated).toBeNull();
    await db.insert(ingestRuns).values(run("members", older));
    const page = await read();
    expect(page).toMatchObject({
      lastUpdated: older,
      sources: ["Congress.gov"],
      behind: [],
    });
    expect([...page.votes, ...page.held, ...page.norms]).toEqual([]);
  });
});

/** Bills with every kind of event, in the window, before it, and in neither. */
async function addEvents() {
  await addBill(db, "hr", 1, {
    ...dated,
    introducedDate: "2026-11-16",
    latestActionDate: "2026-12-10",
    actionDays: ["2026-11-16", "2026-11-20", "2026-12-01", "2026-12-10"],
    passedHouseOn: "2026-11-20",
    passedSenateOn: "2026-12-01",
    becameLawOn: "2026-12-10",
    stage: "law",
  });
  await addBill(db, "s", 1, {
    ...dated,
    introducedDate: "2026-11-30",
    latestActionDate: "2026-12-10",
    actionDays: ["2026-11-30", "2026-12-10"],
    failedSenateOn: "2026-12-10",
    stage: "failed-senate",
  });
  await addBill(db, "hr", 2, {
    ...dated,
    latestActionDate: "2026-11-01",
    actionDays: ["2026-11-01"],
    passedHouseOn: "2026-11-01",
    stage: "passed-house",
  });
  await addBill(db, "sconres", 3, {
    ...dated,
    latestActionDate: "2026-12-02",
    actionDays: ["2026-12-02", "2026-12-02"],
    passedSenateOn: "2026-12-02",
    stage: "passed-senate",
  });
  await addBill(db, "s", 4, {
    ...dated,
    latestActionDate: "2026-07-01",
    actionDays: ["2026-07-01"],
    becameLawOn: "2026-07-01",
    stage: "veto-overridden",
  });
  await addBill(db, "hr", 5, {
    ...listedOnly,
    introducedDate: "2026-12-14",
    latestActionDate: "2026-12-14",
  });
}

/** The total of the list at an address, read as the page reads it. */
async function listTotal(href: string): Promise<number> {
  const { searchParams } = new URL(href, "https://example.test");
  const { bills } = await billsListPage(db, {
    congress: Number(searchParams.get("congress")),
    ...parseBillsParams(searchParams),
  });
  return bills.total;
}

describe("when the 120th Congress has begun", () => {
  // The window is then December 12 to January 10.
  const january = new Date("2027-01-10T12:00:00Z");
  const readAt = (at: Date, congress?: number) =>
    homePage(db, { congress, now: at });

  async function addBoth() {
    for (const congress of [119, 120]) {
      await addBill(db, "hr", 1, { congress, actionDays: ["2027-01-03"] });
    }
    await addBill(db, "s", 1, { actionDays: ["2026-12-20"] });
  }

  test("the default page counts the bills of both, and H.R. 1 of each is a bill of its own", async () => {
    await addBoth();
    const page = await readAt(january);
    expect(page.counted).toEqual([119, 120]);
    expect(page.activity.total).toBe(3);
    expect(page.activity.byCongress).toEqual([
      { congress: 119, total: 2 },
      { congress: 120, total: 1 },
    ]);
    expect(bars(page)).toEqual([
      { date: "2026-12-20", house: 0, senate: 1 },
      { date: "2027-01-03", house: 2, senate: 0 },
    ]);
    const lists = activityLists(page.activity.byCongress, page.window);
    expect(await Promise.all(lists.map(({ href }) => listTotal(href)))).toEqual(
      [2, 1],
    );
    // The rest of the page is about the 120th alone.
    expect(page.counts.map(({ count }) => count)).toEqual([1]);
  });

  test("a page whose address names a Congress counts that one alone", async () => {
    await addBoth();
    const newer = await readAt(january, 120);
    expect(newer.counted).toEqual([120]);
    expect(newer.activity.total).toBe(1);
    const older = await readAt(january, 119);
    expect(older.counted).toEqual([119]);
    expect(older.activity.total).toBe(2);
  });

  test("December's bills stay in the chart from the first second of the 120th, before it has a bill", async () => {
    await addBill(db, "s", 1, { actionDays: ["2026-12-20"] });
    const last = await readAt(new Date("2027-01-03T16:59:59Z"));
    expect(last.counted).toEqual([119]);
    expect(last.activity).toMatchObject({ total: 1, hasBills: true });
    const first = await readAt(new Date("2027-01-03T17:00:00Z"));
    expect(first.counted).toEqual([119, 120]);
    expect(first.activity).toMatchObject({ total: 1, hasBills: true });
    // The 120th has no bill yet, so the rest of the page stays with the 119th.
    expect(first.congresses.laws).toBe(119);
    expect(first.counts).toEqual(last.counts);
    // Named, the 120th still has nothing to count.
    const named = await readAt(new Date("2027-01-03T17:00:00Z"), 120);
    expect(named.activity.hasBills).toBe(false);
  });

  test("what is still loading covers the bills of the Congresses counted", async () => {
    for (const congress of [119, 120]) {
      await addBill(db, "hr", 1, { ...listedOnly, congress });
      await addBill(db, "hr", 2, { congress, needsDetail: true });
    }
    await addBill(db, "hr", 4, listedOnly);
    expect((await readAt(january)).activity).toMatchObject({
      notLoaded: 3,
      awaitingUpdate: 2,
    });
    expect((await readAt(january, 120)).activity).toMatchObject({
      notLoaded: 1,
      awaitingUpdate: 1,
    });
  });
});

test("each tracker is the total of the list its link opens", async () => {
  await addEvents();
  const { counts } = await read();
  const shown = trackers(119, counts);
  expect(shown.map(({ count }) => count)).toEqual([2, 2]);
  for (const { count, href } of shown) {
    expect(await listTotal(href), href).toBe(count);
  }
});

test("so is each tracker of a Congress that has ended", async () => {
  await addBill(db, "hr", 1, { stage: "died" });
  await addBill(db, "s", 2, { stage: "died" });
  // A reserved number that nobody used has no stage, whatever is stored.
  await addBill(db, "hr", 3, { ...reserved, stage: "died" });
  await addBill(db, "hr", 4, { stage: "law" });
  await addBill(db, "hr", 5, { stage: "passed-house", needsDetail: true });
  const { counts } = await read();
  const shown = trackers(119, counts);
  expect(shown.map(({ count }) => count)).toEqual([1, 2]);
  for (const { count, href } of shown) {
    expect(await listTotal(href), href).toBe(count);
  }
});

test("a law whose date older rules filled shows no date, and laws without dates go by their latest action", async () => {
  await addBill(db, "hr", 1, {
    ...dated,
    stage: "law",
    becameLawOn: "2026-07-01",
  });
  await addBill(db, "hr", 2, {
    milestonesVersion: 0,
    stage: "law",
    becameLawOn: "2026-12-14",
    latestActionDate: "2026-03-01",
  });
  await addBill(db, "hr", 3, { stage: "law", latestActionDate: "2026-09-01" });
  const { laws } = await read();
  expect(laws.map(({ number, date }) => [number, date])).toEqual([
    [1, "2026-07-01"],
    [3, null],
  ]);
});

test("the newest two laws, by the day they became law", async () => {
  await addEvents();
  await addBill(db, "hr", 6, { ...dated, stage: "law", becameLawOn: null });
  await addBill(db, "hr", 7, {
    ...dated,
    stage: "law",
    becameLawOn: "2025-07-04",
  });
  const { laws } = await read();
  expect(laws.map(({ number, date }) => [number, date])).toEqual([
    [1, "2026-12-10"],
    [4, "2026-07-01"],
  ]);
});

test("the topics count the bills of the Congress", async () => {
  await addBill(db, "hr", 1, { policyArea: "Health", stage: "law" });
  await addBill(db, "hr", 2, { policyArea: "Health" });
  await addBill(db, "hr", 1, { policyArea: "Health", congress: 120 });
  const { topics } = await read();
  expect(topics.counts.filter(({ count }) => count > 0)).toMatchObject([
    { topic: { policyArea: "Health" }, count: 2, laws: 1 },
  ]);
});

test.each([2_147_483_648, 119.5, 0, -1, Number.NaN])(
  "nothing for a Congress of %s",
  async (congress) => {
    await addBill(db, "hr", 1, { actionDays: ["2026-12-01"] });
    const page = await read(congress);
    expect(page.counts).toEqual([]);
    expect(page.activity).toMatchObject({
      total: 0,
      hasBills: false,
      notLoaded: 0,
    });
    expect([...page.laws, ...page.votes, ...page.held]).toEqual([]);
    expect(page.nominations.stateCounts).toEqual([]);
  },
);

test("the members of each chamber are those of the members list", async () => {
  await addMember(db, "M1", {
    terms: [{ chamber: "house" }],
    parties: [democrat(2019)],
  });
  await addMember(db, "M2", { detailSyncedUpdateDate: null });
  const { members } = await read();
  expect(members.byChamber.house).toHaveLength(1);
  expect(members.byChamber.senate).toEqual([]);
  expect(members.loading).toEqual({ notLoaded: 1, updatesWithoutTerm: 0 });
});

test("the page is as old as the oldest of its sources", async () => {
  const billsAt = new Date("2026-12-02T00:00:00Z");
  const membersAt = new Date("2026-12-01T00:00:00Z");
  const votesAt = new Date("2026-11-30T00:00:00Z");
  const run = (source: string, at: Date) => ({
    source,
    status: "succeeded" as const,
    startedAt: at,
    finishedAt: at,
  });
  await db.insert(ingestRuns).values(run("bills", billsAt));
  expect((await read()).lastUpdated).toBeNull();
  await db.insert(ingestRuns).values(run("members", membersAt));
  // The votes count once they have been loaded.
  expect((await read()).lastUpdated).toEqual(membersAt);
  await db.insert(ingestRuns).values(run("votes", votesAt));
  expect((await read()).lastUpdated).toEqual(votesAt);
  // So do the president's documents.
  const documentsAt = new Date("2026-11-29T00:00:00Z");
  await db
    .insert(ingestRuns)
    .values(run("presidential-documents", documentsAt));
  expect(await read()).toMatchObject({
    lastUpdated: documentsAt,
    sources: ["Congress.gov", "Senate.gov", "Federal Register"],
  });
  await db
    .insert(ingestRuns)
    .values(run("presidential-documents", new Date("2026-12-03T00:00:00Z")));
  expect((await read()).lastUpdated).toEqual(votesAt);
});

test("the Supreme Court is that of its current term, whichever Congress is shown", async () => {
  await addOpinion(db, 2026, 1);
  await addOpinion(db, 2025, 1, { decidedOn: "2026-06-30" });
  await addJudgment(db, 2025, 1, { majorityCount: 6, dissentCount: 3 });
  expect((await read()).courts).toMatchObject({
    term: 2026,
    opinions: 1,
    last: {
      term: 2025,
      opinions: [
        {
          decidedOn: "2026-06-30",
          judgment: {
            result: "reversed",
            isRemanded: false,
            majorityCount: 6,
            dissentCount: 3,
          },
        },
      ],
    },
  });
  expect((await read(120)).courts.opinions).toBe(1);
  // It counts for the age of the page once it has been loaded.
  const courtsAt = new Date("2026-11-20T00:00:00Z");
  const run = (source: string, finishedAt: Date) => ({
    source,
    status: "succeeded" as const,
    startedAt: finishedAt,
    finishedAt,
  });
  expect((await read()).courts.readAt).toBeNull();
  await db.insert(ingestRuns).values(run("supreme-court", courtsAt));
  expect(await read()).toMatchObject({
    courts: { readAt: courtsAt },
    lastUpdated: courtsAt,
    sources: ["Supreme Court"],
  });
  const later = new Date("2026-12-01T00:00:00Z");
  await db
    .insert(ingestRuns)
    .values(["bills", "members", "votes"].map((id) => run(id, later)));
  expect(await read()).toMatchObject({
    lastUpdated: courtsAt,
    sources: ["Congress.gov", "Senate.gov", "Supreme Court"],
  });
  // A run that failed after it stored the lists read them, and one that stored nothing did not.
  const failedAt = new Date("2026-12-02T00:00:00Z");
  await db.insert(ingestRuns).values([
    {
      ...run("supreme-court", failedAt),
      status: "failed",
      summary: { opinionsStored: 1, opinionsListed2025: 1 },
    },
    {
      ...run("supreme-court", new Date("2026-12-03T00:00:00Z")),
      status: "failed",
    },
  ]);
  expect((await read()).courts).toMatchObject({
    readAt: failedAt,
    updated: courtsAt,
    last: { counts: { opinionsListed: 1 } },
  });
});

test("the executive orders are those of the term, whichever Congress is shown", async () => {
  expect((await read()).orders).toBeNull();
  await addDocument(db, "a");
  await addDocument(db, "b", { signedOn: "2025-01-20" });
  await addDocument(db, "c", { kind: "proclamation" });
  const page = await read();
  expect(page.orders).toBe(2);
  expect(page.months).toContainEqual({
    month: "2025-01",
    kind: "executive-order",
    count: 1,
  });
  expect(page.months.reduce((sum, { count }) => sum + count, 0)).toBe(3);
  expect((await read(120)).orders).toBe(2);
});

describe("the government's money", () => {
  beforeEach(async () => {
    await db.execute(
      "truncate table treasury_debt, treasury_months, treasury_outlays_by_function",
    );
  });
  const load = (records = treasuryRecords()) =>
    db.transaction((tx) => storeTreasury(tx, records, now));
  const finish = (source: string, at: Date) =>
    db.insert(ingestRuns).values({
      source,
      status: "succeeded",
      startedAt: at,
      finishedAt: at,
    });

  test("it is the newest debt and the deficit of the last full fiscal year", async () => {
    expect((await read()).money).toEqual({
      debt: null,
      byYear: [],
      year: null,
    });
    await load();
    const { money } = await read();
    // The same points as the chart on the page on money.
    expect(money.byYear).toEqual((await moneyPage(db)).debt?.byYear);
    expect(money).toMatchObject({
      debt: { recordDate: "2026-12-14", total: "40813138718473.76" },
      year: { fiscalYear: 2026, deficit: "1988325772072.35" },
    });
  });

  test("a year with a month missing is not one, and each half stands alone", async () => {
    await load();
    await db.execute(
      "delete from treasury_months where month_end = '2026-03-31'",
    );
    expect((await read()).money.year).toMatchObject({ fiscalYear: 2025 });
    await db.execute("delete from treasury_months");
    expect((await read()).money).toMatchObject({
      debt: { recordDate: "2026-12-14" },
      year: null,
    });
    await load();
    await db.execute("delete from treasury_debt");
    expect((await read()).money).toMatchObject({
      debt: null,
      year: { fiscalYear: 2026 },
    });
  });

  test("the page names Treasury and counts its age once it has figures", async () => {
    const older = new Date("2026-12-15T09:00:00Z");
    await finish("bills", now);
    await finish("members", now);
    await load();
    await finish("treasury", older);
    expect(await read()).toMatchObject({
      lastUpdated: older,
      sources: ["Congress.gov", "US Treasury"],
    });
  });

  test("a page with nothing but Treasury's figures is as old as they are", async () => {
    await load();
    await finish("treasury", now);
    expect(await read()).toMatchObject({
      lastUpdated: now,
      sources: ["US Treasury"],
    });
    // With only some of the other sources the page still has no time.
    await finish("bills", now);
    expect((await read()).lastUpdated).toBeNull();
  });
});
