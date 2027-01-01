import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  attributesOf,
  decodeText,
  elements,
  readableElements,
  textOf,
} from "./html";
import { readArguments, readOpinions } from "./pages";

test.each([
  // 128 to 159 are read as Windows-1252, as a browser does.
  ["Court&#146;s", "Court’s"],
  ["Court&#x92;s", "Court’s"],
  ["&#128; &#150; &#159;", "€ – Ÿ"],
  ["A &amp; B", "A & B"],
  ["A &amp B", "A & B"],
  ["1 &lt 2 &gt 0 &quot;a&quot", '1 < 2 > 0 "a"'],
  ["a&nbsp&nbsp;b", "a b"],
  ["&#167 1", "§ 1"],
  ["&#0000167;", "§"],
  ["&amp;lt;", "&lt;"],
  ["AT&T & R&D; &", null],
  ["AT&T & sons", "AT&T & sons"],
  // No name starts like this, and the other needs its semicolon, so both are text.
  ["&__proto__;", "&__proto__;"],
  ["a &mdash b", "a &mdash b"],
])("%s is read as %s", (text, decoded) => {
  expect(decodeText(text)).toBe(decoded);
});

test.each([
  "&constructor;",
  "&toString;",
  "&unknown;",
  "&#xD800;",
  "&#57343;",
  "&#0;",
  "&#7;",
  "&#129;",
  "&#xFFFF;",
  "&#x110000;",
  "&#99999999999999999999;",
  "a\0b",
  "a\uFFFDb",
])("a text with %j cannot be read", (text) => {
  expect(decodeText(text)).toBeNull();
});

test("in an attribute a name without a semicolon is text if more of a word follows", () => {
  expect(decodeText("?a=1&lt=2&ampb&amp", "attribute")).toBe("?a=1&lt=2&ampb&");
  expect(decodeText("a&ampb")).toBe("a&b");
});

test("the attributes of a tag are read, and what is no attribute is noticed", () => {
  const read = (tag: string) => {
    const { values, isWhole } = attributesOf(tag);
    return { values: Object.fromEntries(values), isWhole };
  };
  expect(read(`<a HREF = 'x.pdf' title="a > 'b'"\n target='_blank'/>`)).toEqual(
    {
      values: { href: "x.pdf", title: "a > 'b'", target: "_blank" },
      isWhole: true,
    },
  );
  expect(read(`<a title="the "stay" here" href='x'>`)).toEqual({
    values: { title: "the ", href: "x" },
    isWhole: false,
  });
  expect(read("<a name=b href='x'>")).toEqual({
    values: { href: "x" },
    isWhole: false,
  });
  expect(read("<a hidden>").isWhole).toBe(false);
  expect(read("<a>")).toEqual({ values: {}, isWhole: true });
});

test("elements are found whatever the case of their name, and one in another is refused", () => {
  expect(elements("<TD a='>'>1</td ><td>2</TD>", "td")).toEqual([
    { tag: "<TD a='>'>", inner: "1" },
    { tag: "<td>", inner: "2" },
  ]);
  expect(elements("<tr><th>1</th></tr>", "td")).toEqual([]);
  expect(readableElements("<td>1<td>2</td></td>", "td")).toBeNull();
  expect(readableElements("<td>1</td><td>2", "td")).toBeNull();
});

test("the text of a piece of HTML has no tags", () => {
  expect(textOf("<b title='>'>A</b><br />B &amp; 1 < 2")).toBe("A B & 1 < 2");
  expect(textOf('<b title="6" pipe">A</b>')).toBeNull();
});

const count = 80_000;
const page = readFileSync(
  new URL(
    "../../test/fixtures/supreme-court/opinions.2026.html",
    import.meta.url,
  ),
  "utf8",
);
const before = (html: string) => () =>
  readOpinions(html + page, 2026, "2026-12-31");
const inCell = (html: string) => () =>
  readOpinions(
    page.replace("FCC v. Brown", () => html),
    2026,
    "2026-12-31",
  );

// Only time shows the work inside a regular expression, which is a single call. It is the
// processor time of this process, so other programs do not count. Each takes milliseconds. Those
// whose work grew with the square of the length took from 3 to 24 seconds.
test.each<[string, () => unknown]>([
  ["<td ", () => readableElements("<td ".repeat(count), "td")],
  ["<td>", () => readableElements("<td>".repeat(count), "td")],
  ["<a", () => readableElements("<a ".repeat(count), "a")],
  ["<a as text", () => textOf("<a ".repeat(count))],
  ["<br", () => textOf("<br ".repeat(count))],
  ["spaces in a tag", () => attributesOf(`<a ${" ".repeat(count)}x>`)],
  ["names in a tag", () => attributesOf(`<a ${"x ".repeat(count)}>`)],
  ["&", () => decodeText("&a".repeat(count))],
  ["<title> in a page", before("<title>".repeat(count))],
  ["<script in a page", before("<script ".repeat(count))],
  ["<style> in a page", before("<style>".repeat(count))],
  ["<!-- in a page", before("<!--".repeat(count))],
  ["<td in a page", inCell("<td ".repeat(count))],
  ["<a in a page", inCell("<a ".repeat(count))],
  ["<a> in a page", inCell("</a>, <a>1".repeat(count))],
  [
    "<title> in a page that has no other",
    () => readArguments("<title>".repeat(count), 2026, "2026-12-31"),
  ],
])("%s, again and again, is read in one pass", (_, read) => {
  const start = process.cpuUsage();
  try {
    read();
  } catch {
    // Most of these are refused. Only the work counts here.
  }
  const { user, system } = process.cpuUsage(start);
  expect((user + system) / 1_000_000).toBeLessThan(1);
});
