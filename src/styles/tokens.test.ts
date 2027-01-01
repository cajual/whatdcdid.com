import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { sections } from "../lib/sections";

const css = readFileSync(
  new URL("./tokens.css", import.meta.url),
  "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");

const base = readFileSync(new URL("./base.css", import.meta.url), "utf8");

/** The declarations of the one rule with this selector. */
function declarations(selector: string): Map<string, string> {
  const [, body, ...others] = css.split(`${selector} {`);
  if (body === undefined || others.length > 0) {
    throw new Error(`Expected one rule for ${selector}`);
  }
  const rule = body.slice(0, body.indexOf("}"));
  return new Map(
    [...rule.matchAll(/([\w-]+):\s*([^;]+);/g)].map(
      ([, name = "", value = ""]) => [name, value],
    ),
  );
}

const root = declarations(":root");
const dark = declarations('[data-theme="dark"]');

test("the dark theme sets every colour the light theme sets, and nothing else", () => {
  const colors = [...root].filter(([, value]) => value.startsWith("#"));
  expect(colors.length).toBeGreaterThan(0);
  expect([...dark.keys()]).toEqual([
    "color-scheme",
    ...colors.map(([name]) => name),
  ]);
});

test("no style asks for the system's theme", () => {
  expect(css + base).not.toContain("prefers-color-scheme");
});

/** WCAG 2 contrast between two colours such as "#0f766e". */
function contrast(first: string, second: string): number {
  const luminance = (hex: string) => {
    const [red = 0, green = 0, blue = 0] = [1, 3, 5]
      .map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [dark = 0, light = 0] = [luminance(first), luminance(second)].sort(
    (a, b) => a - b,
  );
  return (light + 0.05) / (dark + 0.05);
}

test.each([
  ["light", root],
  ["dark", dark],
])("every section's colour can be read in the %s theme", (_, tokens) => {
  const of = (name: string) => {
    const value = tokens.get(name);
    if (!value) throw new Error(`No ${name}`);
    return value;
  };
  for (const section of [...Object.keys(sections), "brand", "line2"]) {
    for (const behind of ["--bg", "--surface"]) {
      expect(
        contrast(of(`--${section}`), of(behind)),
        `${section} on ${behind}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  }
  // The line on the result bar has an edge in the card's colour, which the accent is checked on
  // above, because the accent alone is too near the ink of the yes votes in the dark theme.
  expect(contrast(of("--surface"), of("--ink"))).toBeGreaterThanOrEqual(3);
  for (const text of ["--ink", "--muted"]) {
    expect(contrast(of(text), of("--highlight"))).toBeGreaterThanOrEqual(4.5);
  }
});

// A line's colour is a fill and never text, so what has to be read is the text on it, such as a
// page's title. Its edge in the ink sets the line itself off from the page.
test.each([
  ["light", root],
  ["dark", dark],
])("text on a fill can be read in the %s theme", (_, tokens) => {
  const of = (name: string) => tokens.get(name) ?? "";
  for (const [fill, text] of [
    ...[...Object.keys(sections), "plain"].map(
      (line) => [`--${line}-line`, `--${line}-on-line`] as const,
    ),
    ["--pink", "--on-pink"],
    ["--slab", "--on-slab"],
  ] as const) {
    expect(contrast(of(fill), of(text)), fill).toBeGreaterThanOrEqual(4.5);
  }
  for (const behind of ["--bg", "--surface"]) {
    expect(contrast(of("--ink"), of(behind))).toBeGreaterThanOrEqual(7);
  }
});

test("a section's line has the same colour in both themes", () => {
  for (const line of Object.keys(sections)) {
    expect(dark.get(`--${line}-line`)).toBe(root.get(`--${line}-line`));
  }
});

/** The CIE76 distance between two colours such as "#0f766e", in CIELAB under D65. */
function distance(first: string, second: string): number {
  const lab = (hex: string) => {
    const [r = 0, g = 0, b = 0] = [1, 3, 5]
      .map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    const [x = 0, y = 0, z = 0] = [
      (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047,
      0.2126729 * r + 0.7151522 * g + 0.072175 * b,
      (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883,
    ].map((t) =>
      t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116,
    );
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const other = lab(second);
  return Math.hypot(...lab(first).map((value, at) => value - (other[at] ?? 0)));
}

test.each([
  ["light", root],
  ["dark", dark],
])(
  "no section's colour, and no second colour of a chart, is near a party's in the %s theme",
  (_, tokens) => {
    const of = (name: string) => tokens.get(name) ?? "";
    // A page outside every section has the brand's colour as its accent.
    const accents = [...Object.keys(sections), "brand", "line2"];
    for (const accent of accents) {
      for (const party of ["--dem", "--rep"]) {
        expect(
          distance(of(`--${accent}`), of(party)),
          `${accent} and ${party}`,
        ).toBeGreaterThanOrEqual(40);
      }
    }
    // The line colours are the ones Ryan chose. Courts is 36 from the red of the Republicans, and
    // the president's 39 from the blue of the Democrats, so nothing nearer than that may be added.
    for (const line of [...Object.keys(sections), "plain"]) {
      for (const party of ["--dem", "--rep"]) {
        expect(
          distance(of(`--${line}-line`), of(party)),
          `the ${line} line and ${party}`,
        ).toBeGreaterThanOrEqual(35);
      }
    }
  },
);
