// Just enough to read the Court's tables, which is why the repository has no HTML parser. What
// does not have the expected form throws or is null, and is never guessed.
//
// Each function goes through the text once and stops at the first tag that does not end. A
// regular expression that looks for the end of a tag would start again at every tag, and take
// minutes on a page that repeats one.

/** Where the tag that starts at `start` ends, or -1. A `>` in quotation marks does not end it. */
function endOfTag(html: string, start: number): number {
  for (let at = start; at < html.length; at += 1) {
    const character = html[at];
    if (character === ">") return at + 1;
    if (character === '"' || character === "'") {
      at = html.indexOf(character, at + 1);
      if (at === -1) return -1;
    }
  }
  return -1;
}

/** The first match of a global expression from `from` on. */
function find(pattern: RegExp, html: string, from: number) {
  pattern.lastIndex = from;
  return pattern.exec(html);
}

export interface Element {
  /** The opening tag. */
  tag: string;
  inner: string;
}

/**
 * Every element of this name, or null if one cannot be read, as when the quotation marks in its
 * tag are not in pairs. It must not contain another of the same name.
 */
export function readableElements(html: string, name: string): Element[] | null {
  const opening = new RegExp(`<${name}\\b`, "gi");
  const closing = new RegExp(`</${name}\\s*>`, "gi");
  const found: Element[] = [];
  let at = 0;
  while (true) {
    const open = find(opening, html, at);
    if (!open) return found;
    const start = endOfTag(html, open.index);
    const close = start === -1 ? null : find(closing, html, start);
    if (!close) return null;
    const inner = html.slice(start, close.index);
    if (find(opening, inner, 0)) return null;
    found.push({ tag: html.slice(open.index, start), inner });
    at = close.index + close[0].length;
  }
}

/** Every element of this name. Throws if one cannot be read. */
export function elements(html: string, name: string): Element[] {
  const found = readableElements(html, name);
  if (!found) throw new Error(`a <${name}> in it does not end`);
  return found;
}

/** The page without its comments, scripts, and styles. Throws if one does not end. */
export function withoutHidden(html: string): string {
  const opening = /<!--|<(script|style)\b/gi;
  const closing: Record<string, RegExp> = {
    script: /<\/script\s*>/gi,
    style: /<\/style\s*>/gi,
  };
  let kept = "";
  let at = 0;
  while (true) {
    const open = find(opening, html, at);
    if (!open) return kept + html.slice(at);
    const close = find(
      closing[open[1]?.toLowerCase() ?? ""] ?? /-->/g,
      html,
      open.index + open[0].length,
    );
    if (!close) throw new Error(`a ${open[0]} in it does not end`);
    kept += html.slice(at, open.index);
    at = close.index + close[0].length;
  }
}

/** The attributes of a tag, and whether nothing else is in it. */
export function attributesOf(tag: string): {
  values: Map<string, string>;
  isWhole: boolean;
} {
  const values = new Map<string, string>();
  let isWhole = true;
  // White space, and then an attribute up to its first quotation mark, or else one word.
  const next = /\s*(?:(?<=\s)([\w-]+)\s*=\s*(["'])|[^\s"']+|["'])/y;
  const text = tag.replace(/^<\w+/, "").replace(/\/?>$/, "").trimEnd();
  let at = 0;
  while (at < text.length) {
    next.lastIndex = at;
    const [found = "", name, mark] = next.exec(text) ?? [];
    at += found.length;
    if (!name || !mark) {
      isWhole = false;
      // Cannot happen, and would otherwise go on for ever.
      if (found === "") break;
      continue;
    }
    const end = text.indexOf(mark, at);
    if (end === -1) return { values, isWhole: false };
    values.set(name.toLowerCase(), text.slice(at, end));
    at = end + 1;
  }
  return { values, isWhole };
}

const characters = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
  ["nbsp", " "],
  ["lsquo", "‘"],
  ["rsquo", "’"],
  ["ldquo", "“"],
  ["rdquo", "”"],
  ["ndash", "–"],
  ["mdash", "—"],
  ["sect", "§"],
]);

const unreadable = "\uFFFD";
// A browser reads the numbers 128 to 159 as the characters of Windows-1252, which has no
// character for five of them.
const windows1252 = "€�‚ƒ„…†‡ˆ‰Š‹Œ�Ž��‘’“”•–—˜™š›œ�žŸ";

function characterOf(code: number): string {
  if (code >= 128 && code < 160) return windows1252[code - 128] ?? unreadable;
  // Not a code point, half of a pair, or one that stands for no character.
  if (!(code <= 0x10ffff)) return unreadable;
  const character = String.fromCodePoint(code);
  return /[\p{Surrogate}\p{Noncharacter_Code_Point}]|(?!\s)\p{Control}/u.test(
    character,
  )
    ? unreadable
    : character;
}

// HTML takes these names without a semicolon too. In an attribute they are text if more of a
// word follows, as in an address with "&lt=2".
const references = {
  text: /&(?:#(\d+);?|#[xX]([\da-fA-F]+);?|([a-zA-Z]\w*);|(amp|lt|gt|quot|nbsp|sect))/g,
  attribute:
    /&(?:#(\d+);?|#[xX]([\da-fA-F]+);?|([a-zA-Z]\w*);|(amp|lt|gt|quot|nbsp|sect)(?![=\w]))/g,
};

/**
 * The text with its references to characters read, and each run of white space as one space.
 * Null if a reference is unknown or a character was lost on the way.
 */
export function decodeText(
  text: string,
  place: keyof typeof references = "text",
): string | null {
  const decoded = text.replace(
    references[place],
    (_, decimal?: string, hex?: string, name?: string, open?: string) => {
      const known = name ?? open;
      if (known) return characters.get(known) ?? unreadable;
      return characterOf(
        decimal ? Number(decimal) : Number.parseInt(hex ?? "", 16),
      );
    },
  );
  // Postgres text cannot hold a NUL.
  return /[\0\uFFFD]/.test(decoded)
    ? null
    : decoded.replace(/\s+/g, " ").trim();
}

/** The text of a piece of HTML, or null if a part of it cannot be read. */
export function textOf(html: string): string | null {
  const tag = /<(\/?[a-z]\w*)/gi;
  let text = "";
  let at = 0;
  while (true) {
    const open = find(tag, html, at);
    const piece = html.slice(at, open?.index);
    // What is left of a tag whose quotation marks are not in pairs.
    if (piece.includes(">")) return null;
    text += piece;
    if (!open) return decodeText(text);
    at = endOfTag(html, open.index);
    if (at === -1) return null;
    if (open[1]?.toLowerCase() === "br") text += " ";
  }
}
