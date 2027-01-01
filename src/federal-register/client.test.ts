import { afterEach, expect, test, vi } from "vitest";
import { z } from "zod";
import {
  createFederalRegisterClient,
  type FederalRegisterError,
} from "./client";

const address = "https://www.federalregister.gov/api/v1/documents.json?a=1";
const schema = z.object({ text: z.string() }).transform(({ text }) => text);

/** A client that gives `answer` to every request. */
function setUp(answer: () => Response | Error) {
  const requests: { url: string; init: RequestInit | undefined }[] = [];
  const client = createFederalRegisterClient(async (input, init) => {
    requests.push({ url: String(input), init });
    const response = answer();
    if (response instanceof Error) throw response;
    return response;
  });
  return { client, requests };
}

const errorFrom = (answer: () => Response | Error) =>
  setUp(answer)
    .client.get(address, schema)
    .then(
      () => {
        throw new Error("expected a rejection");
      },
      (error: FederalRegisterError) => error,
    );

afterEach(() => vi.restoreAllMocks());

test("a request names the site, follows no redirect, and ends after 20 seconds", async () => {
  const timeout = vi.spyOn(AbortSignal, "timeout");
  const { client, requests } = setUp(() => Response.json({ text: "a" }));
  expect(await client.get(address, schema)).toBe("a");
  expect(requests).toMatchObject([
    { url: address, init: { redirect: "manual" } },
  ]);
  expect([...new Headers(requests[0]?.init?.headers)]).toEqual([
    ["user-agent", "presidential-documents-reader/1.0"],
  ]);
  expect(timeout.mock.calls).toEqual([[20_000]]);
  expect(client.requests).toBe(1);
});

test.each([
  "http://www.federalregister.gov/api/v1/documents.json",
  "https://www.federalregister.gov.example/api/v1/documents.json",
  "https://www.federalregister.gov/documents/2026",
  "nonsense",
])("%s is not requested", async (other) => {
  const { client, requests } = setUp(() => Response.json({ text: "a" }));
  await expect(client.get(other, schema)).rejects.toThrow(TypeError);
  expect(requests).toEqual([]);
});

test.each([
  [429, true],
  [503, true],
  [400, false],
  [302, false],
])("status %i is an error, transient: %s", async (status, isTransient) => {
  expect(
    await errorFrom(() => new Response("secret", { status })),
  ).toMatchObject({
    name: "FederalRegisterError",
    message: `GET /api/v1/documents.json: ${status}`,
    status,
    isTransient,
  });
});

test("no answer is a transient error", async () => {
  expect(await errorFrom(() => new TypeError("fetch failed"))).toMatchObject({
    message: "GET /api/v1/documents.json: no response",
    status: null,
    isTransient: true,
  });
});

test("a body that breaks off is a transient error", async () => {
  const broken = new ReadableStream({
    pull: (controller) => controller.error(new Error("reset")),
  });
  expect(await errorFrom(() => new Response(broken))).toMatchObject({
    message: "GET /api/v1/documents.json: 200, but the body did not arrive",
    isTransient: true,
  });
});

test.each([
  ["is larger than 10000000 bytes", () => new Response("a".repeat(10_000_001))],
  ["is not JSON", () => new Response("<html>")],
  [
    "does not match the schema at text: Invalid input: expected string, received number",
    () => Response.json({ text: 1 }),
  ],
])("a body that %s is refused for good", async (problem, answer) => {
  const error = await errorFrom(answer);
  expect(error.message).toBe(
    `GET /api/v1/documents.json: 200, but the body ${problem}`,
  );
  expect(error).toMatchObject({ status: 200, isTransient: false });
  // The parser's error can quote the body.
  expect(error.cause).toBeUndefined();
});
