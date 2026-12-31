import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { addBill, listedOnly } from "../../test/db/rows";
import { createDb } from "../db/client";
import { listBills, stageCounts } from "./bills";
import { topicPage, topicsPage } from "./topics";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

beforeEach(async () => {
  await db.execute("truncate table members, bills, ingest_runs cascade");
});

afterAll(close);

const education = { policyArea: "Education" };

describe("topicsPage", () => {
  test("counts the bills and the laws of each topic in one Congress", async () => {
    await addBill(db, "hr", 1, { ...education, stage: "law" });
    await addBill(db, "hr", 2, { ...education, stage: "veto-overridden" });
    await addBill(db, "hr", 3, { ...education, needsDetail: true });
    await addBill(db, "hr", 4, { policyArea: "Taxation" });
    await addBill(db, "hr", 5, { ...education, congress: 120, stage: "law" });
    const { counts } = await topicsPage(db, 119);
    expect(counts).toHaveLength(32);
    const found = counts.filter(({ count }) => count > 0);
    expect(found).toEqual([
      {
        topic: expect.objectContaining({ slug: "schools-and-education" }),
        count: 3,
        laws: 2,
        awaitingUpdate: 1,
      },
      {
        topic: expect.objectContaining({ slug: "taxes" }),
        count: 1,
        laws: 0,
        awaitingUpdate: 0,
      },
    ]);
  });

  test("counts apart the bills that no topic has", async () => {
    await addBill(db, "hr", 1, education);
    await addBill(db, "hr", 2);
    await addBill(db, "hr", 3, listedOnly);
    // An area that the vocabulary does not have.
    await addBill(db, "hr", 4, { policyArea: "Outer Space" });
    const { labels } = await topicsPage(db, 119);
    expect(labels).toEqual({ total: 4, labeled: 1, waiting: 1 });
  });

  test("a Congress that no row can have is empty", async () => {
    await addBill(db, "hr", 1, education);
    for (const congress of [120, 0, 119.5, 2_147_483_648]) {
      const { counts, labels } = await topicsPage(db, congress);
      expect(labels, String(congress)).toEqual({
        total: 0,
        labeled: 0,
        waiting: 0,
      });
      expect(counts.every(({ count }) => count === 0)).toBe(true);
    }
  });
});

describe("topicPage", () => {
  const request = { congress: 119, ...education, page: 1 };

  test("lists the topic's bills with the newest action first, and their stages", async () => {
    await addBill(db, "hr", 1, {
      ...education,
      latestActionDate: "2025-02-01",
    });
    await addBill(db, "s", 2, {
      ...education,
      latestActionDate: "2025-03-01",
      stage: "law",
    });
    await addBill(db, "hr", 3, { policyArea: "Taxation" });
    await addBill(db, "hr", 4, { ...education, congress: 120 });
    await addBill(db, "hr", 5, listedOnly);
    const page = await topicPage(db, request);
    expect(page.bills.items.map(({ number }) => number)).toEqual([2, 1]);
    expect(page.bills).toMatchObject({ total: 2, page: 1, pages: 1 });
    expect(page.stages).toEqual([
      { stage: "in-committee", count: 1, awaitingUpdate: 0 },
      { stage: "law", count: 1, awaitingUpdate: 0 },
    ]);
    expect(page.labels).toEqual({ total: 4, labeled: 3, waiting: 1 });
  });

  test("a stage limits the list and not the stages, and 50 bills are a page", async () => {
    for (let number = 1; number <= 51; number += 1) {
      await addBill(db, "hr", number, education);
    }
    await addBill(db, "hr", 52, { ...education, stage: "law" });
    const page = await topicPage(db, {
      ...request,
      stage: "in-committee",
      page: 2,
    });
    expect(page.bills).toMatchObject({ total: 51, page: 2, pages: 2 });
    expect(page.bills.items).toHaveLength(1);
    expect(page.stages.map(({ count }) => count)).toEqual([51, 1]);
  });
});

test("a policy area without a topic matches nothing, and is not left out as a filter", async () => {
  await addBill(db, "hr", 1, education);
  for (const policyArea of ["", "\0", "education", "Outer Space"]) {
    const filters = { congress: 119, policyArea };
    expect((await listBills(db, { ...filters, page: 1 })).total).toBe(0);
    expect(await stageCounts(db, filters)).toEqual([]);
  }
});
