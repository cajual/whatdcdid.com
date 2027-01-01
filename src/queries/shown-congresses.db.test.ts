import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { addBill, addMember } from "../../test/db/rows";
import { addVote, cast } from "../../test/db/votes";
import { createDb } from "../db/client";
import { nominations } from "../db/schema";
import { allOf } from "../lib/congress-param";
import { homePage } from "./home";
import { shownCongresses } from "./shown-congresses";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

// The 120th Congress starts at noon in Washington, which is 17:00 UTC in January.
const before = new Date("2027-01-03T16:59:59Z");
const after = new Date("2027-01-03T17:00:00Z");

const shown = (now: Date, named: string | null = null) =>
  shownCongresses(db, named, now);

const law = { stage: "law", policyArea: "Taxation" } as const;

const addNomination = (congress: number, isMilitary = false) =>
  db.insert(nominations).values({
    congress,
    number: isMilitary ? 2 : 1,
    partNumber: 0,
    citation: "PN1",
    isMilitary,
    receivedOn: "2027-01-03",
    listUpdateDate: "x",
    needsDetail: true,
  });

beforeEach(async () => {
  await db.execute(
    "truncate table votes, bills, members, nominations, ingest_runs cascade",
  );
});

afterAll(close);

describe("with a record of every kind from the 119th Congress", () => {
  const all119 = { ...allOf(119), named: false };

  beforeEach(async () => {
    await addBill(db, "hr", 1, law);
    await addMember(db, "M1", { terms: [{ chamber: "house" }] });
    await addVote(db, 1, cast("R", 1, "yea"));
    await addNomination(119);
  });

  test("until the 120th begins, every kind is of the 119th, whatever is stored", async () => {
    await addBill(db, "hr", 1, { ...law, congress: 120 });
    expect(await shown(before)).toEqual(allOf(119));
    expect(await shown(before, "120")).toEqual(allOf(119));
  });

  test("once it has begun without records, every kind stays with the 119th", async () => {
    expect(await shown(after)).toEqual(all119);
    const page = await homePage(db, { now: after });
    expect(page.congresses).toEqual(all119);
    expect(page.laws.map(({ congress }) => congress)).toEqual([119]);
    expect(page.votes).toHaveLength(1);
    expect(page.members.byChamber.house).toHaveLength(1);
  });

  test("with bills of the 120th but no votes, only the bills move over", async () => {
    await addBill(db, "hr", 1, { congress: 120, policyArea: null });
    expect(await shown(after)).toEqual({ ...all119, bills: 120 });
    const page = await homePage(db, { now: after });
    expect(page.laws.map(({ congress }) => congress)).toEqual([119]);
    expect(page.votes.map(({ congress }) => congress)).toEqual([119]);
  });

  test("each other kind moves over with its own first record", async () => {
    await addBill(db, "hr", 1, { congress: 120, policyArea: "Taxation" });
    expect(await shown(after)).toEqual({ ...all119, bills: 120, topics: 120 });
    await addBill(db, "hr", 2, { ...law, congress: 120 });
    expect((await shown(after)).laws).toBe(120);
    await addVote(db, 1, cast("R", 1, "yea"), { congress: 120 });
    expect((await shown(after)).votes).toBe(120);
    await addMember(db, "M2", { terms: [{ chamber: "house", congress: 120 }] });
    expect((await shown(after)).members).toBe(120);
    // The pages are about the civilian nominations.
    await addNomination(120, true);
    expect((await shown(after)).nominations).toBe(119);
    await addNomination(120);
    expect(await shown(after)).toEqual({ ...allOf(120), named: false });
  });

  test("the Congress that the reader names is shown, with or without records", async () => {
    expect(await shown(after, "120")).toEqual(allOf(120));
    expect(await shown(after, "119")).toEqual(allOf(119));
    expect(await shown(after, "121")).toEqual(all119);
    const page = await homePage(db, { congress: 120, now: after });
    expect(page.laws).toEqual([]);
    expect(page.votes).toEqual([]);
  });

  test("outliers stay with the 119th until the votes of the 120th have one", async () => {
    const three = (last: "yea" | "not-voting") => [
      ...cast("R", 2, "yea"),
      ...cast("R", 1, last, 3),
    ];
    await db.execute("truncate table votes cascade");
    await addVote(db, 1, three("not-voting"));
    await addVote(db, 1, three("yea"), { congress: 120 });
    const page = await homePage(db, { now: after });
    expect(page.congresses.votes).toBe(120);
    expect(page.normsCongress).toBe(119);
    expect(page.norms.map(({ member }) => member.bioguideId)).toEqual([
      "R000003",
    ]);
    const named = await homePage(db, { congress: 120, now: after });
    expect(named).toMatchObject({ norms: [], normsCongress: 120 });
    await addVote(db, 2, three("not-voting"), { congress: 120 });
    const later = await homePage(db, { now: after });
    expect(later.normsCongress).toBe(120);
  });
});

test("without any record the Congress in session is shown", async () => {
  expect(await shown(after)).toEqual({ ...allOf(120), named: false });
  expect(await shown(before)).toEqual(allOf(119));
});
