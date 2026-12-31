import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { sanitizeSummary, splitSummary } from "./sanitize-summary";

/** The HTML of each summary in a recorded response. */
function recordedSummaries(name: string): string[] {
  const file = new URL(`../../test/fixtures/congress/${name}`, import.meta.url);
  const { summaries } = JSON.parse(readFileSync(file, "utf8")) as {
    summaries: { text: string }[];
  };
  return summaries.map(({ text }) => text);
}

/** Every tag that sanitizeSummary may write. None has an attribute. */
const allowedTag = /^<(\/?(p|ul|ol|li|b|strong|i|em)|br \/)>$/;

function expectInert(html: string) {
  for (const [tag] of html.matchAll(/<[^>]*>?/g)) {
    expect(tag).toMatch(allowedTag);
  }
}

describe("sanitizeSummary", () => {
  test("a recorded summary keeps its paragraphs", () => {
    const [summary = ""] = recordedSummaries("bill.119.hr.139.summaries.json");
    expect(sanitizeSummary(summary)).toBe(summary);
  });

  test("a recorded summary with links keeps its lists and loses only the links", () => {
    const summary = recordedSummaries("bill.119.hr.1.summaries.json").find(
      (html) => html.includes("<a href="),
    );
    const clean = sanitizeSummary(summary ?? "");
    const count = (html: string, tag: string) => html.split(tag).length;
    for (const tag of ["<p>", "<ul>", "<li>", "<em>"]) {
      expect(count(clean, tag), tag).toBe(count(summary ?? "", tag));
    }
    expect(summary).toBeDefined();
    expectInert(clean);
  });

  test("every allowed tag is kept, without its attributes", () => {
    expect(
      sanitizeSummary(
        '<p class="x" style="color:red" onclick="alert(1)">a<br/><b id="b">b</b><strong>c</strong><i>d</i><em>e</em></p><ul data-x="1"><li value="2">f</li></ul><ol start="3"><li>g</li></ol>',
      ),
    ).toBe(
      "<p>a<br /><b>b</b><strong>c</strong><i>d</i><em>e</em></p><ul><li>f</li></ul><ol><li>g</li></ol>",
    );
  });

  test.each([
    [
      "a script and its text",
      "<p>a<script>alert(1)</script>b</p>",
      "<p>ab</p>",
    ],
    ["a style and its text", "<style>p{color:red}</style><p>a</p>", "<p>a</p>"],
    ["an upper-case script", "<SCRIPT>alert(1)</SCRIPT>a", "a"],
    ["a comment", "a<!-- <b>x</b> -->b", "ab"],
    ["an image", "a<img src=x onerror=alert(1)>b", "ab"],
    ["a frame", '<iframe src="https://example.test"></iframe>a', "a"],
    [
      "a drawing with a script",
      "<svg><script>alert(1)</script><p onload=x>a</p></svg>",
      "<p>a</p>",
    ],
    ["an https link", '<a href="https://www.congress.gov/">a</a>', "a"],
    ["a script link", '<a href="javascript:alert(1)">a</a>', "a"],
    ["a script link in mixed case", '<a href="JaVaScRiPt:alert(1)">a</a>', "a"],
    [
      "a script link with entities",
      '<a href="&#106;avascript&colon;alert(1)">a</a>',
      "a",
    ],
    [
      "a script link with white space",
      '<a href=" java\n\tscript:alert(1)">a</a>',
      "a",
    ],
    [
      "a data link",
      '<a href="DATA:text/html,<script>alert(1)</script>">a</a>',
      "a",
    ],
  ])("%s is removed", (_name, html, expected) => {
    expect(sanitizeSummary(html)).toBe(expected);
  });

  test("the text inside other tags is kept", () => {
    expect(
      sanitizeSummary(
        "<h1>a</h1><div>b <span>c</span></div><table><tr><td>d</td></tr></table><textarea>e</textarea><option>f</option>",
      ),
    ).toBe("ab cdef");
  });

  test.each(["xmp", "noscript", "noembed", "title", "plaintext"])(
    "markup inside %s comes out inert",
    (tag) => {
      expectInert(
        sanitizeSummary(`<${tag}><img src=x onerror=alert(1)></${tag}>`),
      );
    },
  );

  test("text that looks like markup stays text", () => {
    const html =
      "<p>&lt;script&gt;alert(1)&lt;/script&gt; 1 &lt; 2 &amp; 3</p>";
    expect(sanitizeSummary(html)).toBe(html);
    expectInert(
      sanitizeSummary("<textarea><img src=x onerror=alert(1)></textarea>"),
    );
  });

  test.each([
    "<p>a<b>b",
    "a</p></ul></b>",
    "<ul><li>a<li>b",
    "<b><i>a</b></i>",
    "<scr<script>ipt>alert(1)</scr</script>ipt>",
    '<p title="a>b</p>',
    "<p",
    "<",
    "<script>alert(1)",
    "",
  ])("malformed markup comes out inert: %s", (html) => {
    expectInert(sanitizeSummary(html));
  });

  test("tags left open are closed", () => {
    expect(sanitizeSummary("<p>a<b>b")).toBe("<p>a<b>b</b></p>");
  });

  test("a very long input is handled", () => {
    const paragraph = '<p onclick="x">a</p><script>alert(1)</script>';
    expect(sanitizeSummary(paragraph.repeat(20_000))).toBe(
      "<p>a</p>".repeat(20_000),
    );
    expectInert(sanitizeSummary("<b>".repeat(100_000)));
  });
});

describe("splitSummary", () => {
  test("a short summary is in one part", () => {
    const html = "<p>a</p><p>b</p>";
    expect(splitSummary(html)).toEqual({ lead: html, rest: "" });
  });

  test("a long one is cut after the paragraph that reaches 300 characters", () => {
    const [title, first, others] = [
      "<p><strong>Title</strong></p>",
      `<p>${"a".repeat(300)}</p>`,
      `<ul><li>${"b".repeat(2000)}</li></ul><p>c</p>`,
    ];
    expect(splitSummary(title + first + others)).toEqual({
      lead: title + first,
      rest: others,
    });
  });

  test("one that does not start with a paragraph is never cut inside a tag", () => {
    const html = `<ul><li><p>${"a".repeat(3000)}</p></li></ul>`;
    expect(splitSummary(html)).toEqual({ lead: html, rest: "" });
  });

  test("the longest recorded summary loses nothing", () => {
    const summary = recordedSummaries("bill.119.hr.1.summaries.json").at(-1);
    const clean = sanitizeSummary(summary ?? "");
    const { lead, rest } = splitSummary(clean);
    expect(lead + rest).toBe(clean);
    expect(lead).toMatch(/^<p>This act reduces taxes.*<\/p>$/s);
    expect(rest).toMatch(/^\s*<(p|ul)>/);
  });
});
