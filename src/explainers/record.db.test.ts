import { and, eq } from "drizzle-orm";
import { afterAll, expect, test } from "vitest";
import { addExplainer, addOpinion } from "../../test/db/courts";
import { createDb } from "../db/client";
import { courtOpinions, explainers } from "../db/schema";
import { recordColumns, underItsNumber } from "./record";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

afterAll(close);

test("an opinion's record has only its own revisions, in a query with a join or without", async () => {
  await db.execute("truncate table court_opinions, explainers cascade");
  await addOpinion(db, 2025, 7, { revisedOn: ["2026-02-02"] });
  await addOpinion(db, 2026, 7, { revisedOn: ["2026-12-20"] });
  await addOpinion(db, 2026, 3);
  await addExplainer(db, 2026, 3);
  const isOne = (rNumber: number) =>
    and(eq(courtOpinions.term, 2026), eq(courtOpinions.rNumber, rNumber));
  const revisionsOf = async (rNumber: number) => {
    const [alone] = await db
      .select(recordColumns)
      .from(courtOpinions)
      .where(isOne(rNumber));
    const [joined] = await db
      .select(recordColumns)
      .from(courtOpinions)
      .leftJoin(explainers, underItsNumber)
      .where(isOne(rNumber));
    return [alone, joined].map((row) => row?.revisions);
  };
  expect(await revisionsOf(3)).toEqual([null, null]);
  const own = [["2026-12-20", expect.stringContaining("2026/7-2026-12-20")]];
  expect(await revisionsOf(7)).toEqual([own, own]);
});
