import { afterAll, beforeEach, expect, test } from "vitest";
import { explanation } from "../../test/explainers";
import { createDb } from "../db/client";
import { explainers } from "../db/schema";
import { explainersFor } from "./explainers";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

const generatedAt = new Date("2026-12-31T12:00:00Z");
const row = (subjectKey: string, body: unknown = explanation) => ({
  subjectKind: "court-opinion",
  subjectKey,
  body,
  model: "claude-opus-5-6",
  promptVersion: 1,
  sourceHash: "a.b",
  generatedAt,
});

beforeEach(async () => {
  await db.execute("truncate table explainers");
});

afterAll(close);

test("returns the explanations asked for, by key", async () => {
  await db
    .insert(explainers)
    .values([
      row("2026-1"),
      row("2026-2"),
      { ...row("2026-3"), subjectKind: "other" },
    ]);
  expect(
    await explainersFor(db, "court-opinion", ["2026-1", "2026-3", "2026-9"]),
  ).toEqual(
    new Map([
      ["2026-1", { body: explanation, model: "claude-opus-5-6", generatedAt }],
    ]),
  );
  expect(await explainersFor(db, "court-opinion", [])).toEqual(new Map());
});

test("leaves out a row that does not have the shape the page lays out", async () => {
  await db
    .insert(explainers)
    .values([
      row("2026-1", { ...explanation, whatHappened: "one text" }),
      row("2026-2"),
    ]);
  const found = await explainersFor(db, "court-opinion", ["2026-1", "2026-2"]);
  expect([...found.keys()]).toEqual(["2026-2"]);
});
