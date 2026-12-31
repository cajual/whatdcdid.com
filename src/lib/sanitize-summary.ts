import sanitizeHtml, { type IOptions } from "sanitize-html";

// The reasons behind the allowlist are in docs/wiki/bill-page.md.

// Every tag is one of three kinds. The page shows the first as they are.
const shownTags = ["p", "ul", "ol", "li", "b", "strong", "i", "em", "br"];

// Removing one of these leaves the words around it unchanged. `script` and `style` go
// with their contents, which a reader never sees.
const unwrappedTags = ["a", "span", "font", "u"];
const removedTags = ["script", "style"];

// Removing any other tag can change what the text says: the cells of a table run together,
// and 10 with a superscript 6 becomes 106.
const faithfulTags = new Set([...shownTags, ...unwrappedTags]);

// Every attribute is dropped. Without one of these a reader sees the same, but without
// another, such as `start` on a list or `hidden`, they may not.
const harmlessAttributes = new Set(["class", "id", "lang", "title"]);
const harmlessLinkAttributes = new Set(["href", "target", "rel", "name"]);

/** Whether the words read the same once the page has dropped what it does not keep. */
function isFaithful(tag: string, attributes: string[]): boolean {
  if (removedTags.includes(tag)) return true;
  return (
    faithfulTags.has(tag) &&
    attributes.every(
      (name) =>
        harmlessAttributes.has(name) ||
        (tag === "a" && harmlessLinkAttributes.has(name)),
    )
  );
}

/**
 * A Congressional Research Service summary, safe to put in a page as HTML. It keeps
 * `shownTags` without their attributes, and the text of every other tag except
 * `removedTags`. A summary without any text comes out as an empty string. It does not say
 * whether the text still reads as it did, so a page calls `readSummary`.
 */
export function sanitizeSummary(
  html: string,
  events: Pick<IOptions, "onOpenTag" | "onCloseTag"> = {},
): string {
  const clean = sanitizeHtml(html, {
    allowedTags: shownTags,
    allowedAttributes: {},
    // The tags that lose their text too. The library's own list also has `textarea`,
    // `option`, and `xmp`.
    nonTextTags: removedTags,
    ...events,
  });
  const text = clean.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ");
  return text.trim() === "" ? "" : clean;
}

/**
 * How many elements can be open at once. Real summaries nest two or three deep. With more
 * than 1,000 open, sanitize-html drops the rest of the text without saying so.
 */
const maxDepth = 32;

export type Summary =
  /** `lead` and `rest` are safe HTML, from `splitSummary`. */
  | { kind: "shown"; lead: string; rest: string }
  /**
   * It has a tag or an attribute whose removal could change what it says, or is nested too
   * deeply to be read in full.
   */
  | { kind: "unshowable" }
  | { kind: "empty" };

/** What a page can show of a summary as received. */
export function readSummary(html: string): Summary {
  let faithful = true;
  let depth = 0;
  const clean = sanitizeSummary(html, {
    onOpenTag(name, attributes) {
      depth += 1;
      if (depth > maxDepth || !isFaithful(name, Object.keys(attributes))) {
        faithful = false;
      }
    },
    // Also called for a tag without a closing tag, such as `br`, and for one left open.
    onCloseTag() {
      depth -= 1;
    },
  });
  if (!faithful) return { kind: "unshowable" };
  return clean === ""
    ? { kind: "empty" }
    : { kind: "shown", ...splitSummary(clean) };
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
