import { expect, test } from "vitest";
import { createCongressClient } from "../congress/client";
import { fetchDetails } from "./details";
import type { SourceContext } from "./types";

test("an unexpected error starts no more records and waits for those in flight", async () => {
  const now = new Date("2026-12-30T12:00:00Z");
  const client = createCongressClient({
    fetch: async () => Response.json({}),
    apiKey: "test-key",
    budget: 10,
  });
  const ctx = {
    congress: client,
    clock: () => now,
    deadline: new Date("2026-12-30T12:20:00Z"),
    detailConcurrency: 2,
  } as unknown as SourceContext;
  const records = ["a", "b", "c"].map((label) => ({ label, failedAt: null }));
  const started: string[] = [];
  let finishSecond = () => {};
  const second = new Promise<void>((resolve) => {
    finishSecond = resolve;
  });
  let isSettled = false;
  const outcome = fetchDetails(ctx, records, 1, async (_client, { label }) => {
    started.push(label);
    if (label === "a") throw new Error("a bug");
    await second;
    return label;
  })
    .catch((error: unknown) => error)
    .finally(() => {
      isSettled = true;
    });
  await new Promise((resolve) => setImmediate(resolve));
  expect(isSettled).toBe(false);
  finishSecond();
  expect(await outcome).toEqual(new Error("a bug"));
  expect(started).toEqual(["a", "b"]);
});
