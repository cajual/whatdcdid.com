import { expect, test } from "vitest";
import {
  afterFailure,
  type Failed,
  formatFailed,
  keepFailed,
  maxFailed,
  parseFailed,
} from "./supreme-court-waits";

const now = new Date("2027-01-01T12:00:00Z");
const hours = (count: number) =>
  new Date(now.getTime() + count * 60 * 60 * 1000);

test("the wait grows with each failure, up to seven days", () => {
  let failed: Failed | undefined;
  const waits = [];
  for (let times = 0; times < 6; times += 1) {
    failed = afterFailure("2026-3", "404", failed, now);
    waits.push([failed.count, failed.notBefore]);
  }
  expect(waits).toEqual([
    [1, now],
    [2, hours(3)],
    [3, hours(24)],
    [4, hours(168)],
    [5, hours(168)],
    [6, hours(168)],
  ]);
});

test("a temporary failure is tried again at once twice, and then waits as others do", () => {
  let failed: Failed | undefined;
  const times = [];
  for (let count = 0; count < 6; count += 1) {
    failed = afterFailure("2026-3", "500", failed, now, { isTemporary: true });
    times.push(failed.notBefore);
  }
  expect(times).toEqual([
    now,
    now,
    hours(3),
    hours(24),
    hours(168),
    hours(168),
  ]);
});

test("a line is read as it was written", () => {
  const failed = {
    label: "2026-3",
    reason: "several entries",
    count: 2,
    notBefore: hours(3),
  };
  expect(formatFailed(failed)).toBe(
    "2026-3: several entries; 2; 2027-01-01T15:00:00.000Z",
  );
  expect(parseFailed(formatFailed(failed))).toEqual(failed);
});

test("a line from before there were waits is one failure without a wait", () => {
  expect(parseFailed("2026-3: no entry")).toEqual({
    label: "2026-3",
    reason: "no entry",
    count: 1,
    notBefore: new Date(0),
  });
  expect(parseFailed("nonsense")).toBeNull();
  expect(parseFailed("2026-3: 404; 2; soon")).toBeNull();
});

test("beyond the bound, those that may be asked first are left out", () => {
  const all = Array.from({ length: maxFailed + 2 }, (_, index) => ({
    label: `2026-${index}`,
    reason: "404",
    count: 4,
    notBefore: hours(index === 5 || index === 9 ? 0 : 168),
  }));
  const kept = keepFailed(all);
  expect(kept).toEqual(all.filter((_, index) => index !== 5 && index !== 9));
});
