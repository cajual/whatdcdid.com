import { expect, test } from "vitest";
import { isTransientFailure, RequestError, withTimeout } from "./fetch";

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

const unavailable = new RequestError("GET /bill: 503", {
  status: 503,
  isTransient: true,
});
const refused = (cause?: unknown) =>
  new RequestError("GET /bill: 403", {
    status: 403,
    isTransient: false,
    cause,
  });

function cycle(): Error {
  const inner = new Error("inner");
  const outer = new Error("outer", { cause: inner });
  inner.cause = outer;
  return outer;
}

test.each([
  ["a transient request error", unavailable, true],
  [
    "one wrapped twice",
    new Error("x", { cause: new Error("y", { cause: unavailable }) }),
    true,
  ],
  ["a request error that is not transient", refused(), false],
  ["one that followed a transient one", refused(unavailable), false],
  ["another error", new Error("x"), false],
  ["another error with a cause", new Error("x", { cause: "503" }), false],
  ["a cycle of causes", cycle(), false],
  ["something that is not an error", "503", false],
])("%s: is the failure transient", (_name, error, isTransient) => {
  expect(isTransientFailure(error)).toBe(isTransient);
});
