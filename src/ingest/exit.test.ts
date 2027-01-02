import { expect, test } from "vitest";
import { judgeResults } from "./exit";
import type { RunResult } from "./types";

const now = new Date("2027-01-02T08:05:00Z");

const unavailable = (source: string): RunResult => ({
  source,
  status: "failed",
  error: "no response",
  isTransient: true,
});
const broken = (source: string): RunResult => ({
  source,
  status: "failed",
  error: "401",
});
const succeededAt = (source: string, finishedAt: string) => ({
  source,
  finishedAt: new Date(finishedAt),
});
const recent = "2027-01-02T06:05:00Z";

test("a run without a failure is fine and has no notes", () => {
  const results: RunResult[] = [
    { source: "a", status: "succeeded", summary: {} },
    { source: "b", status: "skipped" },
  ];
  expect(judgeResults(results, [], now)).toEqual({
    isOk: true,
    notes: new Map(),
  });
});

test("an unavailable service does not fail the run if the source succeeded lately, and the note says so", () => {
  const verdict = judgeResults(
    [unavailable("bills"), unavailable("votes")],
    [succeededAt("votes", recent), succeededAt("bills", recent)],
    now,
  );
  expect(verdict.isOk).toBe(true);
  expect(verdict.notes.get("bills")).toBe(
    "the outside service was unavailable, and bills last succeeded at 2027-01-02T06:05:00Z, so this failure does not set the exit code",
  );
  expect([...verdict.notes.keys()]).toEqual(["bills", "votes"]);
});

test.each([
  ["5 h 59 min", "2027-01-02T02:06:00Z", true],
  ["6 h", "2027-01-02T02:05:00Z", true],
  ["6 h 1 min", "2027-01-02T02:04:00Z", false],
])("with the last success %s ago, isOk is right", (_age, finishedAt, isOk) => {
  const verdict = judgeResults(
    [unavailable("bills")],
    [succeededAt("bills", finishedAt)],
    now,
  );
  expect(verdict.isOk).toBe(isOk);
  expect(verdict.notes.size).toBe(isOk ? 1 : 0);
});

test.each([
  ["the source has never succeeded", []],
  ["only another source has succeeded", [succeededAt("votes", recent)]],
])("an unavailable service fails the run if %s", (_name, successes) => {
  expect(judgeResults([unavailable("bills")], successes, now)).toEqual({
    isOk: false,
    notes: new Map(),
  });
});

test("any other failure fails the run, however recent the last success", () => {
  expect(
    judgeResults([broken("bills")], [succeededAt("bills", recent)], now),
  ).toEqual({ isOk: false, notes: new Map() });
});

test("one failure that counts fails the run, and the other keeps its note", () => {
  const verdict = judgeResults(
    [unavailable("bills"), broken("votes")],
    [succeededAt("bills", recent), succeededAt("votes", recent)],
    now,
  );
  expect(verdict.isOk).toBe(false);
  expect([...verdict.notes.keys()]).toEqual(["bills"]);
});
