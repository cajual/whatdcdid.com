import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { addOpinion } from "../../test/db/courts";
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
import { cardListPath, homeWindow, trackers } from "../lib/home";
import { parseVotesParams } from "../lib/vote-params";
import { billsListPage } from "./bills";
import { type HomeCard, homePage } from "./home";
import { votesListPage } from "./votes";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

// The window is then November 16 to December 15, and the one before October 17 to November 15.
const now = new Date("2026-12-15T12:00:00Z");
const read = (congress = 119) => homePage(db, { congress, now, named: true });

/** A loaded bill whose milestone dates are filled. */
const dated = { milestonesVersion: 1 };

const day = (card: HomeCard, date: string) =>
  card.days.find((each) => each.date === date);

async function cardsByKey(congress = 119) {
  const { cards } = await read(congress);
  return Object.fromEntries(cards.map((card) => [card.key, card]));
}

beforeEach(async () => {
  await db.execute(
    "truncate table votes, bills, members, presidential_documents, court_opinions, court_arguments, ingest_runs cascade",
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
  expect(homeWindow(new Date(at)).window).toEqual({ from, to });
});

test("the window before it is the 30 days that end the day before", () => {
  expect(homeWindow(now).before).toEqual({
    from: "2026-10-17",
    to: "2026-11-15",
  });
});

test("every card has all 30 days, with zeros where nothing happened", async () => {
  await addBill(db, "hr", 1, { actionDays: ["2026-12-01"] });
  const { cards, window } = await read();
  expect(cards.map(({ key }) => key)).toEqual([
    "moved",
    "introduced",
    "passed",
    "law",
    "failed",
    "votes",
    "voting",
  ]);
  for (const { days, trend } of cards) {
    expect(trend).toHaveLength(30);
    expect(days).toHaveLength(30);
    expect(days[0]?.date).toBe(window.from);
    expect(days.at(-1)?.date).toBe(window.to);
    expect(days.map(({ date }) => date)).toEqual(
      days.map(({ date }) => date).toSorted(),
    );
  }
  const [moved] = cards;
  expect(moved && day(moved, "2026-12-01")).toEqual({
    date: "2026-12-01",
    house: 1,
    senate: 0,
  });
  expect(moved && day(moved, "2026-12-02")).toEqual({
    date: "2026-12-02",
    house: 0,
    senate: 0,
  });
});

test("the first and last day of each window count, and the days beside them do not", async () => {
  const dates = [
    "2026-10-16",
    "2026-10-17",
    "2026-11-15",
    "2026-11-16",
    "2026-12-15",
    "2026-12-16",
  ];
  for (const [index, date] of dates.entries()) {
    await addBill(db, "s", index + 1, {
      ...dated,
      introducedDate: date,
      actionDays: [date],
      passedSenateOn: date,
      becameLawOn: date,
      failedHouseOn: date,
    });
  }
  for (const [index, date] of dates.entries()) {
    await addVote("house", index + 1, date, "yn-");
  }
  const { cards } = await read();
  for (const card of cards) {
    const count = card.key === "voting" ? 67 : 2;
    expect([card.key, card.total, card.previous]).toEqual([
      card.key,
      count,
      count,
    ]);
  }
});

test("an action, an introduction, and a law count for the chamber where the bill started", async () => {
  await addBill(db, "sjres", 1, {
    ...dated,
    introducedDate: "2026-11-20",
    actionDays: ["2026-12-10"],
    becameLawOn: "2026-12-10",
  });
  await addBill(db, "hconres", 1, {
    introducedDate: "2026-11-20",
    actionDays: ["2026-12-10"],
  });
  const { moved, introduced, law } = await cardsByKey();
  expect(moved && day(moved, "2026-12-10")).toMatchObject({
    house: 1,
    senate: 1,
  });
  expect(introduced && day(introduced, "2026-11-20")).toMatchObject({
    house: 1,
    senate: 1,
  });
  expect(law && day(law, "2026-12-10")).toMatchObject({ house: 0, senate: 1 });
});

test("a passage and a failed vote count for the chamber that voted, and the bill once in the total", async () => {
  await addBill(db, "hr", 1, {
    ...dated,
    passedHouseOn: "2026-11-20",
    passedSenateOn: "2026-12-01",
  });
  await addBill(db, "s", 1, {
    ...dated,
    passedHouseOn: "2026-12-01",
    passedSenateOn: "2026-10-20",
    failedHouseOn: "2026-11-18",
    failedSenateOn: "2026-11-19",
  });
  const { passed, failed } = await cardsByKey();
  expect(passed).toMatchObject({ total: 2, previous: 1 });
  expect(passed && day(passed, "2026-11-20")).toMatchObject({
    house: 1,
    senate: 0,
  });
  expect(passed && day(passed, "2026-12-01")).toMatchObject({
    house: 1,
    senate: 1,
  });
  expect(failed).toMatchObject({ total: 1, previous: 0 });
  expect(failed && day(failed, "2026-11-18")).toMatchObject({ house: 1 });
  expect(failed && day(failed, "2026-11-19")).toMatchObject({ senate: 1 });
});

test("a reserved number was not introduced, and other Congresses are not counted", async () => {
  await addBill(db, "hr", 1, { ...reserved, introducedDate: "2026-12-01" });
  await addBill(db, "hr", 1, {
    congress: 120,
    introducedDate: "2026-12-01",
    actionDays: ["2026-12-01"],
  });
  const { moved, introduced } = await cardsByKey();
  expect(moved?.total).toBe(0);
  expect(introduced?.total).toBe(0);
});

test("a bill with actions in both windows is in both counts, and on each day once", async () => {
  // Two actions on one day, and the first and last day of each window.
  await addBill(db, "hr", 1, {
    latestActionDate: "2026-12-15",
    actionDays: [
      "2026-10-17",
      "2026-11-15",
      "2026-11-16",
      "2026-12-01",
      "2026-12-01",
      "2026-12-15",
    ],
  });
  // Its latest action is after the window.
  await addBill(db, "s", 1, {
    latestActionDate: "2026-12-16",
    actionDays: ["2026-10-16", "2026-12-01", "2026-12-16"],
  });
  // Listed with a new action, but its detail is not loaded.
  await addBill(db, "s", 2, { ...listedOnly, latestActionDate: "2026-12-01" });
  const { cards } = await read();
  const moved = cards.find(({ key }) => key === "moved");
  expect(moved).toMatchObject({ total: 2, previous: 1 });
  expect(moved?.days.filter(({ house, senate }) => house || senate)).toEqual([
    { date: "2026-11-16", house: 1, senate: 0 },
    { date: "2026-12-01", house: 1, senate: 1 },
    { date: "2026-12-15", house: 1, senate: 0 },
  ]);
  const { window, before } = homeWindow(now);
  expect(await listTotal(cardListPath(119, "moved", window))).toBe(2);
  expect(await listTotal(cardListPath(119, "moved", before))).toBe(1);
  // What the card of 30 days ago showed as its total.
  const earlier = await homePage(db, {
    congress: 119,
    now: new Date("2026-11-15T12:00:00Z"),
    named: true,
  });
  expect(earlier.cards[0]).toMatchObject({ key: "moved", total: 1 });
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
          bioguideId: null,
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
const speaker = { question: "Election of the Speaker", resultText: "Somebody" };

describe("the cards on votes", () => {
  test("count the votes of both chambers by day, with attendance calls and elections", async () => {
    await addVote("house", 1, "2026-12-01", "yn");
    await addVote("house", 2, "2026-12-01", "y-");
    await addVote("house", 3, "2026-12-02", "pp", attendance);
    await addVote("house", 4, "2026-12-02", "oo", speaker);
    await addVote("senate", 1, "2026-12-01", "yy");
    await addVote("senate", 2, "2026-11-01", "yy");
    const { votes } = await cardsByKey();
    expect(votes).toMatchObject({
      total: 5,
      previous: 1,
      byCongress: [{ congress: 119, total: 5 }],
    });
    expect(votes && day(votes, "2026-12-01")).toMatchObject({
      house: 2,
      senate: 1,
    });
    expect(votes && day(votes, "2026-12-02")).toMatchObject({
      house: 2,
      senate: 0,
    });
    expect(votes?.trend.slice(14, 18)).toEqual([0, 3, 2, 0]);
  });

  test("the share is of all positions in the window, and not the mean of its days", async () => {
    // 1 of 2 on one day, and 8 of 8 on the next.
    await addVote("house", 1, "2026-12-01", "y-");
    await addVote("house", 2, "2026-12-02", "yynnp");
    await addVote("senate", 1, "2026-12-02", "yyn");
    await addVote("senate", 2, "2026-11-01", "y--");
    const { voting } = await cardsByKey();
    expect(voting).toMatchObject({
      total: 90,
      previous: 33,
      // The list has every vote.
      byCongress: [{ congress: 119, total: 3 }],
    });
    expect(voting && day(voting, "2026-12-01")).toMatchObject({
      house: 50,
      senate: null,
    });
    expect(voting && day(voting, "2026-12-02")).toMatchObject({
      house: 100,
      senate: 100,
    });
    expect(voting && day(voting, "2026-12-03")).toMatchObject({
      house: null,
      senate: null,
    });
    expect(voting?.trend.slice(14, 18)).toEqual([null, 50, 100, null]);
  });

  test("attendance calls and elections are not in the share", async () => {
    await addVote("house", 1, "2026-12-01", "yn-");
    await addVote("house", 2, "2026-12-01", "p------", attendance);
    await addVote("house", 3, "2026-12-01", "oo-----", speaker);
    await addVote("house", 4, "2026-12-02", "p------", attendance);
    const { votes, voting } = await cardsByKey();
    expect(votes?.total).toBe(4);
    expect(voting?.total).toBe(67);
    expect(voting && day(voting, "2026-12-01")).toMatchObject({ house: 67 });
    expect(voting && day(voting, "2026-12-02")).toMatchObject({ house: null });
  });

  test("without votes there is no share", async () => {
    const { votes, voting } = await cardsByKey();
    expect(votes).toMatchObject({ total: 0, previous: 0 });
    expect(voting).toMatchObject({ total: null, previous: null });
    expect(voting?.days.every(({ house }) => house === null)).toBe(true);
  });

  test("each is the total of the list its link opens", async () => {
    await addVote("house", 1, "2026-11-15", "y");
    await addVote("house", 2, "2026-11-16", "y");
    await addVote("house", 3, "2026-12-15", "p", attendance);
    await addVote("senate", 1, "2026-12-16", "y");
    const { cards, window } = await read();
    for (const { key, byCongress } of cards.slice(-2)) {
      expect(byCongress[0]?.total, key).toBe(2);
      expect(await listTotal(cardListPath(119, key, window)), key).toBe(2);
    }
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
    expect(page.cards.slice(-2)).toMatchObject([
      { key: "votes", total: 0 },
      { key: "voting", total: null },
    ]);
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
async function listTotal(href: string, at = now): Promise<number> {
  const { pathname, searchParams } = new URL(href, "https://example.test");
  const congress = Number(searchParams.get("congress"));
  if (pathname === "/votes") {
    const { votes } = await votesListPage(
      db,
      { congress, ...parseVotesParams(searchParams, at) },
      at,
    );
    return votes.total;
  }
  const { bills } = await billsListPage(db, {
    congress,
    ...parseBillsParams(searchParams),
  });
  return bills.total;
}

test("each card's total is the total of its list, and of its days unless a bill counts on several", async () => {
  await addEvents();
  const { cards, window } = await read();
  const totals: Record<string, number | null> = {};
  for (const { key, total, days } of cards.slice(0, 5)) {
    totals[key] = total;
    expect(await listTotal(cardListPath(119, key, window)), key).toBe(total);
    const sum = days.reduce(
      (all, { house, senate }) => all + (house ?? 0) + (senate ?? 0),
      0,
    );
    // H.R. 1 passed both chambers and had actions on four days, and S. 1 on two.
    const repeated: Partial<Record<string, number>> = { moved: 4, passed: 1 };
    expect(sum - (total ?? 0), key).toBe(repeated[key] ?? 0);
  }
  expect(totals).toEqual({
    moved: 3,
    introduced: 3,
    passed: 2,
    law: 1,
    failed: 1,
  });
});

describe("when the 120th Congress has begun", () => {
  // The window is then December 12 to January 10, and the one before November 12 to December 11.
  const january = new Date("2027-01-10T12:00:00Z");
  const readAt = (at: Date, named = false, congress = 120) =>
    homePage(db, { congress, now: at, named });
  const totalsOf = ({ cards }: { cards: HomeCard[] }) =>
    Object.fromEntries(
      cards.map(({ key, total, byCongress }) => [
        key,
        [total, ...byCongress.map((each) => each.total)],
      ]),
    );

  /** H.R. 1 of each Congress with the same events on the same day, and more in the 119th. */
  async function addBoth() {
    for (const congress of [119, 120]) {
      await addBill(db, "hr", 1, {
        ...dated,
        congress,
        introducedDate: "2027-01-03",
        latestActionDate: "2027-01-03",
        actionDays: ["2027-01-03"],
        passedHouseOn: "2027-01-03",
        failedSenateOn: "2027-01-03",
        becameLawOn: "2027-01-03",
      });
    }
    await addBill(db, "s", 1, {
      ...dated,
      introducedDate: "2026-12-01",
      latestActionDate: "2026-12-20",
      actionDays: ["2026-12-01", "2026-12-20"],
      passedSenateOn: "2026-12-20",
    });
  }

  test("the default page counts the bills of both, and H.R. 1 of each is a bill of its own", async () => {
    await addBoth();
    const page = await readAt(january);
    expect(page.counted).toEqual([119, 120]);
    expect(totalsOf(page)).toEqual({
      moved: [3, 2, 1],
      introduced: [2, 1, 1],
      passed: [3, 2, 1],
      law: [2, 1, 1],
      failed: [2, 1, 1],
      votes: [0, 0, 0],
      voting: [null, 0, 0],
    });
    expect(page.cards.map(({ previous }) => previous)).toEqual([
      1,
      1,
      0,
      0,
      0,
      0,
      null,
    ]);
    for (const card of page.cards.slice(0, 5)) {
      const { house, senate } = day(card, "2027-01-03") ?? {};
      expect([card.key, house, senate]).toEqual(
        card.key === "failed" ? ["failed", 0, 2] : [card.key, 2, 0],
      );
      expect(card.byCongress.map(({ congress }) => congress)).toEqual([
        119, 120,
      ]);
      for (const { congress, total } of card.byCongress) {
        const href = cardListPath(congress, card.key, page.window);
        expect(await listTotal(href), href).toBe(total);
      }
    }
    // The rest of the page is about the 120th alone.
    expect(page.counts.map(({ count }) => count)).toEqual([1]);
  });

  test("the votes of both Congresses count, and a named one counts alone", async () => {
    // Before noon on January 3 the 119th can still vote, and the 120th after it.
    await addVote("house", 1, "2026-12-20", "yy");
    await addVote("senate", 1, "2027-01-03", "y---");
    await addVote("senate", 2, "2026-12-01", "y---");
    const of120th = { congress: 120, session: 1 };
    await addVote("senate", 1, "2027-01-03", "yyyy", of120th);
    await addVote("house", 1, "2027-01-03", "oo", { ...of120th, ...speaker });
    const page = await readAt(january);
    expect(totalsOf(page)).toMatchObject({
      votes: [4, 2, 2],
      voting: [70, 2, 2],
    });
    const [votes, voting] = page.cards.slice(-2);
    expect(votes?.previous).toBe(1);
    expect(voting?.previous).toBe(25);
    expect(votes && day(votes, "2027-01-03")).toMatchObject({
      house: 1,
      senate: 2,
    });
    // 5 of the 8 positions of both Congresses.
    expect(voting && day(voting, "2027-01-03")).toMatchObject({
      house: null,
      senate: 63,
    });
    for (const card of [votes, voting]) {
      for (const { congress, total } of card?.byCongress ?? []) {
        const href = cardListPath(congress, card?.key ?? "votes", page.window);
        expect(await listTotal(href, january), href).toBe(total);
      }
    }
    // The site has votes of the 120th before it has a bill.
    const newer = await readAt(january, true);
    expect(newer.hasRecords).toBe(true);
    expect(newer.counts).toEqual([]);
    expect(totalsOf(newer)).toMatchObject({ votes: [2, 2], voting: [100, 2] });
    expect(newer.cards.at(-1)?.previous).toBeNull();
    const older = await readAt(january, true, 119);
    expect(totalsOf(older)).toMatchObject({ votes: [2, 2], voting: [50, 2] });
  });

  test("a page whose address names a Congress counts that one alone", async () => {
    await addBoth();
    const newer = await readAt(january, true);
    expect(newer.counted).toEqual([120]);
    expect(totalsOf(newer)).toMatchObject({ moved: [1, 1], passed: [1, 1] });
    expect(newer.cards.map(({ previous }) => previous)).toEqual([
      0,
      0,
      0,
      0,
      0,
      0,
      null,
    ]);
    const older = await readAt(january, true, 119);
    expect(older.counted).toEqual([119]);
    expect(totalsOf(older)).toMatchObject({ moved: [2, 2], passed: [2, 2] });
  });

  test("December's bills stay in the cards from the first second of the 120th, before it has a bill", async () => {
    await addBill(db, "s", 1, { actionDays: ["2026-12-20"] });
    const last = await readAt(new Date("2027-01-03T16:59:59Z"), false, 119);
    expect(last).toMatchObject({ counted: [119], hasRecords: true });
    expect(totalsOf(last)).toMatchObject({ moved: [1, 1] });
    const first = await readAt(new Date("2027-01-03T17:00:00Z"));
    expect(first).toMatchObject({ counted: [119, 120], hasRecords: true });
    expect(totalsOf(first)).toMatchObject({ moved: [1, 1, 0] });
    expect(first.counts).toEqual([]);
    // Named, the 120th still has nothing to count.
    const named = await readAt(new Date("2027-01-03T17:00:00Z"), true);
    expect(named.hasRecords).toBe(false);
  });

  test("the 119th is counted until the 30 days before no longer touch it", async () => {
    await addBill(db, "s", 1, { actionDays: ["2027-01-03"] });
    const countedAt = async (at: string) => {
      const { counted, cards } = await readAt(new Date(at));
      return [counted, cards[0]?.previous];
    };
    expect(await countedAt("2027-02-01T12:00:00Z")).toEqual([[119, 120], 0]);
    expect(await countedAt("2027-03-03T12:00:00Z")).toEqual([[119, 120], 1]);
    expect(await countedAt("2027-03-04T12:00:00Z")).toEqual([[120], 0]);
  });

  test("the loading notes cover the bills of the Congresses counted", async () => {
    for (const congress of [119, 120]) {
      await addBill(db, "hr", 1, { ...listedOnly, congress });
      await addBill(db, "hr", 2, { congress });
      await addBill(db, "hr", 3, { ...dated, congress, needsDetail: true });
    }
    await addBill(db, "hr", 4, listedOnly);
    expect((await readAt(january)).loading).toEqual({
      notLoaded: 3,
      undated: 2,
      awaitingUpdate: 2,
    });
    expect((await readAt(january, true)).loading).toEqual({
      notLoaded: 1,
      undated: 1,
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
    [2, null],
  ]);
});

test("the newest laws and the newest bills through one chamber, by the date of the event", async () => {
  await addEvents();
  await addBill(db, "hr", 6, { ...dated, stage: "law", becameLawOn: null });
  await addBill(db, "hr", 7, {
    ...dated,
    stage: "law",
    becameLawOn: "2025-07-04",
  });
  const { laws, halfway } = await read();
  // One without a date comes last, and the list stops at three.
  expect(laws.map(({ number, date }) => [number, date])).toEqual([
    [1, "2026-12-10"],
    [4, "2026-07-01"],
    [7, "2025-07-04"],
  ]);
  expect(halfway).toEqual([
    {
      congress: 119,
      type: "sconres",
      number: 3,
      title: "Title of sconres 3",
      latestActionDate: "2026-12-02",
      displayStage: "passed-senate",
      pending: false,
      date: "2026-12-02",
    },
    expect.objectContaining({ number: 2, date: "2026-11-01" }),
  ]);
});

describe("what is still loading", () => {
  test("dates filled by older rules are not counted, and their bills count as without dates", async () => {
    const days = {
      passedHouseOn: "2026-12-01",
      becameLawOn: "2026-12-02",
      failedSenateOn: "2026-12-03",
    };
    await addBill(db, "hr", 1, { ...days, milestonesVersion: 0 });
    await addBill(db, "hr", 2, { ...days, ...dated });
    const { loading } = await read();
    expect(loading.undated).toBe(1);
    const cards = await cardsByKey();
    for (const key of ["passed", "law", "failed"]) {
      expect(cards[key]?.total, key).toBe(1);
      const onDays = cards[key]?.days.reduce(
        (sum, each) => sum + (each.house ?? 0) + (each.senate ?? 0),
        0,
      );
      expect(onDays, key).toBe(1);
    }
  });

  test("tells the bills not loaded from the loaded ones without dates and those with an update waiting", async () => {
    await addBill(db, "hr", 1, listedOnly);
    // Loaded before the site stored these dates.
    await addBill(db, "hr", 2, { needsDetail: true });
    await addBill(db, "hr", 3, { ...dated, needsDetail: true });
    await addBill(db, "hr", 4, dated);
    await addBill(db, "hr", 5, { ...listedOnly, congress: 120 });
    const { loading, counts } = await read();
    expect(loading).toEqual({ notLoaded: 1, undated: 1, awaitingUpdate: 2 });
    // The note under the trackers has the same number of bills not loaded.
    expect(counts).toContainEqual(
      expect.objectContaining({ stage: "not-loaded", count: 1 }),
    );
  });
});

test.each([2_147_483_648, 119.5, 0, -1, Number.NaN])(
  "nothing for a Congress of %s",
  async (congress) => {
    await addBill(db, "hr", 1, { actionDays: ["2026-12-01"] });
    const page = await read(congress);
    expect(page.counts).toEqual([]);
    expect(page.hasRecords).toBe(false);
    expect(page.cards.map(({ total }) => total)).toEqual([
      0,
      0,
      0,
      0,
      0,
      0,
      null,
    ]);
    expect([...page.laws, ...page.halfway]).toEqual([]);
    expect(page.loading).toEqual({
      notLoaded: 0,
      undated: 0,
      awaitingUpdate: 0,
    });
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
  await addOpinion(db, 2025, 1);
  expect((await read()).courts).toMatchObject({ term: 2026, opinions: 1 });
  expect((await read(120)).courts.opinions).toBe(1);
  // It counts for the age of the page once it has been loaded.
  const courtsAt = new Date("2026-11-20T00:00:00Z");
  const run = (source: string, finishedAt: Date) => ({
    source,
    status: "succeeded" as const,
    startedAt: finishedAt,
    finishedAt,
  });
  await db.insert(ingestRuns).values(run("supreme-court", courtsAt));
  expect(await read()).toMatchObject({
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
});

test("the executive orders are those of the term, whichever Congress is shown", async () => {
  expect((await read()).orders).toBeNull();
  await addDocument(db, "a");
  await addDocument(db, "b", { signedOn: "2025-01-20" });
  await addDocument(db, "c", { kind: "proclamation" });
  expect((await read()).orders).toBe(2);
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
    expect((await read()).money).toEqual({ debt: null, year: null });
    await load();
    expect((await read()).money).toEqual({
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
