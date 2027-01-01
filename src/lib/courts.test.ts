import { describe, expect, test } from "vitest";
import { justices } from "../supreme-court/justices";
import {
  argumentGapSentences,
  authorLine,
  benchDescription,
  benches,
  benchOf,
  courtsPath,
  hasDrawing,
  isOnApplication,
  notLoadedSentence,
  opinionGapSentences,
  parseTerm,
  revisedLine,
  signedByJustice,
  termMonths,
  termSentence,
  unheldSentence,
} from "./courts";

const now = new Date("2026-12-15T12:00:00Z");

test.each([
  [null, 2026],
  ["2026", 2026],
  ["2025", 2025],
  // Neither loaded nor linked to.
  ["2024", 2026],
  ["2027", 2026],
  ["", 2026],
  ["25", 2026],
  ["2025x", 2026],
])("the term in the address %j shows %i", (value, term) => {
  expect(parseTerm(value, now)).toBe(term);
});

test("the current term has the address without a term", () => {
  expect(courtsPath(2026, 2026)).toBe("/courts");
  expect(courtsPath(2025, 2026)).toBe("/courts?term=2025");
});

test("a term is explained once, with its days", () => {
  expect(termSentence(2026, 2026)).toBe(
    "October Term 2026 is the Court's year that began on October 5, 2026.",
  );
  expect(termSentence(2025, 2026)).toBe(
    "October Term 2025 is the Court's year from October 6, 2025 to October 4, 2026.",
  );
});

test("the author is named with their title, and an unsigned opinion is called that", () => {
  expect(authorLine("NG")).toBe("Opinion by Justice Gorsuch");
  expect(authorLine("R")).toBe("Opinion by Chief Justice Roberts");
  expect(authorLine("PC")).toBe("Unsigned opinion (per curiam)");
});

test("an A in a docket number marks a ruling on an application", () => {
  expect(isOnApplication("26A560")).toBe(true);
  expect(isOnApplication("25A1314")).toBe(true);
  expect(isOnApplication("25A312 and 25A810")).toBe(true);
  expect(isOnApplication("25A312, 25A810")).toBe(true);
  expect(isOnApplication("25-459")).toBe(false);
  expect(isOnApplication("24-38 and 24-43")).toBe(false);
  expect(isOnApplication("141, Orig.")).toBe(false);
});

test("an address with a term the site does not hold is told so", () => {
  expect(unheldSentence("2024", now)).toBe(
    "This site does not hold October Term 2024. Showing October Term 2026.",
  );
  for (const value of ["2026", "2025", null, "", "abc"]) {
    expect(unheldSentence(value, now), String(value)).toBeNull();
  }
});

test("the days of revisions are listed", () => {
  expect(revisedLine([])).toBeNull();
  expect(revisedLine(["2026-12-10"])).toBe("Revised December 10, 2026");
  expect(revisedLine(["2026-12-10", "2027-01-05"])).toBe(
    "Revised December 10, 2026; January 5, 2027",
  );
});

describe("what the last run left out", () => {
  const none = {
    opinionsListed: 3,
    opinionsRejected: 0,
    decrees: 0,
    summariesMalformed: 0,
    citationsMalformed: 0,
    revisionsMalformed: 0,
    argumentsListed: 21,
    argumentsRejected: 0,
  };

  test("nothing is said without a reason", () => {
    expect(opinionGapSentences(none)).toEqual([]);
    expect(opinionGapSentences(null)).toEqual([]);
    expect(argumentGapSentences(none, 0)).toEqual([]);
    expect(argumentGapSentences(null, 0)).toEqual([]);
    // It is not on the page.
    expect(opinionGapSentences({ ...none, citationsMalformed: 1 })).toEqual([]);
  });

  test("one of each", () => {
    expect(
      opinionGapSentences({
        ...none,
        decrees: 1,
        opinionsRejected: 1,
        summariesMalformed: 1,
        revisionsMalformed: 1,
      }),
    ).toEqual([
      "The Court's list also has 1 decree, which is not counted here.",
      "1 opinion in the Court's list could not be read, so the number of opinions may be up to 1 too low.",
      "The Court's summary of 1 opinion could not be read, so it may be missing or out of date.",
      "1 revision of an opinion could not be read, so a date may be missing.",
    ]);
    expect(argumentGapSentences({ ...none, argumentsRejected: 1 }, 1)).toEqual([
      "1 argument in the Court's list could not be read, so the number of arguments may be up to 1 too low.",
      "1 opinion could not be read, so an argument may be shown without an opinion that the Court does list.",
    ]);
  });

  test("several of each", () => {
    expect(
      opinionGapSentences({
        ...none,
        decrees: 2,
        opinionsRejected: 2,
        summariesMalformed: 2,
        revisionsMalformed: 2,
      }),
    ).toEqual([
      "The Court's list also has 2 decrees, which are not counted here.",
      "2 opinions in the Court's list could not be read, so the number of opinions may be up to 2 too low.",
      "The Court's summaries of 2 opinions could not be read, so they may be missing or out of date.",
      "2 revisions of opinions could not be read, so dates may be missing.",
    ]);
    expect(argumentGapSentences({ ...none, argumentsRejected: 2 }, 2)).toEqual([
      "2 arguments in the Court's list could not be read, so the number of arguments may be up to 2 too low.",
      "2 opinions could not be read, so an argument may be shown without an opinion that the Court does list.",
    ]);
  });
});

describe("the bench", () => {
  test("each term's bench has nine justices the site knows", () => {
    for (const { seats } of benches) {
      expect(seats).toHaveLength(9);
      expect(new Set(seats).size).toBe(9);
      for (const code of seats) expect(justices.has(code), code).toBe(true);
      expect(justices.get(seats[4] ?? "")?.title).toBe("Chief Justice");
    }
  });

  test("both terms the site loads have a bench, and so has a later one", () => {
    const terms = benches.map(({ from }) => from);
    expect(terms).toEqual(terms.toSorted((a, b) => a - b));
    for (const term of [2025, 2026, 2030]) {
      expect(benchOf(term)).toHaveLength(9);
    }
    expect(() => benchOf(2024)).toThrow("no bench for October Term 2024");
  });

  test("its description names the author, and each position only if it is known", () => {
    const term = 2026;
    expect(benchDescription({ term, authorCode: "NG" })).toBe(
      "The nine seats of the Court. Justice Gorsuch wrote the opinion. The drawing does not show how the justices voted.",
    );
    expect(
      benchDescription({
        term,
        authorCode: "R",
        sides: {
          R: "majority",
          T: "majority",
          KJ: "dissented",
          A: "did-not-take-part",
          EK: "concurred-in-judgment",
          SS: "in-part",
          AB: "majority",
          NG: "majority",
        },
      }),
    ).toBe(
      "The nine seats of the Court. Chief Justice Roberts wrote the opinion. In the majority: Justice Barrett, Justice Gorsuch, Justice Thomas, Chief Justice Roberts. Concurred in the judgment: Justice Kagan. Agreed in part: Justice Sotomayor. Dissented: Justice Jackson. Did not take part: Justice Alito. Position not shown: Justice Kavanaugh.",
    );
  });

  test("it is drawn if the author has a seat or a position is known", () => {
    const term = 2026;
    expect(hasDrawing({ term, authorCode: "NG" })).toBe(true);
    expect(hasDrawing({ term, authorCode: "PC" })).toBe(false);
    expect(hasDrawing({ term, authorCode: "X" })).toBe(false);
    expect(
      hasDrawing({ term, authorCode: "PC", sides: { T: "dissented" } }),
    ).toBe(true);
  });

  test("the opinions each justice signed add up, and one who has left is added", () => {
    const counts = signedByJustice(
      ["NG", "NG", "PC", "R", "X"].map((authorCode) => ({ authorCode })),
      2026,
    );
    expect(counts).toHaveLength(10);
    expect(counts.filter(({ count }) => count > 0)).toEqual([
      { code: "NG", name: "Gorsuch", count: 2 },
      { code: "R", name: "Roberts", count: 1 },
      { code: "X", name: "X", count: 1 },
    ]);
  });
});

test("the months of a term run from October, and those ahead are marked", () => {
  const months = termMonths(
    [
      { decidedOn: "2026-10-14", authorCode: "NG" },
      { decidedOn: "2026-12-09", authorCode: "PC" },
      { decidedOn: "2026-12-10", authorCode: "R" },
    ],
    2026,
    // Still December in Washington.
    new Date("2027-01-01T03:00:00Z"),
    new Date("2027-01-01T02:00:00Z"),
  );
  expect(months).toHaveLength(12);
  expect(months.slice(0, 4)).toEqual([
    { month: "2026-10", signed: 1, unsigned: 0, state: "read" },
    { month: "2026-11", signed: 0, unsigned: 0, state: "read" },
    { month: "2026-12", signed: 1, unsigned: 1, state: "read" },
    { month: "2027-01", signed: 0, unsigned: 0, state: "ahead" },
  ]);
  expect(months.at(-1)?.month).toBe("2027-09");
  // A term can end a few days into the next October.
  expect(
    termMonths(
      [{ decidedOn: "2026-10-02", authorCode: "PC" }],
      2025,
      now,
      now,
    ).at(-1),
  ).toEqual({ month: "2026-10", signed: 0, unsigned: 1, state: "read" });
});

test("a month says the day its number goes up to only while the term can still get an opinion", () => {
  const lastMonth = (readAt: string) =>
    termMonths(
      [{ decidedOn: "2027-10-01", authorCode: "PC" }],
      2026,
      new Date("2027-10-22T12:00:00Z"),
      new Date(readAt),
    ).at(-1);
  // The term ended on October 3, so a read on October 20 has all of it.
  expect(lastMonth("2027-10-20T12:00:00Z")?.readTo).toBeUndefined();
  expect(lastMonth("2027-10-02T12:00:00Z")?.readTo).toBe("2027-10-02");
});

test("a term that is not loaded says whether the Court had its lists", () => {
  expect(notLoadedSentence(2027, [])).toBe(
    "This site has not loaded the Court's lists for October Term 2027 yet.",
  );
  expect(notLoadedSentence(2027, ["opinions"])).toBe(
    "The Court had not posted its list of opinions for October Term 2027 when this site last looked. The term appears here once both of its lists are posted.",
  );
  expect(notLoadedSentence(2027, ["opinions", "arguments"])).toContain(
    "its lists of opinions and arguments for",
  );
});

test("a month that began after the last read is not read yet, unless it has an opinion", () => {
  const statesAt = (readAt: Date | null) =>
    termMonths(
      [{ decidedOn: "2026-10-14", authorCode: "NG" }],
      2026,
      new Date("2026-12-15T12:00:00Z"),
      readAt,
    )
      .slice(0, 4)
      .map(({ state }) => state);
  // Still October in Washington.
  expect(statesAt(new Date("2026-11-01T02:00:00Z"))).toEqual([
    "read",
    "unread",
    "unread",
    "ahead",
  ]);
  expect(statesAt(null)).toEqual(["read", "unread", "unread", "ahead"]);
});
