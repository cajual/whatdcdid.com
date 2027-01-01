import { afterEach, expect, test, vi } from "vitest";
import { createSupremeCourtClient, type SupremeCourtError } from "./client";

const address = "https://www.supremecourt.gov/opinions/slipopinion/26";

/** A client that gives `answer` to every request, and notes requests and waits in order. */
function setUp(answer: () => Response | Error) {
  const events: unknown[] = [];
  const inits: (RequestInit | undefined)[] = [];
  const client = createSupremeCourtClient({
    fetch: async (input, init) => {
      events.push(String(input));
      inits.push(init);
      const response = answer();
      if (response instanceof Error) throw response;
      return response;
    },
    delay: async (ms) => {
      events.push(ms);
    },
  });
  return { client, events, inits };
}

const errorFrom = (answer: () => Response | Error) =>
  setUp(answer)
    .client.get(address)
    .then(
      () => {
        throw new Error("expected a rejection");
      },
      (error: SupremeCourtError) => error,
    );

afterEach(() => vi.restoreAllMocks());

test("a request has a generic name, follows no redirect, and ends after 20 seconds", async () => {
  const timeout = vi.spyOn(AbortSignal, "timeout");
  const { client, inits } = setUp(() => new Response("a page"));
  expect(await client.get(address)).toBe("a page");
  expect(inits).toMatchObject([{ redirect: "manual" }]);
  expect([...new Headers(inits[0]?.headers)]).toEqual([
    ["user-agent", "records-reader/1.0"],
  ]);
  expect(timeout.mock.calls).toEqual([[20_000]]);
});

test("two requests are further apart than the second that robots.txt asks for", async () => {
  const { client, events } = setUp(() => new Response("a page"));
  await client.get(address);
  await client.get(address);
  await client.get(address);
  expect(events).toEqual([address, 1100, address, 1100, address]);
  expect(client.requests).toBe(3);
});

test("the docket page of a case is requested", async () => {
  const { client, events } = setUp(() => new Response("a page"));
  const docket =
    "https://www.supremecourt.gov/docket/docketfiles/html/public/25-459.html";
  await client.get(docket);
  expect(events).toEqual([docket]);
});

test.each([
  "http://www.supremecourt.gov/opinions/slipopinion/26",
  "https://www.supremecourt.gov.example/opinions/slipopinion/26",
  "https://www.supremecourt.gov/RSS/Cases/JSON/25-459.json",
  "https://www.supremecourt.gov/opinions/slipopinion/../../rss/",
  "https://www.supremecourt.gov/images/a.png",
  "https://www.supremecourt.gov/cdn/a.js",
  "https://www.supremecourt.gov/docket/docketfiles/html/public/",
  "https://www.supremecourt.gov/docket/docketfiles/html/public/25-459.html?a=b",
  "https://www.supremecourt.gov/docket/docketfiles/html/public/../../25-459.html",
  "https://www.supremecourt.gov/DocketPDF/25/25-459/1/a.pdf",
  "nonsense",
])("%s is not requested", async (other) => {
  const { client, events } = setUp(() => new Response("a page"));
  await expect(client.get(other)).rejects.toThrow("is not one of the pages");
  expect(events).toEqual([]);
});

test.each([
  ["a redirect", 302, false],
  ["a missing page", 404, false],
  ["too many requests", 429, true],
  ["a server error", 503, true],
])("%s is an error", async (_, status, isTransient) => {
  expect(await errorFrom(() => new Response(null, { status }))).toMatchObject({
    message: `GET /opinions/slipopinion/26: ${status}`,
    status,
    isTransient,
  });
});

test("a redirect says where it leads, and another error does not", async () => {
  const redirect = (location: string) =>
    errorFrom(() => new Response(null, { status: 302, headers: { location } }));
  const list = "https://www.supremecourt.gov/opinions/USReports.aspx";
  expect((await redirect("/opinions/USReports.aspx")).redirectedTo).toBe(list);
  expect((await redirect(list)).redirectedTo).toBe(list);
  const plain = await errorFrom(() => new Response(null, { status: 302 }));
  expect(plain.redirectedTo).toBeNull();
});

test("no response, and a body that breaks off or is too large, are errors", async () => {
  expect(await errorFrom(() => new Error("reset"))).toMatchObject({
    message: "GET /opinions/slipopinion/26: no response",
    isTransient: true,
  });
  const broken = new ReadableStream({
    start: (controller) => controller.error(new Error("reset")),
  });
  expect(await errorFrom(() => new Response(broken))).toMatchObject({
    message: "GET /opinions/slipopinion/26: 200, but the body did not arrive",
    isTransient: true,
  });
  expect(
    await errorFrom(() => new Response("a".repeat(1_000_001))),
  ).toMatchObject({
    message:
      "GET /opinions/slipopinion/26: 200, but the body is larger than 1000000 bytes",
    isTransient: false,
  });
});
