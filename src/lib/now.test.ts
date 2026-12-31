import { afterEach, expect, test, vi } from "vitest";
import { now } from "./now";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

test("E2E_NOW fixes the time", () => {
  vi.stubEnv("E2E_NOW", "2026-12-15T12:00:00Z");
  expect(now()).toEqual(new Date("2026-12-15T12:00:00Z"));
});

test("without E2E_NOW it is the clock's time", () => {
  vi.stubEnv("E2E_NOW", undefined);
  vi.useFakeTimers({ now: new Date("2027-02-01T08:00:00Z") });
  expect(now()).toEqual(new Date("2027-02-01T08:00:00Z"));
});

test("an E2E_NOW that is not a time is an error that names it", () => {
  vi.stubEnv("E2E_NOW", "noon");
  expect(() => now()).toThrow("E2E_NOW");
});
