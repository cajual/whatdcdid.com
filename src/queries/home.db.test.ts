import { afterAll, beforeEach, expect, test } from "vitest";
import { addBill, listedOnly, reserved } from "../../test/db/rows";
import { createDb } from "../db/client";
import { recentActivity } from "./home";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

beforeEach(async () => {
  await db.execute("truncate table bills cascade");
});

afterAll(close);

test("the newest actions of one Congress, without reserved numbers", async () => {
  await addBill(db, "hr", 1, reserved);
  await addBill(db, "hr", 2, { latestActionDate: "2025-06-03" });
  await addBill(db, "hr", 3, {
    latestActionDate: "2025-06-05",
    latestActionText: null,
  });
  await addBill(db, "hr", 4, {
    ...listedOnly,
    latestActionDate: "2025-06-04",
  });
  await addBill(db, "hr", 5, {
    congress: 120,
    latestActionDate: "2027-01-04",
  });

  const activity = await recentActivity(db, { congress: 119, limit: 10 });
  expect(activity).toEqual([
    {
      congress: 119,
      type: "hr",
      number: 3,
      title: "Title of hr 3",
      latestActionDate: "2025-06-05",
      latestActionText: null,
      displayStage: "in-committee",
      pending: false,
    },
    expect.objectContaining({
      number: 4,
      displayStage: "not-loaded",
      pending: true,
    }),
    expect.objectContaining({
      number: 2,
      latestActionText: "Referred to a committee.",
    }),
  ]);
  expect(await recentActivity(db, { congress: 119, limit: 2 })).toEqual(
    activity.slice(0, 2),
  );
});

test("breaks a tie on the date by type, then number", async () => {
  await addBill(db, "s", 1);
  await addBill(db, "hr", 10);
  await addBill(db, "hr", 9);
  const read = async () =>
    (await recentActivity(db, { congress: 119, limit: 10 })).map(
      ({ type, number }) => `${type} ${number}`,
    );
  expect(await read()).toEqual(["hr 9", "hr 10", "s 1"]);
  expect(await read()).toEqual(["hr 9", "hr 10", "s 1"]);
});

test.each([2_147_483_648, 119.5, 0, -1, Number.NaN])(
  "nothing for a Congress of %s",
  async (congress) => {
    await addBill(db, "hr", 1);
    expect(await recentActivity(db, { congress, limit: 10 })).toEqual([]);
  },
);
