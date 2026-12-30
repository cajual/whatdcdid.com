import { afterEach, expect, test, vi } from "vitest";
import { handleRequest, isDatabaseUnavailable } from "./unavailable";

afterEach(() => {
  vi.restoreAllMocks();
});

test("passes a normal response through", async () => {
  const ok = new Response("hi", { status: 200 });
  expect(await handleRequest(async () => ok)).toBe(ok);
});

test("rethrows an error that is not a database outage", async () => {
  await expect(
    handleRequest(async () => {
      throw new TypeError("x is not a function");
    }),
  ).rejects.toThrow(TypeError);
});

test("recognises a connection failure on the cause chain", () => {
  const inner = Object.assign(new Error("connect ECONNREFUSED"), {
    code: "ECONNREFUSED",
  });
  expect(
    isDatabaseUnavailable(new Error("Failed query", { cause: inner })),
  ).toBe(true);
});

test.each([
  ["08006", true],
  ["53300", true],
  ["57P01", true],
  ["EAI_AGAIN", true],
  ["CONNECT_TIMEOUT", true],
  ["CONNECTION_CLOSED", true],
  ["CONNECTION_DESTROYED", true],
  // A query after our own code closed the pool, which is a bug.
  ["CONNECTION_ENDED", false],
  ["23505", false],
  // A cancelled query, which shares class 57 with the shutdown codes.
  ["57014", false],
])("an error with code %s is an outage: %s", (code, expected) => {
  expect(isDatabaseUnavailable(Object.assign(new Error("x"), { code }))).toBe(
    expected,
  );
});

test("a thrown value that is not an error is not an outage", () => {
  expect(isDatabaseUnavailable("a string")).toBe(false);
});

test("turns a database outage into a 503 page without the error text", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const outage = Object.assign(
    new Error("connect ECONNREFUSED 10.0.0.5:5432"),
    {
      code: "ECONNREFUSED",
    },
  );
  const res = await handleRequest(async () => {
    throw outage;
  });
  expect(res.status).toBe(503);
  expect(res.headers.get("retry-after")).toBe("60");
  const body = await res.text();
  expect(body).toContain("temporarily unavailable");
  expect(body).not.toContain("ECONNREFUSED");
  expect(body).not.toContain("10.0.0.5");
  expect(log).toHaveBeenCalledWith(expect.any(String), outage);
});
