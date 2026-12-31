import { afterEach, expect, test, vi } from "vitest";
import { z } from "zod";
import { createSenateClient, type SenateError } from "./client";

const address = "https://www.senate.gov/legislative/LIS/a.xml";
const notFoundPage =
  "https://www.senate.gov/pagelayout/general/one_item_and_teasers/file_not_found.htm";
const schema = z
  .object({ root: z.object({ text: z.string() }) })
  .transform(({ root }) => root.text);
const xml = (text: string) => new Response(`<root><text>${text}</text></root>`);

/** A client that gives `answer` to every request. No delay is waited for. */
function setUp(answer: () => Response | Error) {
  const requests: { url: string; init: RequestInit | undefined }[] = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    requests.push({ url: String(input), init });
    const response = answer();
    if (response instanceof Error) throw response;
    return response;
  };
  const client = createSenateClient({
    fetch: fakeFetch,
    delay: async () => {},
  });
  return { client, requests };
}

async function errorFrom(promise: Promise<unknown>): Promise<SenateError> {
  return promise.then(
    () => {
      throw new Error("expected a rejection");
    },
    (error) => error,
  );
}

/** Lets everything that is ready to run do so. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

afterEach(() => vi.restoreAllMocks());

test("a request names the site, follows no redirect, and ends after ten seconds", async () => {
  const timeout = vi.spyOn(AbortSignal, "timeout");
  const { client, requests } = setUp(() => xml("a"));
  expect(await client.get(address, schema)).toBe("a");
  expect(requests).toMatchObject([
    { url: address, init: { redirect: "manual" } },
  ]);
  expect([...new Headers(requests[0]?.init?.headers)]).toEqual([
    ["user-agent", "whatdcdid.com (+https://whatdcdid.com/methodology)"],
  ]);
  expect(requests[0]?.init?.signal).toBeInstanceOf(AbortSignal);
  expect(timeout.mock.calls).toEqual([[10_000]]);
});

test.each([
  "http://www.senate.gov/a.xml",
  "https://senate.gov/a.xml",
  "https://www.senate.gov.example/a.xml",
  "https://www.senate.gov@example.com/a.xml",
  "https://www.senate.gov:8443/a.xml",
  "/a.xml",
])("the address %s is refused before a request", async (other) => {
  const { client, requests } = setUp(() => xml("a"));
  await expect(client.get(other, schema)).rejects.toThrow(TypeError);
  expect(requests).toEqual([]);
});

test("the five entities of XML are decoded once", async () => {
  const { client } = setUp(() =>
    xml("&lt;b&gt; A &amp; B &quot;C&quot; &apos; &unknown; &amp;lt;"),
  );
  expect(await client.get(address, schema)).toBe(
    `<b> A & B "C" ' &unknown; &lt;`,
  );
});

test.each([
  ["Luj&#225;n", "Luj\u00e1n"],
  ["Luj&#xE1;n", "Luj\u00e1n"],
  ["&#x1F600;", "\u{1F600}"],
  // Decoded once: the result is not read again.
  ["&amp;#225;", "&#225;"],
  ["&#38;lt;", "&lt;"],
  // Not characters that XML allows. Postgres could not store the first.
  ["a&#0;b", "ab"],
  ["a&#xD800;b", "ab"],
  ["a&#x110000;b", "a&#x110000;b"],
  ["a&#99999999999999;b", "a&#99999999999999;b"],
])("the numeric reference in %s is read as %j", async (text, expected) => {
  const { client } = setUp(() => xml(text));
  expect(await client.get(address, schema)).toBe(expected);
});

test("a number stays the text it was, without the space around it", async () => {
  const { client } = setUp(() => xml(" 00340\n "));
  expect(await client.get(address, schema)).toBe("00340");
});

test("a document with a doctype is refused, so none of its entities is expanded", async () => {
  const { client } = setUp(
    () =>
      new Response(
        '<!DOCTYPE root [<!ENTITY e "expanded">]><root><text>&e;</text></root>',
      ),
  );
  const error = await errorFrom(client.get(address, schema));
  expect(error).toMatchObject({
    name: "SenateError",
    status: 200,
    isTransient: false,
    isMissing: false,
  });
  expect(error.message).not.toContain("expanded");
});

test.each([
  ["a 404", () => new Response("", { status: 404 }), true, false],
  [
    "a redirect",
    () => new Response("", { status: 302, headers: { location: address } }),
    false,
    false,
  ],
  [
    "a redirect to the page for files not found",
    () =>
      new Response("<html></html>", {
        status: 302,
        headers: { location: notFoundPage },
      }),
    true,
    false,
  ],
  [
    "a redirect to an address that only starts like that page's",
    () =>
      new Response("", {
        status: 302,
        headers: { location: `${notFoundPage}?a` },
      }),
    false,
    false,
  ],
  [
    "a 503 that names that page",
    () =>
      new Response("", { status: 503, headers: { location: notFoundPage } }),
    false,
    true,
  ],
  [
    "HTML",
    () => new Response(' <!DOCTYPE html PUBLIC "x">\n<html></html>'),
    true,
    false,
  ],
  ["HTML without a doctype", () => new Response("<html></html>"), true, false],
  ["a 403", () => new Response("", { status: 403 }), false, false],
  ["a 429", () => new Response("", { status: 429 }), false, true],
  ["a 503", () => new Response("", { status: 503 }), false, true],
  ["no answer", () => new Error("down"), false, true],
  ["an empty body", () => new Response(""), false, false],
  ["text", () => new Response("not XML"), false, false],
  ["XML cut short", () => new Response("<root><text>a</text>"), false, false],
  ["another root", () => new Response("<other/>"), false, false],
  [
    "XML that does not fit",
    () => new Response("<root><b/></root>"),
    false,
    false,
  ],
])("%s is an error", async (_name, answer, isMissing, isTransient) => {
  const { client, requests } = setUp(answer);
  expect(await errorFrom(client.get(address, schema))).toMatchObject({
    name: "SenateError",
    isMissing,
    isTransient,
  });
  expect(requests).toHaveLength(1);
});

test("a body that breaks off is a temporary failure", async () => {
  const { client } = setUp(
    () =>
      new Response(
        new ReadableStream({
          start: (controller) => controller.error(new Error("reset")),
        }),
      ),
  );
  expect(await errorFrom(client.get(address, schema))).toMatchObject({
    status: 200,
    isTransient: true,
  });
});

const limit = 5_000_000;
/** A document of exactly `size` bytes. */
const xmlOfSize = (size: number) =>
  `<root><text>${"a".repeat(size - "<root><text></text></root>".length)}</text></root>`;

test("a body of 5 MB is read, and one byte more is not", async () => {
  const fits = setUp(() => new Response(xmlOfSize(limit)));
  expect(await fits.client.get(address, schema)).toMatch(/^a+$/);
  const tooLarge = setUp(() => new Response(xmlOfSize(limit + 1)));
  expect(await errorFrom(tooLarge.client.get(address, schema))).toMatchObject({
    status: 200,
    isTransient: false,
    isMissing: false,
  });
});

test("reading stops at the limit", async () => {
  const chunk = new Uint8Array(1_000_000).fill(97);
  let sent = 0;
  let isCancelled = false;
  const { client } = setUp(
    () =>
      new Response(
        new ReadableStream({
          // Never ends on its own.
          pull(controller) {
            sent += 1;
            controller.enqueue(chunk);
          },
          cancel() {
            isCancelled = true;
          },
        }),
      ),
  );
  expect((await errorFrom(client.get(address, schema))).message).toContain(
    "larger than",
  );
  expect(isCancelled).toBe(true);
  expect(sent).toBeLessThan(10);
});

test("a body that says it is too large is not read", async () => {
  let isRead = false;
  const { client } = setUp(
    () =>
      new Response(
        new ReadableStream(
          {
            pull() {
              isRead = true;
            },
          },
          { highWaterMark: 0 },
        ),
        { headers: { "content-length": String(limit + 1) } },
      ),
  );
  expect((await errorFrom(client.get(address, schema))).message).toContain(
    "larger than",
  );
  expect(isRead).toBe(false);
});

test("a character split between two chunks is read whole", async () => {
  const bytes = new TextEncoder().encode("<root><text>\u00e1</text></root>");
  const { client } = setUp(
    () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(bytes.slice(0, 13));
            controller.enqueue(bytes.slice(13));
            controller.close();
          },
        }),
      ),
  );
  expect(await client.get(address, schema)).toBe("\u00e1");
});

test("requests start 250 ms apart", async () => {
  const waits: { ms: number; end: () => void }[] = [];
  let started = 0;
  const client = createSenateClient({
    fetch: async () => {
      started += 1;
      return xml("a");
    },
    delay: (ms) => new Promise((resolve) => waits.push({ ms, end: resolve })),
  });
  const all = Promise.all([1, 2, 3].map(() => client.get(address, schema)));
  await settle();
  expect(started).toBe(1);
  expect(waits.map(({ ms }) => ms)).toEqual([250]);
  waits[0]?.end();
  await settle();
  expect(started).toBe(2);
  expect(waits.map(({ ms }) => ms)).toEqual([250, 250]);
  waits[1]?.end();
  await all;
  expect(started).toBe(3);
});

test("at most four requests are open at once, and a failed one makes room too", async () => {
  const answers: ((response: Response) => void)[] = [];
  const client = createSenateClient({
    fetch: () => new Promise((resolve) => answers.push(resolve)),
    delay: async () => {},
  });
  const all = Promise.allSettled(
    [1, 2, 3, 4, 5, 6].map(() => client.get(address, schema)),
  );
  await settle();
  expect(answers).toHaveLength(4);
  answers[2]?.(new Response("", { status: 500 }));
  await settle();
  expect(answers).toHaveLength(5);
  answers[0]?.(xml("a"));
  await settle();
  expect(answers).toHaveLength(6);
  for (const answer of answers) answer(xml("a"));
  expect((await all).map(({ status }) => status)).toEqual([
    "fulfilled",
    "fulfilled",
    "rejected",
    "fulfilled",
    "fulfilled",
    "fulfilled",
  ]);
});
