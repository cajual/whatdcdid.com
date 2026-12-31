import sanitizeHtml from "sanitize-html";

// The reasons behind the allowlist are in docs/wiki/bill-page.md.

/**
 * A Congressional Research Service summary, safe to put in a page as HTML. It keeps the
 * tags listed here without their attributes, and the text of every other tag except
 * `script` and `style`. A summary without any text comes out as an empty string.
 */
export function sanitizeSummary(html: string): string {
  const clean = sanitizeHtml(html, {
    allowedTags: ["p", "ul", "ol", "li", "b", "strong", "i", "em", "br"],
    allowedAttributes: {},
    // The tags that lose their text too. The library's own list also has `textarea`,
    // `option`, and `xmp`.
    nonTextTags: ["script", "style"],
  });
  const text = clean.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ");
  return text.trim() === "" ? "" : clean;
}

const leadLength = 600;
const longLength = 1500;

/** How many characters a reader sees. An entity such as `&amp;` is one. */
function textLength(html: string): number {
  return html.replace(/<[^>]*>/g, "").replace(/&#?\w+;/g, " ").length;
}

/**
 * Cuts sanitized HTML at each point where a paragraph or a list starts or ends with no
 * other tag open. The sanitizer closes every tag, so counting the open ones is enough.
 */
function topLevelParts(clean: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let depth = 0;
  const cutAt = (index: number) => {
    if (index > start) parts.push(clean.slice(start, index));
    start = index;
  };
  for (const tag of clean.matchAll(/<(\/?)(\w+)>/g)) {
    const [text, slash, name = ""] = tag;
    const isBlock = ["p", "ul", "ol", "li"].includes(name);
    if (slash) {
      depth -= 1;
      if (isBlock && depth === 0) cutAt(tag.index + text.length);
    } else {
      if (isBlock && depth === 0) cutAt(tag.index);
      depth += 1;
    }
  }
  cutAt(clean.length);
  return parts;
}

/**
 * Splits a sanitized summary, so that a page can show the start of a long one and fold the
 * rest away. The start is every block up to the one that brings its text to `leadLength`,
 * and no block is cut. A summary with at most `longLength` characters of text is all in
 * `lead`.
 */
export function splitSummary(clean: string): { lead: string; rest: string } {
  if (textLength(clean) <= longLength) return { lead: clean, rest: "" };
  let lead = "";
  let length = 0;
  for (const part of topLevelParts(clean)) {
    if (length >= leadLength) break;
    lead += part;
    length += textLength(part);
  }
  const rest = clean.slice(lead.length);
  return rest.trim() === "" ? { lead: clean, rest: "" } : { lead, rest };
}
