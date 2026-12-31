import { count } from "drizzle-orm";
import { afterAll, beforeEach, expect, test } from "vitest";
import { addBill } from "../../test/db/rows";
import { createDb, type Db } from "../db/client";
import { bills } from "../db/schema";
import { inSnapshot } from "./snapshot";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

beforeEach(async () => {
  await db.execute("truncate table bills cascade");
});

afterAll(close);

const countBills = async (from: Db) =>
  (await from.select({ total: count() }).from(bills))[0]?.total;

test("does not see a write committed between two of its reads", async () => {
  await inSnapshot(db, async (snapshot) => {
    expect(await countBills(snapshot)).toBe(0);
    // `db` uses another connection, so this commits while the snapshot is open.
    await addBill(db, "hr", 1);
    expect(await countBills(db)).toBe(1);
    expect(await countBills(snapshot)).toBe(0);
  });
});

test("refuses a write", async () => {
  await expect(
    inSnapshot(db, (snapshot) => addBill(snapshot, "hr", 1)),
  ).rejects.toMatchObject({ cause: { code: "25006" } });
});

test("a snapshot inside a snapshot reads the same rows", async () => {
  await inSnapshot(db, async (outer) => {
    expect(await countBills(outer)).toBe(0);
    await addBill(db, "hr", 1);
    await inSnapshot(outer, async (inner) => {
      expect(inner).toBe(outer);
      expect(await countBills(inner)).toBe(0);
    });
  });
});
