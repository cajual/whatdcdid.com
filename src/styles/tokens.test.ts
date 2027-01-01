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
  for (const section of [...Object.keys(sections), "line2"]) {
    for (const behind of ["--bg", "--surface"]) {
      expect(
        contrast(of(`--${section}`), of(behind)),
        `${section} on ${behind}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  }
  for (const text of ["--ink", "--muted"]) {
    expect(contrast(of(text), of("--highlight"))).toBeGreaterThanOrEqual(4.5);
  }
});
