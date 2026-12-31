import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const css = readFileSync(
  new URL("./tokens.css", import.meta.url),
  "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");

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

test("the dark theme is the same with and without scripts", () => {
  expect(declarations(":root:not([data-theme])")).toEqual(dark);
});
