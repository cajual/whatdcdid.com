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

function entryIn(html: string) {
  const entry = read(html);
  if (typeof entry === "string") throw new Error(entry);
  return entry;
}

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
  // The first number decides, as it does for the address.
  expect(
    ["25A312 and 25A810", "25-100 and 25A200", "141, Orig."].map(isApplication),
  ).toEqual([true, false, false]);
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
    expect(entry).toMatchObject({
      text: expect.stringMatching(
        new RegExp(`^${start.replace(/[()]/g, "\\$&")}`),
      ),
      filer,
    });
  },
);

test("references to characters are read", () => {
  const html = change(page, "unanimous Court", "Women&#39;s &amp; Court");
  expect(entryIn(html).text).toContain("for a Women's & Court.");
});

test("a day without the opinion or a judgment has no entry", () => {
  expect(readDocket(page, "25-459", "2026-12-08")).toBe("no entry");
  expect(readDocket(page, "25-459", "2025-07-31")).toBe("no entry");
  const issued = page.replace(
    /<td>Judgment REVERSED[\s\S]*?<br \/>/,
    "<td>Judgment Issued. <br />",
  );
  expect(read(issued)).toBe("no entry");
});

test("a judgment without an opinion is an entry, and two of one day are none", () => {
  const plain = page.replace(
    /<td>Judgment REVERSED[\s\S]*?<br \/>/,
    "<td>Judgment REVERSED. <br />",
  );
  expect(entryIn(plain).text).toBe("Judgment REVERSED.");
  const card =
    /<div class="card">\s*<table[^>]*>\s*<tr>\s*<td[^>]*>Dec 09[\s\S]*?<\/table>\s*<\/div>/;
  const twice = page.replace(card, (found) => found + found);
  expect(twice).not.toBe(page);
  expect(read(twice)).toBe("several entries");
});

/** The page with another entry on the day of the decision. */
const withEntry = (text: string) =>
  change(
    page,
    /(?=<div class="card">\s*<table[^>]*>\s*<tr>\s*<td[^>]*>Dec 09)/,
    `<div class="card"><table class="ProceedingItem"><tr><td class="ProceedingDate">Dec 09 2026</td><td>${text}</td></tr></table></div>`,
  );

test.each([
  "Judgment REVERSED.",
  "The judgment in No. 25-460 is VACATED.",
  "No. 25-460, adjudged to be affirmed.",
  "Petition GRANTED. Judgment VACATED and case REMANDED.",
  "Writ of certiorari DISMISSED as improvidently granted.",
])("another entry of the day with a judgment, %j, leaves none", (text) => {
  expect(read(withEntry(text))).toBe("several entries");
});

test.each([
  "Motion to dismiss the writ of certiorari as improvidently granted DENIED.",
  "Application (25A1197) to issue the judgment forthwith, submitted to Justice Alito.",
  "Judgment Issued.",
])("another entry of the day without one, %j, changes nothing", (text) => {
  expect(read(withEntry(text))).toEqual(read(page));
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
])(
  "a page that repeats %j is read or refused in linear time",
  { timeout: 60_000 },
  (piece) => {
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
      // Each takes milliseconds. Quadratic time would take minutes, so a slow machine still passes.
      const { user, system } = process.cpuUsage(before);
      expect((user + system) / 1_000_000).toBeLessThan(10);
    }
  },
);
