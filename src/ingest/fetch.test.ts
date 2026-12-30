import { expect, test } from "vitest";
import { withTimeout } from "./fetch";

const url = "https://feed.example/bills";
// Long enough that it cannot pass while a test runs. No test waits for it.
const timeoutMs = 60_000;

/** A fake fetch that records the init of its last call. */
function recordingFetch() {
  const calls: RequestInit[] = [];
  const fetchFn: typeof fetch = async (_input, init) => {
    calls.push(init ?? {});
    return new Response();
  };
  return { calls, fetchFn };
}

test("passes a signal that has not aborted yet", async () => {
  const { calls, fetchFn } = recordingFetch();
  await withTimeout(fetchFn, timeoutMs)(url);
  expect(calls[0]?.signal).toBeInstanceOf(AbortSignal);
  expect(calls[0]?.signal?.aborted).toBe(false);
});

test("keeps a signal passed in the init", async () => {
  const { calls, fetchFn } = recordingFetch();
  await withTimeout(fetchFn, timeoutMs)(url, { signal: AbortSignal.abort() });
  expect(calls[0]?.signal?.aborted).toBe(true);
});

test("keeps the signal of a Request", async () => {
  const { calls, fetchFn } = recordingFetch();
  const request = new Request(url, { signal: AbortSignal.abort() });
  await withTimeout(fetchFn, timeoutMs)(request);
  expect(calls[0]?.signal?.aborted).toBe(true);
});

test("passes the other init fields through unchanged", async () => {
  const { calls, fetchFn } = recordingFetch();
  const headers = { accept: "application/json" };
  await withTimeout(fetchFn, timeoutMs)(url, { method: "POST", headers });
  expect(calls[0]?.method).toBe("POST");
  expect(calls[0]?.headers).toBe(headers);
});
