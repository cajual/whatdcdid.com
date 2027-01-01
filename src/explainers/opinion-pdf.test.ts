import { expect, test } from "vitest";
import { countPages, fetchOpinionPdf, OpinionPdfError } from "./opinion-pdf";

const address =
  "https://www.supremecourt.gov/opinions/26pdf/25-459_new_o7jp.pdf";

async function get(answer: () => Response, from = address) {
  const events: unknown[] = [];
  const result = await fetchOpinionPdf(
    {
      fetch: async (input, init) => {
        events.push([String(input), init?.headers, init?.redirect]);
        return answer();
      },
      delay: async (ms) => {
        events.push(ms);
      },
    },
    from,
  ).catch((error: unknown) => error);
  return { result, events };
}

test("waits, then asks once under a name that says nothing about us", async () => {
  const { result, events } = await get(() => new Response("%PDF-1.6 x"));
  expect(String(result)).toBe("%PDF-1.6 x");
  expect(events).toEqual([
    1100,
    [address, { "User-Agent": "records-reader/1.0" }, "manual"],
  ]);
});

test.each([
  "http://www.supremecourt.gov/opinions/26pdf/a.pdf",
  "https://example.test/opinions/26pdf/a.pdf",
  "https://www.supremecourt.gov.example.test/opinions/a.pdf",
  "https://www.supremecourt.gov@example.test/opinions/a.pdf",
  "https://user:pass@www.supremecourt.gov/opinions/a.pdf",
  "https://www.supremecourt.gov:8443/opinions/a.pdf",
  "https://www.supremecourt.gov/opinions/../rss/a.pdf",
  "https://www.supremecourt.gov/opinions/26pdf/a.html",
  "file:///etc/passwd",
  "not an address",
])("sends nothing to %s", async (from) => {
  const { result, events } = await get(() => new Response("%PDF-"), from);
  expect(result).toBeInstanceOf(OpinionPdfError);
  expect(result).toMatchObject({ isTransient: false });
  expect(events).toEqual([]);
});

test("a redirect is a failure and is not followed", async () => {
  const { result, events } = await get(
    () =>
      new Response(null, {
        status: 302,
        headers: { location: "https://example.test/" },
      }),
  );
  expect(result).toMatchObject({ status: 302, isTransient: false });
  expect(events).toHaveLength(2);
});

test("tells a fault that can pass from one that stays", async () => {
  const failed = (status: number) =>
    get(() => new Response("", { status })).then(({ result }) => result);
  expect(await failed(503)).toMatchObject({ status: 503, isTransient: true });
  expect(await failed(404)).toMatchObject({ status: 404, isTransient: false });
  const { result } = await get(() => {
    throw new TypeError("network");
  });
  expect(result).toMatchObject({ status: null, isTransient: true });
});

test("a page in place of the PDF is a failure that does not quote it", async () => {
  const { result } = await get(() => new Response("<html>secret"));
  expect(result).toBeInstanceOf(OpinionPdfError);
  expect(String(result)).not.toContain("secret");
});

test("gives up on a file over 25 MB", async () => {
  const { result } = await get(
    () =>
      new Response(
        Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(25_000_000)]),
      ),
  );
  expect(result).toBeNull();
});

test("counts page objects and not the list of pages", () => {
  const pdf =
    "%PDF-1.6 <</Type/Pages/Count 2>> <</Type/Page>> <</Type /Page/X 1>>";
  expect(countPages(Buffer.from(pdf))).toBe(2);
});
