// Just enough to read the Court's tables, which is why the repository has no HTML parser. What
// does not have the expected form throws or is null, and is never guessed.

// An attribute's value can hold a ">", so a tag ends at the first one outside quotes.
const restOfTag = `(?:"[^"]*"|'[^']*'|[^'">])*>`;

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
  const found = [
    ...html.matchAll(
      new RegExp(
        `(<${name}\\b${restOfTag})((?:(?!<${name}\\b)[\\s\\S])*?)</${name}\\s*>`,
        "gi",
      ),
    ),
  ].map(([, tag = "", inner = ""]) => ({ tag, inner }));
  const opened = html.match(new RegExp(`<${name}\\b`, "gi"))?.length ?? 0;
  return found.length === opened ? found : null;
}

/** Every element of this name. Throws if one cannot be read. */
export function elements(html: string, name: string): Element[] {
  const found = readableElements(html, name);
  if (!found) throw new Error(`a <${name}> in it does not end`);
  return found;
}

/** The attributes of a tag, and whether nothing else is in it. */
export function attributesOf(tag: string): {
  values: Map<string, string>;
  isWhole: boolean;
} {
  const values = new Map<string, string>();
  const rest = tag
    .replace(/^<\w+|\/?>$/g, "")
    .replace(
      /\s+([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
      (_, name: string, double?: string, single?: string) => {
        values.set(name.toLowerCase(), double ?? single ?? "");
        return "";
      },
    );
  return { values, isWhole: rest.trim() === "" };
}

const characters: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  ndash: "–",
  mdash: "—",
  sect: "§",
};

/**
 * The text with its references to characters read, and each run of white space as one space.
 * Null if a reference is unknown or a character was lost on the way.
 */
export function decodeText(text: string): string | null {
  const decoded = text.replace(
    /&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]\w*));/gi,
    (_, decimal?: string, hex?: string, name?: string) => {
      if (name) return characters[name] ?? "\uFFFD";
      const code = decimal ? Number(decimal) : Number.parseInt(hex ?? "", 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : "\uFFFD";
    },
  );
  // Postgres text cannot hold a NUL.
  return /[\0\uFFFD]/.test(decoded)
    ? null
    : decoded.replace(/\s+/g, " ").trim();
}

/** The text of a piece of HTML, or null if a part of it cannot be read. */
export function textOf(html: string): string | null {
  const text = html
    .replace(/<br\b[^>]*>/gi, " ")
    .replace(new RegExp(`</?[a-z]${restOfTag}`, "gi"), "");
  // A part of a tag is left if its quotation marks are not in pairs.
  return /<\/?[a-z]|>/i.test(text) ? null : decodeText(text);
}
