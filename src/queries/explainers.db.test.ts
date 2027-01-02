import { afterAll, beforeEach, expect, test } from "vitest";
import { addExplainer, addOpinion } from "../../test/db/courts";
import { explanation } from "../../test/explainers";
import { createDb } from "../db/client";
import { opinionExplainers } from "./explainers";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

const generatedAt = new Date("2026-12-31T12:00:00Z");

beforeEach(async () => {
  await db.execute("truncate table court_opinions, explainers cascade");
});

afterAll(close);

test("returns the explanations of the term's opinions, by number", async () => {
  for (const [term, rNumber] of [
    [2026, 1],
    [2026, 2],
    [2026, 9],
    [2025, 3],
  ] as const) {
    await addOpinion(db, term, rNumber);
  }
  await addExplainer(db, 2026, 1, { generatedAt });
  await addExplainer(db, 2026, 2, { subjectKind: "other" });
  await addExplainer(db, 2025, 3);
  expect(await opinionExplainers(db, 2026)).toEqual(
    new Map([
      [1, { body: explanation, model: "claude-opus-5-6", generatedAt }],
    ]),
  );
  expect(await opinionExplainers(db, 2024)).toEqual(new Map());
});

test("leaves out a row that does not have the shape the page lays out", async () => {
  await addOpinion(db, 2026, 1);
  await addOpinion(db, 2026, 2);
  await addExplainer(db, 2026, 1, {
    body: { ...explanation, whatHappened: "one text" },
  });
  await addExplainer(db, 2026, 2);
  expect([...(await opinionExplainers(db, 2026)).keys()]).toEqual([2]);
});
