import { sql } from "drizzle-orm";
import { PostgresJsPreparedQuery } from "drizzle-orm/postgres-js";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import { addArgument, addJudgment, addOpinion } from "../../test/db/courts";
import {
  addBill,
  addDocument,
  addMember,
  democrat,
  listedOnly,
} from "../../test/db/rows";
import { addVote as addVoteOf, cast } from "../../test/db/votes";
import { treasuryRecords } from "../../test/treasury";
import { createDb } from "../db/client";
import { ingestRuns } from "../db/schema";
import { lastUpdated } from "../ingest/freshness";
import { storeTreasury } from "../ingest/sources/treasury";
import { storeVote } from "../ingest/sources/votes";
import {
  billPage,
  billsListPage,
  getBill,
  listBills,
  type StageCount,
  stageCounts,
} from "./bills";
import { courtsPage } from "./courts";
import { homePage } from "./home";
import { membersVotesPage } from "./member-votes";
import { memberPage, membersListPage } from "./members";
import { moneyPage } from "./money";
import { nominationsPage } from "./nominations";
import { partyBillsPage } from "./party-bills";
import { partyVotesPage } from "./party-votes";
import { presidentPage } from "./president";
import { searchPage } from "./search";
import { topicPage, topicsPage } from "./topics";
import { votePage, votesListPage } from "./votes";
import { votesPage } from "./votes-page";

// An ingest can commit between any two reads of one page. These tests commit a change after
// every read, and the page still has to show one state of the database.

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

const before = new Date("2026-12-01T00:00:00Z");
const after = new Date("2026-12-02T00:00:00Z");

async function finishRuns(finishedAt: Date) {
  await db.insert(ingestRuns).values(
    ["members", "bills", "votes", "presidential-documents"].map((source) => ({
      source,
      status: "succeeded" as const,
      startedAt: finishedAt,
      finishedAt,
    })),
  );
}

beforeEach(async () => {
  await db.execute(
    "truncate table votes, members, bills, presidential_documents, ingest_runs cascade",
  );
  await addBill(db, "hr", 1);
  await addBill(db, "hr", 2, { needsDetail: true });
  await addBill(db, "hr", 3, listedOnly);
  await addBill(db, "s", 1, listedOnly);
  await finishRuns(before);
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(close);

/** Runs the queries of a page one at a time, and commits `change` after each of them. */
function commitAfterEachRead(change: () => Promise<void>) {
  const { execute } = PostgresJsPreparedQuery.prototype;
  let queue: Promise<unknown> = Promise.resolve();
  let changing = false;
  let changes = 0;
  vi.spyOn(PostgresJsPreparedQuery.prototype, "execute").mockImplementation(
    function (this: PostgresJsPreparedQuery<never>, ...args) {
      // The queries of the change itself run at once. So does the statement that sets the
      // isolation level, because a snapshot starts at the first read after it.
      const isRead = /^(select|with) /.test(this.getQuery().sql);
      if (changing || !isRead) return execute.apply(this, args);
      const result = queue.then(async () => {
        const rows = await execute.apply(this, args);
        changing = true;
        await change();
        changing = false;
        changes += 1;
        return rows;
      });
      queue = result;
      return result as never;
    },
  );
  return () => changes;
}

/** An ingest that loads every bill, lists a new one, and finishes. */
async function ingest() {
  await db.execute(
    sql`update bills set detail_version = 'x|1|0|0', stage = 'in-committee', needs_detail = false, title = 'New title'`,
  );
  const [{ next } = { next: 0 }] = await db.execute<{ next: number }>(
    sql`select max(number) + 1 as next from bills`,
  );
  await addBill(db, "hr", next, listedOnly);
  await finishRuns(after);
}

const sum = (counts: StageCount[]) =>
  counts.reduce((total, { count }) => total + count, 0);

const waiting = (counts: StageCount[]) =>
  counts.find(({ stage }) => stage === "not-loaded")?.count;

test("the bills list shows one state of the database, whatever commits between its reads", async () => {
  const changes = commitAfterEachRead(ingest);
  const all = await billsListPage(db, { congress: 119, page: 1 });
  // The bills and their total, the stages, and the update time.
  expect(changes()).toBe(4);
  expect(all.bills.total).toBe(4);
  expect(all.bills.items).toHaveLength(4);
  expect(sum(all.congressCounts)).toBe(4);
  expect(waiting(all.congressCounts)).toBe(2);
  expect(all.chartCounts).toEqual(all.congressCounts);
  expect(all.updated).toEqual(before);
});

test("the bill with the most cosponsors is one read more, and only beside the whole list", async () => {
  for (let number = 10; number < 20; number++) await addBill(db, "s", number);
  await addMembers();
  await db.execute(
    sql`insert into bill_cosponsors (bill_id, position, bioguide_id, sponsorship_date, is_original_cosponsor)
      select id, 1, 'M1', '2026-01-01', false from bills where number = 10`,
  );
  // One cosponsor beside a median of none is not far, although it is the most.
  expect((await billsListPage(db, { congress: 119, page: 1 })).norm).toBeNull();
  await db.execute(
    sql`insert into bill_cosponsors (bill_id, position, bioguide_id, sponsorship_date, is_original_cosponsor)
      select id, 2, 'M2', date '2026-01-01', false from bills where detail_version is not null
      union all select id, 3, 'M3', date '2026-01-01', false from bills where number = 10`,
  );
  const list = { congress: 119, page: 1 };
  const expected = await billsListPage(db, list);
  const changes = commitAfterEachRead(ingestMembers);
  const page = await billsListPage(db, list);
  expect(changes()).toBe(5);
  expect(page).toEqual(expected);
  expect(page.norm).toMatchObject({ cosponsors: 3, median: 1, loaded: 12 });
  // With a stage the page has the same reads as before, and on a later page too.
  for (const other of [
    { ...list, stage: "in-committee" as const },
    { ...list, page: 2 },
  ]) {
    const before = changes();
    expect((await billsListPage(db, other)).norm).toBeNull();
    expect(changes() - before).toBe(4);
  }
});

test("so does the list of one type at one stage", async () => {
  commitAfterEachRead(ingest);
  const { bills, congressCounts, chartCounts, updated } = await billsListPage(
    db,
    { congress: 119, type: "hr", stage: "in-committee", page: 1 },
  );
  expect(bills.total).toBe(2);
  expect(chartCounts).toEqual([
    { stage: "in-committee", count: 2, awaitingUpdate: 1 },
    { stage: "not-loaded", count: 1, awaitingUpdate: 0 },
  ]);
  expect(sum(congressCounts)).toBe(4);
  expect(updated).toEqual(before);
});

test("without one snapshot the same reads disagree", async () => {
  commitAfterEachRead(ingest);
  const { total } = await listBills(db, { congress: 119, page: 1 });
  const counts = await stageCounts(db, { congress: 119 });
  expect(sum(counts)).not.toBe(total);
});

test("a bill's page and its time of the last update are of one state", async () => {
  const key = { congress: 119, type: "hr", number: 2 } as const;
  const expected = await getBill(db, key);
  const changes = commitAfterEachRead(ingest);
  expect(await billPage(db, key)).toEqual({
    bill: expected,
    votes: [],
    // As the two lists of bills above count them, although the change loads every bill.
    scale: [
      { stage: "in-committee", count: 2, labeled: 0, sameTopic: 0 },
      { stage: "not-loaded", count: 2, labeled: 0, sameTopic: 0 },
    ],
    updated: before,
    sources: ["Congress.gov"],
    behind: [],
  });
  // The bill, its actions, cosponsors, summary, and cost estimates, its votes, the counts of the
  // Congress, and the update time.
  expect(changes()).toBe(8);
  expect(await lastUpdated(db, ["members", "bills"])).toEqual(after);
});

test("a bill that is not stored has no page", async () => {
  expect(
    await billPage(db, { congress: 119, type: "hr", number: 9 }),
  ).toBeNull();
});

/** Every bill moves to another topic and becomes law, and the ingest does what it does. */
async function ingestTopics() {
  await ingest();
  await db.execute(
    sql`update bills set policy_area = 'Taxation', stage = 'law'`,
  );
}

test("the pages of topics show one state of the database, in a fixed number of reads", async () => {
  await db.execute(
    sql`update bills set policy_area = 'Education' where detail_version is not null`,
  );
  const labels = { total: 4, labeled: 2, waiting: 2 };
  const changes = commitAfterEachRead(ingestTopics);
  const all = await topicsPage(db, 119);
  // The counts by policy area and the update time.
  expect(changes()).toBe(2);
  expect(all.counts.filter(({ count }) => count > 0)).toEqual([
    {
      topic: expect.objectContaining({ policyArea: "Education" }),
      count: 2,
      laws: 0,
      awaitingUpdate: 1,
    },
  ]);
  expect(all).toMatchObject({ labels, updated: before });
});

test("so does the page of one topic", async () => {
  await db.execute(
    sql`update bills set policy_area = 'Education' where detail_version is not null`,
  );
  const request = { congress: 119, policyArea: "Education", page: 1 };
  const expected = await topicPage(db, request);
  const changes = commitAfterEachRead(ingestTopics);
  const page = await topicPage(db, request);
  // The bills and their total, the stages, the counts by policy area, and the update time.
  expect(changes()).toBe(5);
  expect(page).toEqual(expected);
  expect(page).toMatchObject({
    bills: { total: 2 },
    stages: [{ stage: "in-committee", count: 2, awaitingUpdate: 1 }],
    labels: { total: 4, labeled: 2, waiting: 2 },
    updated: before,
  });
});

/** Every member leaves, a new one serves in both chambers, and M1 sponsors every bill. */
async function ingestMembers() {
  await ingest();
  await db.execute(
    sql`update members set current_member = false, detail_synced_update_date = list_update_date`,
  );
  await db.execute(sql`update bills set sponsor_bioguide_id = 'M1'`);
  const [{ next } = { next: 0 }] = await db.execute<{ next: number }>(
    sql`select count(*)::int + 1 as next from members`,
  );
  await addMember(db, `M${next}`, {
    terms: [{ chamber: "house" }, { chamber: "senate", startYear: 2026 }],
  });
}

async function addMembers() {
  await addMember(db, "M1", {
    terms: [{ chamber: "house" }],
    parties: [democrat(2019)],
  });
  await addMember(db, "M2", { terms: [{ chamber: "senate" }] });
  await addMember(db, "M3", { detailSyncedUpdateDate: null });
  await db.execute(
    sql`update bills set sponsor_bioguide_id = 'M1' where number = 1 and type = 'hr'`,
  );
}

test("the list of a party's bills shows one state of the database", async () => {
  await addMembers();
  const list = { congress: 119, party: "D", page: 1 } as const;
  const expected = await billsListPage(db, list);
  const changes = commitAfterEachRead(ingestMembers);
  const page = await billsListPage(db, list);
  // The parties, the bills and their total, the stages of all and of the party, the bills whose
  // sponsor has no party, and the update time.
  expect(changes()).toBe(7);
  expect(page).toEqual(expected);
  expect(page.bills.total).toBe(1);
  expect(sum(page.chartCounts)).toBe(1);
});

test("the page of bills by party shows one state of the database", async () => {
  await addMembers();
  const expected = await partyBillsPage(db, { congress: 119 });
  const changes = commitAfterEachRead(ingestMembers);
  const page = await partyBillsPage(db, { congress: 119 });
  // The update time, the parties, the bills, those with a cosponsor of another party, and the stages.
  expect(changes()).toBe(5);
  expect(page).toEqual(expected);
  expect(page.rows.map(({ introduced }) => introduced)).toEqual([1, 3]);
  expect(sum(page.counts)).toBe(4);
  expect(page.updated).toEqual(before);
});

test("the members list shows one state of the database", async () => {
  await addMembers();
  const list = { congress: 119 };
  const expected = await membersListPage(db, list, before);
  const changes = commitAfterEachRead(ingestMembers);
  const page = await membersListPage(db, list, before);
  // Terms with their members, parties, the dates of every member, and the update time.
  expect(changes()).toBe(4);
  expect(page).toEqual(expected);
  expect(page.loading).toEqual({ notLoaded: 1, updatesWithoutTerm: 0 });
  const { house, senate } = page.byChamber;
  expect(page.members).toHaveLength(2);
  expect([...house, ...senate].map(({ serving }) => serving)).toEqual([
    true,
    true,
  ]);
  expect(page.updated).toEqual(before);
});

test("a member's page shows one state of the database", async () => {
  await addMembers();
  const expected = await memberPage(db, "M1", 1, before);
  const changes = commitAfterEachRead(ingestMembers);
  const page = await memberPage(db, "M1", 1, before);
  // Five for the member, the sponsored bills and their total, how many bills are loaded, the
  // votes with their totals, and the update time.
  expect(changes()).toBe(10);
  expect(page).toEqual(expected);
  expect(page).toMatchObject({
    member: { currentMember: true, sponsoredCount: 1 },
    sponsored: { total: 1 },
    loading: { total: 4, notLoaded: 2, awaitingUpdate: 1 },
    updated: before,
  });
});

test("a member who is not stored has no page", async () => {
  expect(await memberPage(db, "M1", 1, before)).toBeNull();
});

/** Every bill has an action and becomes law on the day of `before`, and every member leaves. */
async function ingestMilestones() {
  await ingestMembers();
  const [{ next } = { next: 0 }] = await db.execute<{ next: number }>(
    sql`select max(number) + 1 as next from votes`,
  );
  await addVote(next, "nay");
  await db.execute(
    sql`update bills set stage = 'law', milestones_version = 1, latest_action_date = '2026-12-01',
      introduced_date = '2026-12-01', passed_house_on = '2026-12-01', became_law_on = '2026-12-01',
      failed_senate_on = '2026-12-01'`,
  );
  await db.execute(
    sql`insert into bill_actions (bill_id, position, action_date)
      select id, 1, '2026-12-01' from bills on conflict do nothing`,
  );
}

test("the home page shows one state of the database, whatever commits between its reads", async () => {
  await addMembers();
  await addBill(db, "hr", 10, {
    stage: "passed-house",
    milestonesVersion: 1,
    passedHouseOn: "2026-11-30",
    latestActionDate: "2026-11-30",
    actionDays: ["2026-11-30"],
  });
  await addVote(1, "yea");
  // Without a vote of one chamber, or without a document, the page reads one less for each.
  await addVote(1, "yea", "senate");
  await addDocument(db, "2026-1");
  const request = { now: before };
  const expected = await homePage(db, request);
  const changes = commitAfterEachRead(ingestMilestones);
  const page = await homePage(db, request);
  // The totals, the days of the actions, the stages, the newest laws, the newest votes, the votes by
  // kind, the tallies of the members of each chamber, the topics, four for the members, two for the
  // update times, the documents by president and by month, two for the nominations, one for the
  // Supreme Court, and one for the figures on money.
  expect(changes()).toBe(21);
  expect(page).toEqual(expected);
  expect(page.activity).toMatchObject({
    total: 1,
    notLoaded: 2,
    awaitingUpdate: 1,
  });
  expect(sum(page.counts)).toBe(5);
  expect(page.laws).toEqual([]);
  expect(page.votes).toHaveLength(2);
  expect(page.members.byChamber.house).toHaveLength(1);
  expect(page.lastUpdated).toEqual(before);
});

test("once a second Congress has begun, the home page takes one more read to choose between them, in the same state", async () => {
  await addMembers();
  await addVote(1, "yea");
  await addVote(1, "yea", "senate");
  await addDocument(db, "2026-1");
  const request = { now: new Date("2027-01-10T12:00:00Z") };
  const expected = await homePage(db, request);
  const changes = commitAfterEachRead(ingestMilestones);
  expect(await homePage(db, request)).toEqual(expected);
  expect(changes()).toBe(22);
});

/** A new order is signed, and every stored document gets a new title. */
async function ingestDocuments() {
  await ingest();
  await db.execute(sql`update presidential_documents set title = 'New title'`);
  const [{ next } = { next: 0 }] = await db.execute<{ next: number }>(
    sql`select count(*)::int + 1 as next from presidential_documents`,
  );
  await addDocument(db, `2026-${next}`);
}

test("the president's page shows one state of the database", async () => {
  await addDocument(db, "2026-1");
  const list = { congress: 119, page: 1 };
  const expected = await presidentPage(db, list);
  const changes = commitAfterEachRead(ingestDocuments);
  const page = await presidentPage(db, list);
  // The president, the bills by stage, the update time, the documents by month, the list, and the
  // facts about the whole term.
  expect(changes()).toBe(6);
  expect(page).toEqual(expected);
  expect(page).toMatchObject({
    months: [{ count: 1 }],
    documents: { total: 1, items: [{ title: "Title of 2026-1" }] },
    updated: before,
  });
});

test("with a kind or on a later page those facts are left out, and so is their read", async () => {
  await addDocument(db, "2026-1");
  const changes = commitAfterEachRead(ingestDocuments);
  const { facts } = await presidentPage(db, {
    congress: 119,
    page: 1,
    kind: "executive-order",
  });
  expect(changes()).toBe(5);
  expect(facts).toBeNull();
  expect(
    (await presidentPage(db, { congress: 119, page: 2 })).facts,
  ).toBeNull();
  expect(changes()).toBe(10);
});

test("without a document of the term only the president, the bills, and the update time are read", async () => {
  const changes = commitAfterEachRead(async () => {});
  const { president, facts } = await presidentPage(db, {
    congress: 119,
    page: 1,
  });
  expect(changes()).toBe(3);
  expect([president, facts]).toEqual([null, null]);
});

test("the search page of a named bill shows one state of the database", async () => {
  const request = { q: "hr 2", congress: 119, now: before };
  const expected = await searchPage(db, request);
  const changes = commitAfterEachRead(ingest);
  const page = await searchPage(db, request);
  // Only the bill and the update time.
  expect(changes()).toBe(2);
  expect(page).toEqual(expected);
  expect(page.bill).toMatchObject({ title: "Title of hr 2", pending: true });
  expect(page.lastUpdated).toEqual(before);
});

test("so does that of a number no bill has", async () => {
  await addMembers();
  await db.execute(
    sql`update bills set title = 'To amend hr 77' where number > 1`,
  );
  const request = { q: "hr 77", congress: 119, now: before };
  const expected = await searchPage(db, request);
  const changes = commitAfterEachRead(ingestMembers);
  const page = await searchPage(db, request);
  // The bill, the titles and their total, the members and theirs, and the update time.
  expect(changes()).toBe(6);
  expect(page).toEqual(expected);
  expect(page.bill).toBeNull();
  expect(page.bills).toHaveLength(2);
  expect(page.billTotal).toBe(2);
  expect(page.lastUpdated).toEqual(before);
});

test("so do the members a search finds", async () => {
  await addMembers();
  const request = { q: "pat m", congress: 119, now: before };
  const expected = await searchPage(db, request);
  commitAfterEachRead(ingestMembers);
  const page = await searchPage(db, request);
  expect(page).toEqual(expected);
  expect(page.memberTotal).toBe(2);
  expect(page.members.map(({ serving }) => serving)).toEqual([true, true]);
});

const voteKey = { congress: 119, chamber: "house", session: 2 } as const;

/** A vote of M1 on H.R. 1, who changes what they cast each time the vote is stored again. */
const addVote = (
  number: number,
  cast: "yea" | "nay",
  chamber: "house" | "senate" = "house",
  bioguideId = "M1",
) =>
  db.transaction((tx) =>
    storeVote(tx, {
      ...voteKey,
      chamber,
      number,
      votedOn: "2026-11-30",
      votedAt: null,
      question: "On Passage",
      voteType: null,
      requirement: null,
      resultText: cast === "yea" ? "Passed" : "Failed",
      bill: { congress: 119, type: "hr", number: 1 },
      amendment: null,
      subject: null,
      tieBreaker: null,
      sourceUrl: "https://clerk.house.gov/evs/2026/roll001.xml",
      listStamp: "x",
      positions: [
        {
          bioguideId,
          name: `Pat ${bioguideId}`,
          party: "D",
          state: "OK",
          cast,
          castText: cast === "yea" ? "Yea" : "Nay",
        },
      ],
    }),
  );

/** The stored vote is corrected, a new one comes in, and M1 and every bill get new names. */
async function ingestVotes() {
  await ingest();
  await db.execute(sql`update members set direct_order_name = 'New name'`);
  await addVote(1, "nay");
  const [{ next } = { next: 0 }] = await db.execute<{ next: number }>(
    sql`select max(number) + 1 as next from votes`,
  );
  await addVote(next, "nay");
}

test("the list of votes shows one state of the database", async () => {
  await addMembers();
  await addVote(1, "yea");
  const list = { congress: 119, member: "M1", page: 1 };
  const expected = await votesListPage(db, list, before);
  const changes = commitAfterEachRead(ingestVotes);
  const page = await votesListPage(db, list, before);
  expect(changes()).toBeGreaterThan(2);
  expect(page).toEqual(expected);
  expect(page).toMatchObject({
    votes: { total: 1, items: [{ outcome: "passed", yeas: 1 }] },
    memberName: "Pat M1",
    updated: before,
  });
});

test("so does its page with the parts about the whole Congress, in a fixed number of reads", async () => {
  await addMembers();
  await addVote(1, "yea");
  await addVoteOf(db, 1, cast("D", 1, "yea"), { chamber: "senate" });
  const list = { congress: 119, page: 1 };
  const expected = await votesPage(db, list, before);
  const changes = commitAfterEachRead(ingestVotes);
  const page = await votesPage(db, list, before);
  // The counts by kind, the rows with their total, the update time, the tallies by month, and
  // those of the members of each chamber.
  expect(changes()).toBe(6);
  expect(page).toEqual(expected);
  expect(page.overview?.tallies).toHaveLength(2);
});

test("with another filter than the chamber those parts are left out, and so are their reads", async () => {
  await addMembers();
  await addVote(1, "yea");
  const changes = commitAfterEachRead(ingestVotes);
  const { overview } = await votesPage(
    db,
    { congress: 119, kind: "passage", page: 1 },
    before,
  );
  expect(changes()).toBe(3);
  expect(overview).toBeNull();
});

test("nor are they read for a chamber without votes", async () => {
  await addMembers();
  await addVote(1, "yea");
  const changes = commitAfterEachRead(ingestVotes);
  const page = await votesPage(
    db,
    { congress: 119, chamber: "senate", page: 1 },
    before,
  );
  // The counts by kind, the rows, whether the Congress has any vote, and the update time.
  expect(changes()).toBe(4);
  expect(page).toMatchObject({ hasVotes: true, overview: null });
});

test("the page of a vote shows one state of the database", async () => {
  await addMembers();
  await addVote(1, "yea");
  const key = { ...voteKey, number: 1 };
  const expected = await votePage(db, key);
  const changes = commitAfterEachRead(ingestVotes);
  const page = await votePage(db, key);
  expect(changes()).toBe(3);
  expect(page).toEqual(expected);
  expect(page).toMatchObject({
    vote: { outcome: "passed", yeas: 1 },
    members: [{ name: "Pat M1", cast: "yea" }],
    updated: before,
  });
});

test("the page on the parties shows one state of the database", async () => {
  await addMembers();
  // The vote that the ingest replaces with one of a single Democrat, which does not count.
  await addVoteOf(db, 1, [...cast("D", 1, "yea"), ...cast("R", 1, "nay")], {
    session: 2,
  });
  const expected = await partyVotesPage(db, { congress: 119 });
  const changes = commitAfterEachRead(ingestVotes);
  const page = await partyVotesPage(db, { congress: 119 });
  // The votes by month, the splits of the parties, and the update time.
  expect(changes()).toBe(3);
  expect(page).toEqual(expected);
  expect(page).toMatchObject({
    tallies: [{ votes: 1, counted: 1 }],
    splits: [
      { party: "D", cast: 1 },
      { party: "R", cast: 1 },
    ],
    updated: before,
  });
});

test("the table of members' votes shows one state of the database", async () => {
  await addMembers();
  await addVote(1, "yea");
  const expected = await membersVotesPage(db, { congress: 119 });
  const changes = commitAfterEachRead(ingestVotes);
  const page = await membersVotesPage(db, { congress: 119 });
  // The members with an ID, those without one, and the update time.
  expect(changes()).toBe(3);
  expect(page).toEqual(expected);
  expect(page).toMatchObject({
    members: [{ votes: 1, yes: 1, no: 0 }],
    updated: before,
  });
});

/** M1 has a vote in each chamber, and the last run stopped before it had the Senate's. */
async function addVotesOfBoth() {
  await addMembers();
  await addVote(1, "yea");
  await addVote(1, "yea", "senate");
  await db.execute(
    sql`update ingest_runs set summary = '{"senateStoppedBy": "fault"}' where source = 'votes'`,
  );
}

test("the votes on a bill's page are of the same state, with their parties in one read more", async () => {
  await addVotesOfBoth();
  const key = { congress: 119, type: "hr", number: 1 } as const;
  const expected = await billPage(db, key);
  const changes = commitAfterEachRead(ingestVotes);
  const page = await billPage(db, key);
  // As above, three for the sponsor, and one for the parties.
  expect(changes()).toBe(12);
  expect(page).toEqual(expected);
  expect(page).toMatchObject({
    votes: [
      { chamber: "house", outcome: "passed", parties: [{ yeas: 1 }] },
      { chamber: "senate", outcome: "passed", parties: [{ yeas: 1 }] },
    ],
    updated: before,
    sources: ["Congress.gov", "Senate.gov"],
    behind: [{ chamber: "senate", since: null }],
  });
});

test("so are those on a member's page, with no more reads than without them", async () => {
  await addVotesOfBoth();
  const expected = await memberPage(db, "M1", 1, before);
  const changes = commitAfterEachRead(ingestVotes);
  const page = await memberPage(db, "M1", 1, before);
  expect(changes()).toBe(10);
  expect(page).toEqual(expected);
  expect(page).toMatchObject({
    votes: { total: 2, items: [{ yeas: 1 }, { yeas: 1 }] },
    updated: before,
    sources: ["Congress.gov", "Senate.gov"],
    behind: [{ chamber: "senate", since: null }],
  });
});

test("a member without votes in a new Congress takes one more read, for those in the one before", async () => {
  await addMembers();
  await addMember(db, "M9", {
    terms: [
      { chamber: "house" },
      { chamber: "house", congress: 120, startYear: 2027 },
    ],
  });
  await addVote(1, "yea", "house", "M9");
  const expected = await memberPage(db, "M9", 1, before);
  const changes = commitAfterEachRead(ingestVotes);
  const page = await memberPage(db, "M9", 1, before);
  expect(changes()).toBe(11);
  expect(page).toEqual(expected);
  expect(page?.votes).toMatchObject({ congress: 120, total: 0, earlier: 119 });
});

/** Both halves of the last run of `votes` stopped. */
const stopBoth = () =>
  db.execute(
    sql`update ingest_runs set summary = '{"stoppedBy": "deadline", "senateStoppedBy": "cap"}' where source = 'votes'`,
  );
const house = { chamber: "house", since: null };
const senate = { chamber: "senate", since: null };

test("a bill's page says which chambers may be behind, whichever votes it has, in as many reads", async () => {
  await addMembers();
  await addVote(1, "yea");
  await stopBoth();
  expect(
    await billPage(db, { congress: 119, type: "hr", number: 1 }),
  ).toMatchObject({
    votes: [{ chamber: "house" }],
    // It shows no vote of the Senate.
    sources: ["Congress.gov"],
    behind: [house, senate],
  });
  const changes = commitAfterEachRead(ingest);
  expect(
    await billPage(db, { congress: 119, type: "hr", number: 2 }),
  ).toMatchObject({
    votes: [],
    updated: before,
    sources: ["Congress.gov"],
    behind: [house, senate],
  });
  expect(changes()).toBe(8);
});

test("the time of a page goes by the votes of the chambers it shows, and by no other", async () => {
  await addMembers();
  await addVote(1, "yea");
  const page = (number: number) =>
    billPage(db, { congress: 119, type: "hr", number });
  const summarize = (summary: object) =>
    db.execute(
      sql`update ingest_runs set summary = ${JSON.stringify(summary)}::text::jsonb where source = 'votes' and finished_at = ${before.toISOString()}::timestamptz`,
    );
  // The last run without a stop.
  const since = new Date("2026-11-20T00:00:00Z");
  const complete = {
    stoppedBy: null,
    pending: 0,
    listRejected: 0,
    senateStoppedBy: null,
    senatePending: 0,
    senateListRejected: 0,
  };
  await db.insert(ingestRuns).values({
    source: "votes",
    status: "succeeded",
    startedAt: since,
    finishedAt: since,
    summary: complete,
  });

  // H.R. 1 has a vote of the House, and H.R. 2 has none.
  await summarize({ ...complete, stoppedBy: "deadline" });
  const house = { chamber: "house", since };
  expect(await page(1)).toMatchObject({ updated: since, behind: [house] });
  expect(await page(2)).toMatchObject({ updated: before, behind: [house] });

  await summarize({ ...complete, senateStoppedBy: "cap" });
  const senate = { chamber: "senate", since };
  expect(await page(1)).toMatchObject({ updated: before, behind: [senate] });

  await summarize({ ...complete, pending: 1, senatePending: 1 });
  expect(await page(1)).toMatchObject({
    updated: before,
    behind: [{ chamber: "house", pending: 1, rejected: 0 }],
  });
  expect(await page(2)).toMatchObject({ updated: before, behind: [] });
});

test("the time of a bill's page without votes does not depend on the votes at all", async () => {
  const key = { congress: 119, type: "hr", number: 2 } as const;
  await stopBoth();
  await db.execute(
    sql`update ingest_runs set finished_at = '2026-11-20T00:00:00Z' where source = 'votes'`,
  );
  expect((await billPage(db, key))?.updated).toEqual(before);
  await db.execute(sql`delete from ingest_runs where source = 'votes'`);
  expect(await billPage(db, key)).toMatchObject({
    updated: before,
    behind: [],
  });
});

test("a member's page says it of the chambers of their terms in the Congress shown", async () => {
  await addMember(db, "H1", { terms: [{ chamber: "house" }] });
  await addMember(db, "S1", {
    terms: [
      { chamber: "house" },
      { chamber: "senate", congress: 120, startYear: 2027 },
    ],
  });
  await addMember(db, "B1", {
    terms: [{ chamber: "house" }, { chamber: "senate", startYear: 2026 }],
  });
  // Their details are not loaded, so nothing says which chamber they are in.
  await addMember(db, "N1");
  await addVote(1, "yea", "house", "B1");
  await stopBoth();
  const behind = async (bioguideId: string) => {
    const page = await memberPage(db, bioguideId, 1, before);
    return [page?.votes.total, page?.sources, page?.behind];
  };
  expect(await behind("H1")).toEqual([0, ["Congress.gov"], [house]]);
  expect(await behind("S1")).toEqual([0, ["Congress.gov"], [senate]]);
  expect(await behind("B1")).toEqual([1, ["Congress.gov"], [house, senate]]);
  expect(await behind("N1")).toEqual([0, ["Congress.gov"], [house, senate]]);
  // One vote that could not be loaded is said only beside votes of its chamber.
  await db.execute(
    sql`update ingest_runs set summary = '{"stoppedBy": null, "pending": 1, "senatePending": 1}' where source = 'votes'`,
  );
  expect(await behind("H1")).toEqual([0, ["Congress.gov"], []]);
  expect(await behind("B1")).toEqual([
    1,
    ["Congress.gov"],
    [{ chamber: "house", pending: 1, rejected: 0 }],
  ]);
});

test("the page of nominations shows one state of the database", async () => {
  await db.execute("truncate table nominations cascade");
  const add = (number: number) =>
    db.execute(sql`insert into nominations
      (congress, number, part_number, citation, is_military, received_on, list_update_date, needs_detail)
      values (119, ${number}, 0, ${`PN${number}`}, false, '2026-02-01', 'x', true)`);
  await add(1);
  // Two that one vote confirmed, without which the page does not look for the largest vote.
  await db.execute(sql`insert into nominations
    (congress, number, part_number, citation, is_military, is_list, received_on, list_update_date, needs_detail, rules_version, outcome, outcome_on, outcome_vote_session, outcome_vote_number)
    select 119, number, 0, 'PN' || number, false, false, '2026-01-01', 'x', false, 1, 'confirmed', '2026-06-01', 2, 7
    from generate_series(900, 901) as number`);
  await db.insert(ingestRuns).values({
    source: "nominations",
    status: "succeeded",
    startedAt: before,
    finishedAt: before,
  });
  const expected = await nominationsPage(db, { congress: 119, page: 1 });
  const changes = commitAfterEachRead(async () => {
    const [{ next } = { next: 0 }] = await db.execute<{ next: number }>(
      sql`select max(number) + 1 as next from nominations`,
    );
    await add(next);
    await db.insert(ingestRuns).values({
      source: "nominations",
      status: "succeeded",
      startedAt: after,
      finishedAt: after,
    });
  });
  const page = await nominationsPage(db, { congress: 119, page: 1 });
  // The counts, the days to a confirmation, the vote that confirmed the most, the nominations,
  // their posts, and the last run.
  expect(changes()).toBe(6);
  expect(page).toEqual(expected);
  expect(page).toMatchObject({
    list: { total: 3 },
    largestVote: { number: 7, count: 2 },
    updated: before,
  });
});

// The judgment and the positions come with their opinion, so they take no read of their own.
test("the page on the Supreme Court shows one state, in seven reads", async () => {
  await db.execute("truncate table court_opinions, court_arguments cascade");
  const run = (finishedAt: Date) =>
    db.insert(ingestRuns).values({
      source: "supreme-court",
      status: "succeeded",
      startedAt: finishedAt,
      finishedAt,
    });
  await run(before);
  await addOpinion(db, 2026, 1, { docketNumber: "25-1" });
  await addArgument(db, 2026, "25-1", "2026-11-01");
  const expected = await courtsPage(db, 2026);
  let next = 2;
  const changes = commitAfterEachRead(async () => {
    await run(after);
    await addOpinion(db, 2026, next, {
      docketNumber: "25-1",
      revisedOn: ["2026-12-02"],
    });
    await addArgument(db, 2026, `25-${next}`, "2026-11-01");
    await addJudgment(db, 2026, next - 1, { positions: { NG: "majority" } });
    next += 1;
  });
  expect(await courtsPage(db, 2026)).toEqual(expected);
  expect(changes()).toBe(7);
  await db.execute("truncate table court_opinions, court_arguments cascade");
});

test("the page on the Supreme Court reads only what belongs to a list it shows", async () => {
  const empty = "truncate table court_opinions, court_arguments cascade";
  const reads = commitAfterEachRead(async () => {});
  const readsNow = async () => {
    const before = reads();
    await courtsPage(db, 2026);
    return reads() - before;
  };
  await db.execute(empty);
  // The run, the opinions, and the arguments.
  expect(await readsNow()).toBe(3);
  await addArgument(db, 2026, "25-1", "2026-11-01");
  // And the opinions on the arguments.
  expect(await readsNow()).toBe(4);
  await db.execute(empty);
  await addOpinion(db, 2026, 1, { docketNumber: "25-1" });
  // And their revisions, arguments, and explainers.
  expect(await readsNow()).toBe(6);
  await db.execute(empty);
});

test("the page on money shows one state of the database", async () => {
  const load = (records = treasuryRecords()) =>
    db.transaction((tx) => storeTreasury(tx, records, before));
  const finish = (finishedAt: Date) =>
    db.insert(ingestRuns).values({
      source: "treasury",
      status: "succeeded",
      startedAt: finishedAt,
      finishedAt,
    });
  await db.execute(
    "truncate table treasury_debt, treasury_months, treasury_outlays_by_function",
  );
  await load();
  await finish(before);
  const expected = await moneyPage(db);
  const changes = commitAfterEachRead(async () => {
    const { days, months, lines } = treasuryRecords();
    await load({
      // Every total changes, and a day is new.
      days: [...days, ...days.slice(-1)].map((day, index) => ({
        ...day,
        recordDate: index < days.length ? day.recordDate : "2026-12-15",
        total: day.total + 100n,
      })),
      months: months.map((month) => ({
        ...month,
        receipts: month.receipts + 100n,
        outlays: month.outlays + 100n,
      })),
      lines: lines.map((line) => ({ ...line, yearToDate: 0n })),
    });
    await finish(after);
  });
  const page = await moneyPage(db);
  // The two newest days, the one a year before, the last of each year, the months, the purposes, and
  // the update time.
  expect(changes()).toBe(6);
  expect(page).toEqual(expected);
  expect(page.debt?.newest.recordDate).toBe("2026-12-14");
  expect(page.updated).toEqual(before);
});
