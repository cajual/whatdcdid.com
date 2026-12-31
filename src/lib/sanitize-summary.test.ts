import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { readSummary, sanitizeSummary, splitSummary } from "./sanitize-summary";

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

  test.each([
    "",
    " \n",
    "<script>alert(1)</script>",
    "<style>p{color:red}</style> ",
    "<p> </p><p>&nbsp;<br/></p><ul><li></li></ul>",
  ])("a summary without text comes out empty: %j", (html) => {
    expect(sanitizeSummary(html)).toBe("");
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
  const paragraph = (length: number) => `<p>${"a".repeat(length)}</p>`;
  const list = `<ul>${"<li>one <b>item</b></li>".repeat(200)}</ul>`;

  test("a summary of up to 1,500 characters of text is not folded", () => {
    const html = `${paragraph(700)}<p><b>${"&amp;".repeat(700)}</b></p>${paragraph(100)}`;
    expect(splitSummary(html)).toEqual({ lead: html, rest: "" });
    expect(splitSummary(`${html}<p>a</p>`).rest).not.toBe("");
  });

  test("the lead ends with the block that brings its text to 600 characters", () => {
    const start = `<p><strong>Title</strong></p>${paragraph(300)}<ol><li>${"b".repeat(300)}</li></ol>`;
    const others = `${paragraph(1000)}${list}`;
    expect(splitSummary(start + others)).toEqual({ lead: start, rest: others });
  });

  test("a title and a long list stay together", () => {
    const start = `<p>Title</p>${list}`;
    expect(splitSummary(`${start}<p>c</p>`)).toEqual({
      lead: start,
      rest: "<p>c</p>",
    });
  });

  test("a summary that starts with a list is folded after it", () => {
    expect(splitSummary(list + paragraph(2000))).toEqual({
      lead: list,
      rest: paragraph(2000),
    });
  });

  test.each([
    ["paragraph", paragraph(5000)],
    ["list", `<ul><li><p>${"a".repeat(5000)}</p><ul><li>b</li></ul></li></ul>`],
    ["paragraph with white space after it", `${paragraph(5000)}\n`],
    ["run of text without a block", "a <b>b</b><br />".repeat(1000)],
  ])("one enormous %s is shown whole", (_name, html) => {
    expect(splitSummary(html)).toEqual({ lead: html, rest: "" });
  });

  test("text outside a block is a part of its own", () => {
    const loose = `${"a".repeat(700)}<br /><b>b</b>`;
    expect(splitSummary(loose + paragraph(1000))).toEqual({
      lead: loose,
      rest: paragraph(1000),
    });
  });

  /** Fails unless every tag is closed in the order it was opened. */
  function expectBalanced(html: string) {
    const open: string[] = [];
    for (const [, slash, name = ""] of html.matchAll(/<(\/?)(\w+)>/g)) {
      if (slash) expect(open.pop()).toBe(name);
      else open.push(name);
    }
    expect(open).toEqual([]);
  }

  test.each([
    "<b><p>TEXT</b></p><p>TEXT</p><i><ul><li>TEXT</i></ul><p>TEXT",
    "<ul><li>TEXT<li>TEXT</ul></ul></p><p>TEXT<ul><li>TEXT</p></li></ul>TEXT",
    "<li>TEXT<p><b>TEXT<p>TEXT</b>TEXT</li><ol>TEXT</p><p>TEXT",
  ])("misnested markup gives two balanced parts: %s", (html) => {
    const clean = sanitizeSummary(html.replaceAll("TEXT", "a".repeat(400)));
    const { lead, rest } = splitSummary(clean);
    expect(lead + rest).toBe(clean);
    expect(lead).not.toBe("");
    expectBalanced(lead);
    expectBalanced(rest);
  });

  test("the longest recorded summary loses nothing", () => {
    const summary = recordedSummaries("bill.119.hr.1.summaries.json").at(-1);
    const clean = sanitizeSummary(summary ?? "");
    const { lead, rest } = splitSummary(clean);
    expect(lead + rest).toBe(clean);
    expect(lead).toMatch(
      /^<p>This act reduces taxes.*in the Senate\.\)<\/p>$/s,
    );
    expectBalanced(lead);
    expectBalanced(rest);
  });
});

describe("readSummary", () => {
  test("a recorded summary is shown, in the two parts of splitSummary", () => {
    for (const name of [
      "bill.119.hr.1.summaries.json",
      "bill.119.hr.139.summaries.json",
    ]) {
      for (const summary of recordedSummaries(name)) {
        expect(readSummary(summary)).toEqual({
          kind: "shown",
          ...splitSummary(sanitizeSummary(summary)),
        });
      }
    }
  });

  test.each([
    [
      "a table",
      "<table><tr><th>Fiscal year</th><th>Amount</th></tr><tr><td>2026</td><td>$5</td></tr></table>",
    ],
    ["a heading", "<h2>Title I</h2><p>a</p>"],
    ["blocks", "<div>a</div><div>b</div>"],
    ["a superscript", "<p>10<sup>6</sup></p>"],
    ["a subscript", "<p>CO<sub>2</sub></p>"],
    ["struck text", "<p>The limit is <s>5</s> 6.</p>"],
    ["an image alone", '<img src="chart.png">'],
    ["a tag in upper case", "<P>a</P><HR><P>b</P>"],
    ["an unknown tag", "<p>a<constructor>b</constructor></p>"],
    ["a drawing", "<p>a</p><svg><script>alert(1)</script></svg>"],
  ])("a summary with %s cannot be shown faithfully", (_name, html) => {
    expect(readSummary(html)).toEqual({ kind: "unshowable" });
  });

  // sanitize-html drops the rest of its input once 1,000 elements are open.
  test.each([
    [
      "closed again before more text and a table",
      `<p>before</p>${"<b>".repeat(2000)}deep${"</b>".repeat(2000)}<p>after text</p><table><tr><td>1</td></tr></table>`,
    ],
    ["never closed", `<p>before</p>${"<b>".repeat(2000)}deep`],
    ["33 deep", `${"<b>".repeat(33)}deep${"</b>".repeat(33)}`],
  ])("elements nested too deeply, %s, hide the summary", (_name, html) => {
    expect(readSummary(html)).toEqual({ kind: "unshowable" });
  });

  test("ordinary nesting and any number of elements in a row are shown", () => {
    const nested = `${"<ul><li>a".repeat(5)}${"</li></ul>".repeat(5)}`;
    expect(readSummary(nested)).toEqual({
      kind: "shown",
      lead: nested,
      rest: "",
    });
    // A void tag, a tag that the next one closes, and a stray closing tag.
    const row = readSummary("<p>a<br><p>b</b></p></p>".repeat(100));
    expect(row.kind).toBe("shown");
  });

  test("links and spans are unwrapped with their words and spaces as they were", () => {
    expect(
      readSummary(
        '<p>See <a href="https://www.congress.gov/">the <span class="x">long</span> report</a>, page <span>4</span>5 .</p>',
      ),
    ).toEqual({
      kind: "shown",
      lead: "<p>See the long report, page 45 .</p>",
      rest: "",
    });
  });

  test.each([
    '<p>See (c).</p><ol type="a" start="3"><li>b</li></ol>',
    "<ol reversed><li>b</li></ol>",
    '<ol><li value="3">b</li></ol>',
    "<p hidden>b</p>",
    "<P HIDDEN>b</P>",
    '<p style="display:none">b</p>',
    '<p>a <span dir="rtl">b</span></p>',
    '<p>a <a href="https://www.congress.gov/" hidden>b</a></p>',
    '<p href="x">b</p>',
    '<p constructor="x">b</p>',
  ])(
    "an attribute that could change what a reader sees hides it: %s",
    (html) => {
      expect(readSummary(html)).toEqual({ kind: "unshowable" });
    },
  );

  test.each([
    ['<p class="x" lang="en" title="y">b</p>', "<p>b</p>"],
    ['<p><strong id="x">b</strong></p>', "<p><strong>b</strong></p>"],
    [
      '<p><a href="https://www.congress.gov/" target="_blank" rel="nofollow" name="x">b</a></p>',
      "<p>b</p>",
    ],
    ['<style media="print" hidden>p{}</style><p>b</p>', "<p>b</p>"],
    ['<script src="x" async></script><p>b</p>', "<p>b</p>"],
  ])(
    "an attribute that changes nothing a reader sees does not: %s",
    (html, lead) => {
      expect(readSummary(html)).toEqual({ kind: "shown", lead, rest: "" });
    },
  );

  test("a script, a style, or a comment does not hide the summary", () => {
    expect(
      readSummary(
        "<style>p{}</style><p>a</p><!-- <table> --><script>'<table>'</script>",
      ),
    ).toEqual({ kind: "shown", lead: "<p>a</p>", rest: "" });
  });

  test.each(["", "<p> </p>", "<script>alert(1)</script>"])(
    "a summary without text is empty: %j",
    (html) => {
      expect(readSummary(html)).toEqual({ kind: "empty" });
    },
  );
});
