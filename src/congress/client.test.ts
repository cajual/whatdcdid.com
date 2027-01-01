import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { z } from "zod";
import {
  type CongressApiError,
  createCongressClient,
  RequestBudgetExhausted,
} from "./client";

const apiKey = "test-key-abc123";
const anything = z.unknown();
const page = z
  .object({
    things: z.array(z.string()),
    pagination: z.object({
      count: z.number().exactOptional(),
      next: z.string().exactOptional(),
    }),
  })
  .transform(({ things, pagination }) => ({ items: things, ...pagination }));

function fixture(name: string): string {
  const file = new URL(`../../test/fixtures/congress/${name}`, import.meta.url);
  return readFileSync(file, "utf8");
}

function json(body: unknown): Response {
  return Response.json(body);
}

/** A client whose fetch gives `answers` in order. An Error is thrown, a Response returned. */
function setUp(answers: (Response | Error)[], budget = 10) {
  const requests: { url: URL; init: RequestInit | undefined }[] = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    const answer = answers[requests.length];
    requests.push({ url: new URL(String(input)), init });
    if (answer === undefined) throw new Error("unexpected request");
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const client = createCongressClient({ fetch: fakeFetch, apiKey, budget });
  return { client, requests };
}

/** The error a promise rejects with. Fails the test if it resolves. */
async function errorFrom(promise: Promise<unknown>): Promise<CongressApiError> {
  return promise.then(
    () => {
      throw new Error("expected a rejection");
    },
    (error) => error,
  );
}

test("a request asks for JSON and sends the key in a header only", async () => {
  const { client, requests } = setUp([json({ bill: 1 })]);
  const result = await client.get("/bill/119/hr/1", anything, { a: "b c" });
  expect(result).toEqual({ bill: 1 });
  expect(requests).toHaveLength(1);
  const [request] = requests;
  expect(request?.url.origin).toBe("https://api.congress.gov");
  expect(request?.url.pathname).toBe("/v3/bill/119/hr/1");
  expect(Object.fromEntries(request?.url.searchParams ?? [])).toEqual({
    a: "b c",
    format: "json",
  });
  expect(new Headers(request?.init?.headers).get("X-Api-Key")).toBe(apiKey);
  expect(request?.url.href).not.toContain(apiKey);
});

test("getAll follows next across pages and keeps the order", async () => {
  // The API leaves a space unencoded in `next`, as here.
  const next = (offset: number) =>
    `https://api.congress.gov/v3/bill/119?sort=updateDate desc&offset=${offset}&limit=250&format=json`;
  const { client, requests } = setUp([
    json({ things: ["a", "b"], pagination: { next: next(250) } }),
    json({ things: ["c"], pagination: { next: next(500) } }),
    json({ things: ["d"], pagination: {} }),
  ]);
  const items = await client.getAll("/bill/119", page, {
    sort: "updateDate desc",
  });
  expect(items).toEqual(["a", "b", "c", "d"]);
  expect(requests.map(({ url }) => url.searchParams.get("offset"))).toEqual([
    null,
    "250",
    "500",
  ]);
  for (const { url, init } of requests) {
    expect(url.searchParams.get("limit")).toBe("250");
    expect(url.searchParams.get("sort")).toBe("updateDate desc");
    expect(new Headers(init?.headers).get("X-Api-Key")).toBe(apiKey);
  }
});

test("getList gives the items of every page and the count of the first", async () => {
  const next = "https://api.congress.gov/v3/bill/119?offset=250";
  const { client, requests } = setUp([
    json({ things: ["a", "b"], pagination: { count: 3, next } }),
    json({ things: ["c", "d"], pagination: { count: 4 } }),
  ]);
  const list = await client.getList("/bill/119", page, { sort: "title" });
  expect(list).toEqual({ items: ["a", "b", "c", "d"], count: 3 });
  expect(requests[0]?.url.search).toBe("?sort=title&limit=250&format=json");
  expect(requests[1]?.url.href).toBe(next);
});

test("getList accepts a count of 0", async () => {
  const { client } = setUp([json({ things: [], pagination: { count: 0 } })]);
  expect(await client.getList("/bill/120", page)).toEqual({
    items: [],
    count: 0,
  });
});

test("getList throws when the first page has no count", async () => {
  const next = "https://api.congress.gov/v3/bill/119?offset=250";
  const { client } = setUp([
    json({ things: ["a"], pagination: { next } }),
    json({ things: ["b"], pagination: { count: 2 } }),
  ]);
  const error = await errorFrom(client.getList("/bill/119", page));
  expect(error).toMatchObject({
    name: "CongressApiError",
    status: 200,
    isTransient: false,
  });
  expect(error.message).toContain("/bill/119");
});

test("every request counts, and none is sent once the budget is spent", async () => {
  const { client, requests } = setUp(
    [
      json({
        things: ["a"],
        pagination: { next: "https://api.congress.gov/v3/bill?offset=250" },
      }),
      new Response("", { status: 500 }),
    ],
    2,
  );
  expect(client.remaining).toBe(2);
  // The second page fails, and still counts.
  expect((await errorFrom(client.getAll("/bill", page))).status).toBe(500);
  expect(client.remaining).toBe(0);
  await expect(client.get("/bill", anything)).rejects.toThrow(
    RequestBudgetExhausted,
  );
  expect(requests).toHaveLength(2);
  expect(client.remaining).toBe(0);
});

test("a rejected key is reported by status and path, without the key", async () => {
  const { client } = setUp([new Response("{}", { status: 403 })]);
  const error = await errorFrom(client.get("/member/H001082", anything));
  expect(error.name).toBe("CongressApiError");
  expect(error.message).toContain("403");
  expect(error.message).toContain("/member/H001082");
  expect(error.message).not.toContain(apiKey);
});

test.each([
  ["a 429", 429, fixture("error.429.over-rate-limit.json"), true],
  ["a 500", 500, "", true],
  ["a 503", 503, "", true],
  ["a 400", 400, fixture("error.400.from-date-time-milliseconds.json"), false],
  ["a 403", 403, "", false],
  ["a 404", 404, "", false],
])(
  "%s has its status, and isTransient is right",
  async (_name, status, body, isTransient) => {
    const { client } = setUp([new Response(body, { status })]);
    const error = await errorFrom(client.get("/bill", anything));
    expect(error).toMatchObject({
      name: "CongressApiError",
      status,
      isTransient,
    });
  },
);

test.each([
  ["a timeout", new DOMException("timed out", "TimeoutError")],
  ["a network error", new TypeError("fetch failed")],
])("%s is transient and has no status", async (_name, cause) => {
  const { client } = setUp([cause]);
  const error = await errorFrom(client.get("/bill/119", anything));
  expect(error).toMatchObject({
    name: "CongressApiError",
    status: null,
    isTransient: true,
    cause,
  });
  expect(error.message).toContain("/bill/119");
});

test("a connection lost while the body arrives is transient", async () => {
  const cause = new TypeError("terminated");
  const body = new ReadableStream({
    start: (controller) => controller.error(cause),
  });
  const { client } = setUp([new Response(body)]);
  expect(await errorFrom(client.get("/bill", anything))).toMatchObject({
    name: "CongressApiError",
    status: 200,
    isTransient: true,
    cause,
  });
});

test("a 403 whose body never arrives is still not transient", async () => {
  const body = new ReadableStream({
    start: (controller) => controller.error(new TypeError("terminated")),
  });
  const { client } = setUp([new Response(body, { status: 403 })]);
  expect(await errorFrom(client.get("/bill", anything))).toMatchObject({
    name: "CongressApiError",
    status: 403,
    isTransient: false,
  });
});

test("a body that does not match the schema names the path and the field", async () => {
  const { client } = setUp([json({ things: [1], pagination: {} })]);
  const error = await errorFrom(client.get("/bill/119/hr/1", page));
  expect(error).toMatchObject({
    name: "CongressApiError",
    status: 200,
    isTransient: false,
  });
  expect(error.message).toContain("/bill/119/hr/1");
  expect(error.message).toContain("things.0");
});

test("a body that is not JSON is an error that names the path", async () => {
  const { client } = setUp([new Response("<html>")]);
  const error = await errorFrom(client.get("/bill/119", anything));
  expect(error).toMatchObject({ status: 200, isTransient: false });
  expect(error.message).toContain("/bill/119");
  // The parser's own error quotes the start of the body, so it is not kept.
  expect(error.cause).toBeUndefined();
});

test.each([
  "https://api.congress.example/v3/bill?offset=250",
  "http://api.congress.gov/v3/bill?offset=250",
  "/v3/bill?offset=250",
])("a next page at %s is refused", async (next) => {
  const { client, requests } = setUp([
    json({ things: ["a"], pagination: { next } }),
  ]);
  const error = await errorFrom(client.getAll("/bill", page));
  expect(error).toMatchObject({
    name: "CongressApiError",
    isTransient: false,
  });
  expect(error.message).toContain("/bill");
  expect(requests).toHaveLength(1);
});

test("a redirect is an error, so the key is not sent to another host", async () => {
  const { client, requests } = setUp([
    new Response(null, {
      status: 302,
      headers: { location: "https://elsewhere.example/" },
    }),
  ]);
  expect(await errorFrom(client.get("/bill", anything))).toMatchObject({
    status: 302,
    isTransient: false,
  });
  // Without this, the real fetch would follow the redirect itself.
  expect(requests[0]?.init?.redirect).toBe("manual");
});

test("an api_key parameter is refused before any request", async () => {
  const { client, requests } = setUp([]);
  await expect(
    client.get("/bill/119", anything, { api_key: "leak" }),
  ).rejects.toThrow(/api_key/);
  expect(requests).toHaveLength(0);
});

test.each([
  "/bill/119?fromDateTime=2026-12-30T18:00:00Z",
  "/bill/119#top",
  "/member/../../elsewhere",
  "member/H001082",
])(
  "a path that is not a plain path under the API root, %s, is refused before any request",
  async (path) => {
    const { client, requests } = setUp([]);
    await expect(client.get(path, anything)).rejects.toThrow(/params/);
    await expect(client.getAll(path, anything as never)).rejects.toThrow(
      /params/,
    );
    expect(requests).toHaveLength(0);
    expect(client.remaining).toBe(10);
  },
);

test("calls that overlap share the budget, and each counts its own requests", async () => {
  const next = "https://api.congress.gov/v3/things?offset=250";
  const { client, requests } = setUp(
    [
      json({ things: ["a"], pagination: { next } }),
      json({ bill: 1 }),
      json({ things: ["b"], pagination: {} }),
    ],
    3,
  );
  const counts = { list: 0, single: 0, late: 0 };
  const results = await Promise.allSettled([
    client.getAll("/things", page, {}, () => {
      counts.list += 1;
    }),
    client.get("/bill/119/hr/1", anything, {}, () => {
      counts.single += 1;
    }),
  ]);
  expect(results.map(({ status }) => status)).toEqual([
    "fulfilled",
    "fulfilled",
  ]);
  const late = client.get("/late", anything, {}, () => {
    counts.late += 1;
  });
  expect(await errorFrom(late)).toBeInstanceOf(RequestBudgetExhausted);
  expect(counts).toEqual({ list: 2, single: 1, late: 0 });
  expect(requests).toHaveLength(3);
});

test("requests started together never exceed the budget", async () => {
  const { client, requests } = setUp([json({}), json({})], 2);
  const results = await Promise.allSettled(
    ["/a", "/b", "/c", "/d"].map((path) => client.get(path, anything)),
  );
  expect(results.map(({ status }) => status)).toEqual([
    "fulfilled",
    "fulfilled",
    "rejected",
    "rejected",
  ]);
  expect(requests).toHaveLength(2);
  expect(client.remaining).toBe(0);
});
