import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

// A window can be 699.33 pixels wide, as at 150% zoom. Between `max-width: 699px` and
// `min-width: 700px` it has neither layout, so this looks for an upper limit that stops just short
// of a round number or of a lower limit in the same file. It reads only the text of the queries in
// src. It does not see a pair split over two files whose numbers look like any other, one made in a
// script, or one in em, and it cannot tell whether the layouts on the two sides are complete.

const src = fileURLToPath(new URL("..", import.meta.url));

const inPixels = (number: string, unit: string) =>
  Number(number) * (unit === "rem" ? 16 : 1);

const limits = (query: string, pattern: RegExp) =>
  [...query.matchAll(pattern)].map(([, number = "", unit = ""]) => ({
    text: `${number}${unit}`,
    pixels: inPixels(number, unit),
  }));

/** The upper limits in a file's queries that leave a gap below the next layout. */
function gapsIn(source: string): string[] {
  const queries = (source.match(/@(?:media|container)[^{]*/g) ?? []).join("\n");
  const upper = limits(
    queries,
    /(?:max-width:|width\s*<=)\s*([\d.]+)(px|rem)/g,
  );
  const lower = [
    ...limits(queries, /(?:min-width:|width\s*>=?)\s*([\d.]+)(px|rem)/g),
    ...limits(queries, /([\d.]+)(px|rem)\s*<=?\s*width/g),
  ];
  return upper
    .filter(
      ({ pixels }) =>
        !Number.isInteger(pixels) ||
        pixels % 10 === 9 ||
        lower.some((next) => next.pixels > pixels && next.pixels <= pixels + 1),
    )
    .map(({ text }) => text);
}

test("finds an upper limit just below the next layout, and no other", () => {
  expect(gapsIn("@media (max-width: 47.99rem) {}")).toEqual(["47.99rem"]);
  expect(gapsIn("@container (max-width: 699px) {}")).toEqual(["699px"]);
  expect(
    gapsIn("@media (max-width: 767px) {} @media (min-width: 48rem) {}"),
  ).toEqual(["767px"]);
  expect(
    gapsIn("@media (width <= 767px) {} @media (768px <= width) {}"),
  ).toEqual(["767px"]);
  expect(
    gapsIn(
      "@media (width < 48rem) {} @media (48rem <= width < 62rem) {} @media (width >= 62rem) {}",
    ),
  ).toEqual([]);
  expect(gapsIn("@media (max-width: 23rem) { p { max-width: 9px } }")).toEqual(
    [],
  );
});

test("no query leaves a gap between two layouts", () => {
  const files = globSync("**/*.{css,astro}", { cwd: src });
  expect(files.length).toBeGreaterThan(50);
  const gaps = files.flatMap((file) =>
    gapsIn(readFileSync(`${src}/${file}`, "utf8")).map(
      (limit) => `${file}: ${limit}`,
    ),
  );
  expect(gaps).toEqual([]);
});
