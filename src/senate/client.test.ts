import { afterEach, expect, test, vi } from "vitest";
import { z } from "zod";
import { createSenateClient, type SenateError } from "./client";

const address = "https://www.senate.gov/legislative/LIS/a.xml";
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

test("the five entities of XML are decoded, and no other one is", async () => {
  const { client } = setUp(() =>
    xml("&lt;b&gt; A &amp; B &quot;C&quot; &apos; &eacute; &#233; &amp;lt;"),
  );
  expect(await client.get(address, schema)).toBe(
    `<b> A & B "C" ' &eacute; &#233; &lt;`,
  );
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
    true,
    false,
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
