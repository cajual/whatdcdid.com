import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { docketUrl, isApplication, readDocket } from "./docket";

const recorded = (docket: string) =>
  readFileSync(
    new URL(
      `../../test/fixtures/supreme-court/docket.${docket}.html`,
      import.meta.url,
    ),
    "utf8",
  );
const page = recorded("25-459");
const read = (html: string) => readDocket(html, "25-459", "2026-12-09");

function change(html: string, from: string | RegExp, to: string): string {
  const changed = html.replace(from, () => to);
  expect(changed).not.toBe(html);
  return changed;
}

test.each([
  ["25-459", "25-459"],
  ["26A560", "26a560"],
  ["25-170, 25-171", "25-170"],
  ["24-38 and 24-43", "24-38"],
  ["141, Orig.", "22o141"],
])("the docket page of %s is that of %s", (printed, docket) => {
  expect(docketUrl(printed)).toBe(
    `https://www.supremecourt.gov/docket/docketfiles/html/public/${docket}.html`,
  );
});

test.each(["", "soon", "../25-459", "25-459-1", "No. 25-459", "141"])(
  "%j is no docket number",
  (printed) => {
    expect(docketUrl(printed)).toBeNull();
  },
);

test("an application is known by its number", () => {
  expect(["26A560", "25-459"].map(isApplication)).toEqual([true, false]);
});

test("the entry of the decision is read as printed, without the links after it", () => {
  expect(read(page)).toEqual({
    text: "Judgment REVERSED and case REMANDED. Gorsuch, J., delivered the opinion for a unanimous Court. Barrett, J., filed a concurring opinion.",
    filer: "petitioner",
  });
  const linked = change(
    page,
    /(?<=Barrett[\s\S]*<span class="documentlinks">)/,
    '<a href="a.pdf">Main Document</a>',
  );
  expect(read(linked)).toEqual(read(page));
});

test.each([
  [
    "25-1083",
    "2026-06-25",
    "Judgment REVERSED and case REMANDED. Alito, J., ann",
    "petitioner",
  ],
  [
    "24-109",
    "2026-04-29",
    "Judgment is AFFIRMED and case REMANDED. Alito, J., ",
    "appellant",
  ],
  [
    "26A560",
    "2026-11-09",
    "Application (26A560) for stay presented to Justice ",
    null,
  ],
])(
  "the entry with the opinion is told from the others of that day in %s",
  (docket, day, start, filer) => {
    const entry = readDocket(recorded(docket.toLowerCase()), docket, day);
    expect(entry?.text.slice(0, 51)).toBe(start);
    expect(entry?.filer).toBe(filer);
  },
);

test("references to characters are read", () => {
  const html = change(page, "unanimous Court", "Women&#39;s &amp; Court");
  expect(read(html)?.text).toContain("for a Women's & Court.");
});

test("a day without the opinion or a judgment has no entry", () => {
  expect(readDocket(page, "25-459", "2026-12-08")).toBeNull();
  expect(readDocket(page, "25-459", "2025-07-31")).toBeNull();
  const issued = page.replace(
    /<td>Judgment REVERSED[\s\S]*?<br \/>/,
    "<td>Judgment Issued. <br />",
  );
  expect(read(issued)).toBeNull();
});

test("a judgment without an opinion is an entry, and two of one day are none", () => {
  const plain = page.replace(
    /<td>Judgment REVERSED[\s\S]*?<br \/>/,
    "<td>Judgment REVERSED. <br />",
  );
  expect(read(plain)?.text).toBe("Judgment REVERSED.");
  const card =
    /<div class="card">\s*<table[^>]*>\s*<tr>\s*<td[^>]*>Dec 09[\s\S]*?<\/table>\s*<\/div>/;
  const twice = page.replace(card, (found) => found + found);
  expect(twice).not.toBe(page);
  expect(read(twice)).toBeNull();
});

test.each([
  ["another case", change(page, "Docket for 25-459", "Docket for 25-4590")],
  ["an error page", change(page, "Docket for 25-459", "Error")],
  ["a page that was cut off", page.slice(0, -20)],
  ["a page without entries", page.replaceAll("ProceedingItem", "Other")],
  ["a day in another form", change(page, "Jul 31 2025", "7/31/2025")],
  ["an unknown character", change(page, "unanimous", "&unknown;")],
  ["another part in the entry", change(page, "unanimous", "<span>a</span>")],
  ["text after the links", change(page, /(?<=Barrett[\s\S]*<\/span>)/, "More")],
  ["an entry that is too long", change(page, "unanimous", "a".repeat(10_000))],
])("%s cannot be read", (_, html) => {
  expect(() => read(html)).toThrow();
});

test("a side with a name that we do not know is left out", () => {
  const html = change(page, "Salazar, Petitioner", "Salazar, Plaintiff");
  expect(read(html)).toMatchObject({ filer: null });
});

test.each([
  "<table ",
  '<table class="ProceedingItem">',
  "<span ",
  '<span class="title">',
  "<td>",
  "<!--",
  "<title>",
  ", A",
  '"',
])("a page that repeats %j is read or refused in linear time", (piece) => {
  const hostile = piece.repeat(Math.floor(900_000 / piece.length));
  for (const html of [
    change(page, "unanimous", hostile),
    change(page, "<body>", hostile),
    change(page, "Salazar", hostile),
  ]) {
    const before = process.cpuUsage();
    try {
      read(html);
    } catch {
      // Refusing it is as good.
    }
    // Quadratic time would take minutes.
    const { user, system } = process.cpuUsage(before);
    expect((user + system) / 1_000_000).toBeLessThan(1);
  }
});
