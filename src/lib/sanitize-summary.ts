import sanitizeHtml from "sanitize-html";

// The reasons behind the allowlist are in docs/wiki/bill-page.md.

/**
 * A Congressional Research Service summary, safe to put in a page as HTML. It keeps the
 * tags listed here without their attributes, and the text of every other tag except
 * `script` and `style`.
 */
export function sanitizeSummary(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ["p", "ul", "ol", "li", "b", "strong", "i", "em", "br"],
    allowedAttributes: {},
    // The tags that lose their text too. The library's own list also has `textarea`,
    // `option`, and `xmp`.
    nonTextTags: ["script", "style"],
  });
}

const leadLength = 300;
const longLength = 1500;

/**
 * Splits a sanitized summary, so that a page can show the start of a long one and fold the
 * rest away. The start is the paragraphs up to the one that brings it to `leadLength`. A
 * short summary, or one that does not start with a paragraph, is all in `lead`.
 */
export function splitSummary(clean: string): { lead: string; rest: string } {
  if (clean.length <= longLength) return { lead: clean, rest: "" };
  // One paragraph with no other block inside it, so the cut is never inside a tag.
  const paragraph = /\s*<p>(?:(?!<\/?(?:p|ul|ol|li)>).)*<\/p>/sy;
  let end = 0;
  while (end < leadLength && paragraph.test(clean)) end = paragraph.lastIndex;
  return end === 0
    ? { lead: clean, rest: "" }
    : { lead: clean.slice(0, end), rest: clean.slice(end) };
}
