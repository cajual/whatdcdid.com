import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { justices } from "./justices";
import {
  argumentsUrl,
  opinionsUrl,
  readArguments as readArgumentsBy,
  readOpinions as readOpinionsBy,
} from "./pages";

/** The parsers on the last day of the later term in the fixtures. */
const readOpinions = (html: string, term: number) =>
  readOpinionsBy(html, term, "2027-10-03");
const readArguments = (html: string, term: number) =>
  readArgumentsBy(html, term, "2027-10-03");

const recorded = (name: string) =>
  readFileSync(
    new URL(`../../test/fixtures/supreme-court/${name}.html`, import.meta.url),
    "utf8",
  );
const opinions2026 = recorded("opinions.2026");
const opinions2025 = recorded("opinions.2025");
const arguments2026 = recorded("arguments.2026");

/** Replaces the one place where `from` stands. */
function change(html: string, from: string, to: string): string {
  expect(html.split(from)).toHaveLength(2);
  return html.replace(from, () => to);
}

/** The row of the first opinion, of October 14. */
const firstRow =
  /<tr>\s*<td[^>]*>1<\/td>[\s\S]*?<\/tr>/.exec(opinions2026)?.[0] ?? "";

const opinionsOf = (html: string, term = 2026) =>
  readOpinions(html, term).items.flatMap(({ opinion }) => opinion ?? []);
const withFirstRow = (row: string) =>
  readOpinions(change(opinions2026, firstRow, row), 2026).items.find(
    ({ rNumber }) => rNumber === 1,
  )?.opinion;

test("the addresses are those of the Court's lists", () => {
  expect(opinionsUrl(2026)).toBe(
    "https://www.supremecourt.gov/opinions/slipopinion/26",
  );
  expect(argumentsUrl(2026)).toBe(
    "https://www.supremecourt.gov/oral_arguments/argument_transcript/2026",
  );
});

describe("the list of opinions", () => {
  test("an opinion has its fields as printed, and its revision", () => {
    const { items, decrees } = readOpinions(opinions2026, 2026);
    expect(decrees).toBe(0);
    expect(items.map(({ rNumber }) => rNumber)).toEqual([3, 2, 1]);
    expect(items[0]).toEqual({
      rNumber: 3,
      docketNumber: "25-459",
      opinion: {
        rNumber: 3,
        decidedOn: "2026-12-09",
        docketNumber: "25-459",
        caseName: "Salazar v. Paramount Global",
        authorCode: "NG",
        citation: "610/1",
        courtSummary:
          "An individual qualifies as a “consumer” under the Video Privacy Protection Act of 1988 if he rents, purchases, or subscribes to any good or service from a video tape service provider; the statute does not require that the good or service be a video good or service.",
        pdfUrl:
          "https://www.supremecourt.gov/opinions/26pdf/25-459_new_o7jp.pdf",
        malformedColumns: [],
        malformedRevisions: 0,
        revisions: [
          {
            diffUrl:
              "https://www.supremecourt.gov/opinions/26pdf/25-459diff_k5fm.pdf",
            revisedOn: "2026-12-10",
          },
        ],
      },
    });
  });

  test("both tables of a longer list are read, and the decree is counted and left out", () => {
    const { items, decrees } = readOpinions(opinions2025, 2025);
    expect(items).toHaveLength(73);
    expect(items.every(({ opinion }) => opinion)).toBe(true);
    expect(decrees).toBe(1);
    const opinions = opinionsOf(opinions2025, 2025);
    expect(opinions.map(({ caseName }) => caseName)).not.toContain(
      "Texas v. New Mexico",
    );
    expect(opinions.find(({ rNumber }) => rNumber === 43)).toMatchObject({
      caseName: "FCC v. AT&T",
      decidedOn: "2026-06-04",
    });
    // As printed, without the last point of "U.S.".
    expect(opinions.find(({ rNumber }) => rNumber === 35)?.citation).toBe(
      "608 U.S 278",
    );
  });

  test("every author code in the fixtures has a name, and every justice is in them", () => {
    const codes = new Set(
      [...opinionsOf(opinions2026), ...opinionsOf(opinions2025, 2025)].map(
        ({ authorCode }) => authorCode,
      ),
    );
    expect(codes.delete("PC")).toBe(true);
    expect([...codes].toSorted()).toEqual([...justices.keys()].toSorted());
  });

  test("before the first opinion the list has one empty row, and no opinion", () => {
    const html = recorded("opinions.2025.before-the-first");
    expect(readOpinions(html, 2025)).toEqual({ items: [], decrees: 0 });
  });

  test.each([
    ["is another term's", () => opinions2025, "its title is"],
    [
      "names another term over the list",
      () => change(opinions2026, "Term Year: 2026", "Term Year: 2025"),
      'it does not have "Term Year: 2026" once',
    ],
    ["was cut off", () => opinions2026.slice(0, -200), "it does not end"],
    [
      "has no table",
      () => opinions2026.replace(/<table[\s\S]*<\/table>/, ""),
      "it has no table",
    ],
    [
      "has a table that does not end",
      () => change(opinions2026, "</table>", ""),
      "a <table> in it does not end",
    ],
    [
      "has a row that does not end",
      () => change(opinions2026, firstRow, firstRow.replace("</tr>", "")),
      "a <tr> in it does not end",
    ],
    [
      "has a row after its table",
      () =>
        change(
          opinions2026,
          firstRow,
          `${firstRow}</table>${firstRow.replace(">1</td>", ">4</td>")}`,
        ),
      "it has 5 rows but 4 are in its tables",
    ],
    [
      "has another column",
      () => change(opinions2026, ">J.</th>", ">Author</th>"),
      "the columns of a table are",
    ],
    [
      "has a table without a row",
      () => opinions2026.replace(/<tr>\s*<td[\s\S]*<\/tr>/, ""),
      "a table in it has no rows",
    ],
    [
      "has a row with a cell less",
      () => opinions2026.replace(/<td[^>]*>NG<\/td>/, ""),
      "a row has 5 cells",
    ],
    [
      "has an opinion without a number",
      () => change(opinions2026, ">3</td>", "></td>"),
      'an entry has the number ""',
    ],
    [
      "has an empty row beside others",
      () =>
        change(
          opinions2026,
          firstRow,
          `${firstRow}<tr>${"<td></td>".repeat(6)}</tr>`,
        ),
      'an entry has the number ""',
    ],
    [
      "has a number twice",
      () => change(opinions2026, ">3</td>", ">2</td>"),
      "it has R-2 twice",
    ],
    [
      "has a gap in its numbers",
      () => change(opinions2026, ">3</td>", ">4</td>"),
      "it has 3 opinions but goes up to R-4",
    ],
    [
      "has an author we do not know",
      () => change(opinions2026, ">NG</td>", ">G</td>"),
      'R-3 has the author code "G"',
    ],
    [
      "has an opinion without an author",
      () => change(opinions2026, ">NG</td>", "></td>"),
      'R-3 has the author code ""',
    ],
    [
      "has a numbered opinion marked as a decree",
      () => change(opinions2026, ">NG</td>", ">D</td>"),
      'R-3 has the author code "D"',
    ],
    [
      "has a number of another form",
      () => change(opinions2026, ">3</td>", ">3a</td>"),
      'an entry has the number "3a"',
    ],
    [
      "has a number of another form and the code of a decree",
      () => opinions2026.replace(">3</td>", ">X1</td>").replace("NG<", "D<"),
      'an entry has the number "X1"',
    ],
    [
      "has a decree twice",
      () =>
        opinions2026
          .replace(">3</td>", ">D1</td>")
          .replace(">2</td>", ">D1</td>")
          .replace("NG<", "D<")
          .replace("PC<", "D<"),
      "it has R-D1 twice",
    ],
    [
      "has a decree with an author",
      () => change(opinions2026, ">3</td>", ">D1</td>"),
      'R-D1 has the author code "NG"',
    ],
    [
      "is another page",
      () => "<html><title>Not found</title></html>",
      "its title is",
    ],
  ])("a page that %s is refused", (_, html, problem) => {
    expect(() => readOpinions(html(), 2026)).toThrow(problem);
  });

  test.each([
    ["no docket number", ">26A476</td>", "></td>"],
    ["a day that does not exist", ">10/14/26</td>", ">13/14/26</td>"],
    ["a day of another term", ">10/14/26</td>", ">10/14/25</td>"],
    ["no name", ">FCC v. Brown</a>", "></a>"],
    ["a name with a reference we cannot read", "FCC v.", "FCC &unknown; v."],
    ["a PDF elsewhere", "'/opinions/", "'https://example.com/opinions/"],
    [
      "a PDF on a host that starts like the Court's",
      "'/opinions/",
      "'//www.supremecourt.gov.example/opinions/",
    ],
    ["a link that is no PDF", "610us1r01_gebh.pdf", "610us1r01"],
  ])("an opinion with %s is left out, with its number", (_, from, to) => {
    const row = change(firstRow, from, to);
    expect(withFirstRow(row)).toBeNull();
    expect(opinionsOf(change(opinions2026, firstRow, row))).toHaveLength(2);
  });

  test("a summary and a citation can be empty", () => {
    const row = firstRow
      .replace(/title="[^"]*"/, 'title=""')
      .replace("610 U.S. 1", " ");
    expect(withFirstRow(row)).toMatchObject({
      courtSummary: null,
      citation: null,
      malformedColumns: [],
    });
  });

  test("a summary that a quotation mark cuts off is not given in part", () => {
    const row = firstRow.replace(
      /title="[^"]*"/,
      'title="The word "stay" here"',
    );
    expect(withFirstRow(row)).toMatchObject({
      caseName: "FCC v. Brown",
      courtSummary: null,
      malformedColumns: ["courtSummary"],
    });
  });

  test("an opinion of a day still to come is left out, and a revision is too", () => {
    const on = (today: string) =>
      readOpinionsBy(opinions2026, 2026, today).items[0];
    expect(on("2026-12-10")?.opinion?.revisions).toHaveLength(1);
    expect(on("2026-12-09")?.opinion).toMatchObject({
      revisions: [],
      malformedRevisions: 1,
    });
    expect(on("2026-12-08")).toEqual({
      rNumber: 3,
      docketNumber: "25-459",
      opinion: null,
    });
  });

  test.each([
    ["an odd number of marks", 'title="6" pipe"'],
    ["an odd number of marks and an apostrophe", `title="6" pipe's"`],
    ["an odd number of marks and a >", 'title="6" pipe > 4"'],
    ["a > right after the mark that ends it early", 'title="6"> pipe"'],
  ])("a summary with %s costs only its opinion", (_, title) => {
    const row = firstRow.replace(/title="[^"]*"/, () => title);
    expect(row).not.toBe(firstRow);
    const { items } = readOpinions(change(opinions2026, firstRow, row), 2026);
    expect(items.map(({ opinion }) => opinion?.rNumber)).toEqual([
      3,
      2,
      undefined,
    ]);
    // Still listed, so the numbers have no gap.
    expect(items[2]).toEqual({
      rNumber: 1,
      docketNumber: "26A476",
      opinion: null,
    });
  });

  test("a number in a tag with an odd number of marks fails the list", () => {
    const html = change(
      opinions2026,
      ">1</td>",
      `><b title="6" pipe">1</b></td>`,
    );
    expect(() => readOpinions(html, 2026)).toThrow(
      'an entry has the number ""',
    );
  });

  test("a citation in a tag with an odd number of marks could not be read", () => {
    const row = change(
      firstRow,
      "610 U.S. 1",
      '<i title="6" pipe">610 U.S. 1</i>',
    );
    expect(withFirstRow(row)).toMatchObject({
      citation: null,
      malformedColumns: ["citation"],
    });
  });

  test("a link without a title has no summary, unless something else is in the tag", () => {
    const without = (rest: string) =>
      withFirstRow(firstRow.replace(/title="[^"]*"/, rest));
    expect(without("")).toMatchObject({
      courtSummary: null,
      malformedColumns: [],
    });
    expect(without("title=stay")).toMatchObject({
      courtSummary: null,
      malformedColumns: ["courtSummary"],
    });
  });

  test("references to characters are read once", () => {
    const row = firstRow
      .replace(
        /title="[^"]*"/,
        'title="A &quot;b&quot; &#167;1 &#x2019;c &amp;lt;"',
      )
      .replace("FCC v. Brown", "A &amp; B v.&nbsp;C");
    expect(withFirstRow(row)).toMatchObject({
      courtSummary: 'A "b" §1 ’c &lt;',
      caseName: "A & B v. C",
    });
  });

  test.each([
    ["a day that cannot be read", ">12/10/26</a>", ">soon</a>"],
    ["a day before the decision", ">12/10/26</a>", ">12/08/26</a>"],
    ["a link elsewhere", "'/opinions/26pdf/25-459diff", "'https://a.example/a"],
    ["no link", /<a href='[^']*diff[^>]*>12\/10\/26<\/a>/, "12/10/26"],
    ["another word before it", "<b>Revisions</b>", "<b>Errata</b>"],
  ])("a revision with %s is counted and left out", (_, from, to) => {
    const [first] = opinionsOf(opinions2026.replace(from, to));
    expect(first).toMatchObject({
      rNumber: 3,
      malformedRevisions: 1,
      revisions: [],
    });
  });

  test.each([
    ["an odd number of marks", `title="6" pipe">12/10/26</a>`],
    ["no end", ">12/10/26"],
  ])("a revision link with %s costs only that revision", (_, end) => {
    const html = change(
      opinions2026,
      ">12/10/26</a>",
      ` ${end}, <a href='/opinions/26pdf/b.pdf' title="b">1/5/27</a>`,
    );
    expect(opinionsOf(html)).toHaveLength(3);
    expect(opinionsOf(html)[0]).toMatchObject({
      rNumber: 3,
      caseName: "Salazar v. Paramount Global",
      malformedRevisions: 1,
      revisions: [
        {
          revisedOn: "2027-01-05",
          diffUrl: "https://www.supremecourt.gov/opinions/26pdf/b.pdf",
        },
      ],
    });
  });

  test.each([
    ["after the links", "</a>, 12/15/26<br />"],
    ["after the links, in a tag", "</a> <i>12/15/26</i><br />"],
  ])(
    "text left over %s counts as a revision that could not be read",
    (_, end) => {
      const html = change(opinions2026, "12/10/26</a><br />", `12/10/26${end}`);
      expect(opinionsOf(html)[0]).toMatchObject({
        malformedRevisions: 1,
        revisions: [{ revisedOn: "2026-12-10" }],
      });
    },
  );

  test("text left over between the label and a link, or two links, counts too", () => {
    const html = change(
      opinions2026,
      "<b>Revisions</b>: <a",
      "<b>Revisions</b>: 12/09/26, <a href='/opinions/26pdf/b.pdf'>12/9/26</a> and 12/11/26; <a",
    );
    expect(opinionsOf(html)[0]).toMatchObject({
      malformedRevisions: 2,
      revisions: [{ revisedOn: "2026-12-09" }, { revisedOn: "2026-12-10" }],
    });
  });

  test("several revisions are read, and two of one day are one with the newer link", () => {
    const html = opinions2026.replace(
      ">12/10/26</a>",
      ">12/10/26</a>, <a href='/opinions/26pdf/b.pdf'>1/5/27</a>, <a href='/opinions/26pdf/c.pdf'>1/05/27</a>",
    );
    expect(opinionsOf(html)[0]).toMatchObject({
      malformedRevisions: 0,
      revisions: [
        { revisedOn: "2026-12-10" },
        {
          revisedOn: "2027-01-05",
          diffUrl: "https://www.supremecourt.gov/opinions/26pdf/c.pdf",
        },
      ],
    });
  });
});

describe("the list of arguments", () => {
  const row =
    /<tr>\s*<td[^>]*><span[^>]*><a[^>]*>25-459<[\s\S]*?<\/tr>/.exec(
      arguments2026,
    )?.[0] ?? "";
  const changeRow = (from: string, to: string) =>
    change(arguments2026, row, change(row, from, to));
  /** `readArguments` of a page that has a list. */
  const argumentsOf = (html: string, term = 2026) => {
    const list = readArguments(html, term);
    if (!list) throw new Error("expected a list");
    return list;
  };

  test("an argument has its fields as printed", () => {
    const { items, rejected } = argumentsOf(arguments2026, 2026);
    expect(rejected).toEqual([]);
    expect(items).toHaveLength(21);
    expect(items[0]).toEqual({
      docketNumber: "25-183",
      arguedOn: "2026-11-30",
      caseName: "Crowther v. Board of Regents of Univ. System of Georgia",
      transcriptUrl:
        "https://www.supremecourt.gov/oral_arguments/argument_transcripts/2026/25-183_dafi.pdf",
    });
  });

  test("every session of a longer list is read", () => {
    const { items, rejected } = argumentsOf(recorded("arguments.2025"), 2025);
    expect(rejected).toEqual([]);
    expect(items).toHaveLength(58);
    expect(items.map(({ docketNumber }) => docketNumber)).toContain("25A312");
  });

  test("before the first session there is no list", () => {
    const html = recorded("arguments.2027.before-the-first");
    expect(readArguments(html, 2027)).toBeNull();
  });

  test.each([
    [
      "has no table and is another term's",
      () => recorded("arguments.2027.before-the-first"),
      2026,
      'it does not have "Term Year: 2026" once',
    ],
    [
      "has no table and was cut off",
      () => recorded("arguments.2027.before-the-first").slice(0, -20),
      2027,
      "it does not end",
    ],
    [
      "has sessions but no table",
      () => arguments2026.replace(/<table[\s\S]*?<\/table>/g, ""),
      2026,
      "it has 3 sessions but 0 tables",
    ],
    [
      "is another term's",
      () => arguments2026,
      2025,
      'it does not have "Term Year: 2025" once',
    ],
    [
      "was cut off",
      () => arguments2026.slice(0, 9000),
      2026,
      "it does not end",
    ],
    [
      "has a session without a table",
      () => arguments2026.replace(/<table[\s\S]*?<\/table>/, ""),
      2026,
      "it has 3 sessions but 2 tables",
    ],
    [
      "has another column",
      () => arguments2026.replace("Date Argued", "Date"),
      2026,
      "the columns of a table are",
    ],
    [
      "has an argument without a docket number",
      () => changeRow(">25-459</a>", "></a>"),
      2026,
      "an argument has no docket number",
    ],
    [
      "has an argument without its two parts",
      () => changeRow("<span style='display:block;'>", "<span><span>"),
      2026,
      "a <span> in it does not end",
    ],
  ])("a page that %s is refused", (_, html, term, problem) => {
    expect(() => readArguments(html(), term)).toThrow(problem);
  });

  test.each([
    ["no name", ">Salazar v. Paramount Global<", "><"],
    ["a day that does not exist", "10/14/26", "10/32/26"],
    ["a day of another term", "10/14/26", "10/14/25"],
    ["a transcript elsewhere", "'../", "'https://example.com/"],
    ["a transcript that is no PDF", "_i425.pdf", "_i425"],
    ["no transcript", "href=", "name="],
  ])("an argument with %s is left out, with its number", (_, from, to) => {
    const { items, rejected } = argumentsOf(changeRow(from, to), 2026);
    expect(items).toHaveLength(20);
    expect(rejected).toEqual(["25-459"]);
  });

  test("an argument of a day still to come is left out, with its number", () => {
    const on = (today: string) => readArgumentsBy(arguments2026, 2026, today);
    expect(on("2026-10-14")?.items.map((item) => item.docketNumber)).toContain(
      "25-459",
    );
    expect(on("2026-10-13")?.rejected).toContain("25-459");
  });

  test.each([
    [
      "added after a table",
      () => arguments2026.replace("</table>", `</table>${row}`),
    ],
    [
      "cut off by a table that ends too early",
      () => arguments2026.replace(/<\/td>\s*<\/tr>/, "$&</table>"),
    ],
  ])("a page with a row %s is refused", (_, html) => {
    expect(() => readArguments(html(), 2026)).toThrow(
      /^it has \d+ rows but \d+ are in its tables/,
    );
  });

  test("an argument listed twice counts once, and two that differ are both left out", () => {
    const twice = argumentsOf(change(arguments2026, row, row + row), 2026);
    expect(twice.items).toHaveLength(21);
    expect(twice.rejected).toEqual([]);
    const other = argumentsOf(
      change(arguments2026, row, row + row.replace("_i425", "_other")),
      2026,
    );
    expect(other.items).toHaveLength(20);
    expect(other.rejected).toEqual(["25-459", "25-459"]);
    // A third one like the first does not bring it back.
    const third = argumentsOf(
      change(arguments2026, row, row + row.replace("_i425", "_other") + row),
      2026,
    );
    expect(third.items).toHaveLength(20);
    expect(third.rejected).toHaveLength(3);
  });

  test("a case argued on two days has two arguments", () => {
    const html = change(
      arguments2026,
      row,
      row + row.replace("10/14/26", "10/15/26"),
    );
    expect(argumentsOf(html, 2026).items).toHaveLength(22);
  });
});
