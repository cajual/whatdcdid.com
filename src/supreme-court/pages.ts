import {
  attributesOf,
  decodeText,
  type Element,
  elements,
  readableElements,
  textOf,
  withoutHidden,
} from "./html";
import { DECREE, justices, PER_CURIAM } from "./justices";
import { isInTerm } from "./terms";

// The Court's list of opinions and its list of argued cases for one October Term. See
// docs/wiki/integration-supreme-court.md. A page that is not the expected list throws, because a
// changed page must never read as a term without opinions. `today` is the day in Washington: a
// decision, an argument, or a revision of a later day is one that could not be read.

const site = "https://www.supremecourt.gov";

export const opinionsUrl = (term: number): string =>
  `${site}/opinions/slipopinion/${String(term % 100).padStart(2, "0")}`;

/** Where the address of a list of opinions that does not exist leads. */
export const missingOpinionsUrl = `${site}/opinions/USReports.aspx`;

export const argumentsUrl = (term: number): string =>
  `${site}/oral_arguments/argument_transcript/${term}`;

/** The Court's orders of the term. The site links to them and does not load them. */
export const ordersUrl = (term: number): string =>
  `${site}/orders/ordersofthecourt/${String(term % 100).padStart(2, "0")}`;

export interface Revision {
  revisedOn: string;
  diffUrl: string;
}

export interface Opinion {
  rNumber: number;
  decidedOn: string;
  docketNumber: string;
  caseName: string;
  authorCode: string;
  citation: string | null;
  courtSummary: string | null;
  pdfUrl: string;
  revisions: Revision[];
  /** The columns that are null here although the list had something that could not be read. */
  malformedColumns: ("citation" | "courtSummary")[];
  /** Revisions left out because their day or link could not be read. */
  malformedRevisions: number;
}

export interface Argument {
  docketNumber: string;
  arguedOn: string;
  caseName: string;
  transcriptUrl: string;
}

/** The page without what a reader does not see. Throws if it has another title or was cut off. */
export function openPage(
  html: string,
  title: string,
  isTitle = (found: string) => found === title,
): string {
  const page = withoutHidden(html);
  const found = page
    .split(/<title>/i)[1]
    ?.split(/<\/title>/i)[0]
    ?.trim();
  if (found === undefined || !isTitle(found)) {
    throw new Error(`its title is not "${title}"`);
  }
  if (!/<\/html>$/i.test(page.trimEnd().slice(-7)))
    throw new Error("it does not end");
  return page;
}

/** The part of the page from the list on. */
function findList(html: string, title: string, term: number): string {
  const page = openPage(html, title);
  const label = `Term Year: ${term}`;
  const [, list, ...more] = page.split(label);
  if (list === undefined || more.length > 0 || /^\d/.test(list)) {
    throw new Error(`it does not have "${label}" once`);
  }
  return list;
}

/**
 * The rows of the list's tables, without the headings, each as its cells. Throws if the list has
 * a row outside them, which a table that ends too early would leave.
 */
function readRows(
  list: string,
  tables: Element[],
  columns: string[],
): string[][] {
  const rows = tables.flatMap(({ inner }) => {
    const [heading, ...rest] = elements(inner, "tr");
    const names = elements(heading?.inner ?? "", "th").map((cell) =>
      textOf(cell.inner),
    );
    if (names.join("|") !== columns.join("|")) {
      throw new Error(
        `the columns of a table are "${names.join("|")}" and not "${columns.join("|")}"`,
      );
    }
    if (rest.length === 0) throw new Error("a table in it has no rows");
    return rest.map((row) => {
      const cells = elements(row.inner, "td").map((cell) => cell.inner);
      if (cells.length !== columns.length) {
        throw new Error(
          `a row has ${cells.length} cells and not ${columns.length}`,
        );
      }
      return cells;
    });
  });
  const started = list.match(/<tr\b/gi)?.length ?? 0;
  const read = rows.length + tables.length;
  if (started !== read) {
    throw new Error(`it has ${started} rows but ${read} are in its tables`);
  }
  return rows;
}

/** A day written as 9/25/26, as 2026-09-25. Null if there is no such day. */
function readDay(text: string | null): string | null {
  const [, month, day, year] =
    /^(\d{1,2})\/(\d{1,2})\/(\d{2})$/.exec(text ?? "") ?? [];
  if (!month || !day || !year) return null;
  const iso = `20${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  const time = new Date(iso);
  // A day past the end of a month is otherwise read as one in the next.
  return !Number.isNaN(time.getTime()) && time.toISOString().startsWith(iso)
    ? iso
    : null;
}

function readDayInTerm(
  cell: string,
  term: number,
  today: string,
): string | null {
  const day = readDay(textOf(cell));
  return day && isInTerm(day, term) && day <= today ? day : null;
}

/** The address of a PDF in a folder of the Court's site, or null. Pages link to it. */
function readPdfUrl(
  href: string | undefined,
  page: string,
  folder: string,
): string | null {
  const url = URL.parse(decodeText(href ?? "", "attribute") ?? "", page);
  return url?.href.startsWith(site + folder) && /\.pdf$/i.test(url.pathname)
    ? url.href
    : null;
}

/** Whether a text is only what stands between two links. */
const isSeparator = (text: string | null | undefined): boolean =>
  typeof text === "string" && /^(?:[\s,;&]|and\b)*$/.test(text);

/**
 * What follows the name of a case: nothing, or "Revisions:" and a link for each, oldest first. Two
 * of one day are one revision with the newer link. Anything else there is one that could not be
 * read.
 */
function readRevisions(
  html: string,
  {
    decidedOn,
    page,
    today,
  }: { decidedOn: string; page: string; today: string },
): Pick<Opinion, "revisions" | "malformedRevisions"> {
  const revisions = new Map<string, Revision>();
  let malformedRevisions = 0;
  // Each link is read on its own, so that one that cannot be read costs no other.
  const [label = "", ...links] = html.split(/(?=<a\b)/i);
  const before = textOf(label);
  const isLabelled = /^Revisions?\s*:/.test(before ?? "");
  // Links without the label are counted below, and so is a label without links.
  if (
    links.length === 0
      ? before !== ""
      : isLabelled && !isSeparator(before?.replace(/^\w+\s*:/, ""))
  ) {
    malformedRevisions += 1;
  }
  for (const html of links) {
    const [link] = readableElements(html, "a") ?? [];
    const revisedOn = readDay(textOf(link?.inner ?? ""));
    const diffUrl = readPdfUrl(
      attributesOf(link?.tag ?? "").values.get("href"),
      page,
      "/opinions/",
    );
    if (
      !isLabelled ||
      !revisedOn ||
      revisedOn < decidedOn ||
      revisedOn > today ||
      !diffUrl
    ) {
      malformedRevisions += 1;
    } else revisions.set(revisedOn, { revisedOn, diffUrl });
    const [, after = ""] = html.split(/<\/a\s*>/i);
    if (isLabelled && !isSeparator(textOf(after))) malformedRevisions += 1;
  }
  return {
    revisions: [...revisions.values()],
    malformedRevisions,
  };
}

function readOpinion(
  [, date = "", , name = "", , cite = ""]: string[],
  {
    term,
    today,
    rNumber,
    docketNumber,
    authorCode,
  }: {
    term: number;
    today: string;
    rNumber: number;
    docketNumber: string | null;
    authorCode: string;
  },
): Opinion | null {
  const page = opinionsUrl(term);
  const decidedOn = readDayInTerm(date, term, today);
  // The link to the opinion ends at the first `</a>`. What follows is read apart from it.
  const [, first = "", rest = ""] =
    /^([\s\S]*?<\/a\s*>)([\s\S]*)$/i.exec(name) ?? [];
  const [link] = readableElements(first, "a") ?? [];
  if (!docketNumber || !decidedOn || !link) return null;
  const caseName = textOf(link.inner);
  const { values, isWhole } = attributesOf(link.tag);
  const pdfUrl = readPdfUrl(values.get("href"), page, "/opinions/");
  if (!caseName || !pdfUrl) return null;

  // A quotation mark inside the title would end it early, and leave something over in the tag.
  const courtSummary = isWhole
    ? decodeText(values.get("title") ?? "", "attribute")
    : null;
  const citation = textOf(cite);
  return {
    rNumber,
    decidedOn,
    docketNumber,
    caseName,
    authorCode,
    citation: citation || null,
    courtSummary: courtSummary || null,
    pdfUrl,
    malformedColumns: [
      ...(courtSummary === null ? (["courtSummary"] as const) : []),
      ...(citation === null ? (["citation"] as const) : []),
    ],
    ...readRevisions(rest, { decidedOn, page, today }),
  };
}

export interface OpinionItem {
  rNumber: number;
  /** As printed, or null if it is missing or cannot be read. */
  docketNumber: string | null;
  /** Null if a field that every opinion needs could not be read. */
  opinion: Opinion | null;
}

/**
 * Every opinion of the Court's list for the term, in its order. Decrees, which the Court numbers
 * D1, D2, and so on in the same list, are only counted.
 */
export function readOpinions(
  html: string,
  term: number,
  today: string,
): { items: OpinionItem[]; decrees: number } {
  const list = findList(html, `Opinions of the Court - ${term}`, term);
  const tables = elements(list, "table");
  if (tables.length === 0) throw new Error("it has no table");
  const rows = readRows(list, tables, [
    "R-",
    "Date",
    "Docket",
    "Name",
    "J.",
    "Citation",
  ]);
  // What the list has until the first opinion of a term.
  const [only] = rows;
  if (rows.length === 1 && only?.every((cell) => textOf(cell) === "")) {
    return { items: [], decrees: 0 };
  }

  const items = new Map<number, OpinionItem>();
  const decrees = new Set<string>();
  for (const cells of rows) {
    const number = textOf(cells[0] ?? "") ?? "";
    const authorCode = textOf(cells[4] ?? "") ?? "";
    const isDecree = /^D\d+$/.test(number);
    if (!isDecree && !/^[1-9]\d{0,3}$/.test(number)) {
      throw new Error(`an entry has the number "${number}"`);
    }
    if (
      isDecree
        ? authorCode !== DECREE
        : authorCode !== PER_CURIAM && !justices.has(authorCode)
    ) {
      throw new Error(
        `R-${number} has the author code "${authorCode}", which we do not know there`,
      );
    }
    const rNumber = Number(number);
    if (isDecree ? decrees.has(number) : items.has(rNumber)) {
      throw new Error(`it has R-${number} twice`);
    }
    if (isDecree) {
      decrees.add(number);
      continue;
    }
    const docketNumber = textOf(cells[2] ?? "") || null;
    items.set(rNumber, {
      rNumber,
      docketNumber,
      opinion: readOpinion(cells, {
        term,
        today,
        rNumber,
        docketNumber,
        authorCode,
      }),
    });
  }
  // The Court numbers opinions from 1, so a gap means that the list is not complete.
  const highest = Math.max(0, ...items.keys());
  if (highest !== items.size) {
    throw new Error(
      `it has ${items.size} opinions but goes up to R-${highest}`,
    );
  }
  return { items: [...items.values()], decrees: decrees.size };
}

/**
 * Every argument of the Court's list for the term, each once, in its order. `rejected` has the
 * docket number of each that could not be read, or that differs from another of its case and day:
 * nothing says which of those is right, so none of them is an item.
 * Null if the page is the expected one but has no list, as before the first argument of a term.
 */
export function readArguments(
  html: string,
  term: number,
  today: string,
): { items: Argument[]; rejected: string[] } | null {
  const list = findList(html, "Argument Transcripts", term);
  const tables = elements(list, "table");
  const sessions = list.split("Argument Session:").length - 1;
  if (sessions !== tables.length) {
    throw new Error(`it has ${sessions} sessions but ${tables.length} tables`);
  }
  if (sessions === 0) return null;
  const rows = readRows(list, tables, ["Oral Argument", "Date Argued"]);

  const items = new Map<string, Argument>();
  const conflicting = new Set<string>();
  const rejected: string[] = [];
  for (const [what = "", date = ""] of rows) {
    const [docket, name, ...more] = elements(what, "span");
    if (!docket || !name || more.length > 0) {
      throw new Error("an argument does not have a docket number and a name");
    }
    const docketNumber = textOf(docket.inner);
    if (!docketNumber) throw new Error("an argument has no docket number");
    const arguedOn = readDayInTerm(date, term, today);
    const caseName = textOf(name.inner);
    const transcriptUrl = readPdfUrl(
      attributesOf(elements(docket.inner, "a")[0]?.tag ?? "").values.get(
        "href",
      ),
      argumentsUrl(term),
      "/oral_arguments/argument_transcripts/",
    );
    if (!arguedOn || !caseName || !transcriptUrl) {
      rejected.push(docketNumber);
      continue;
    }
    const argument = { docketNumber, arguedOn, caseName, transcriptUrl };
    const key = `${docketNumber} ${arguedOn}`;
    const other = items.get(key);
    if (conflicting.has(key)) rejected.push(docketNumber);
    else if (!other) items.set(key, argument);
    else if (JSON.stringify(other) !== JSON.stringify(argument)) {
      items.delete(key);
      conflicting.add(key);
      rejected.push(docketNumber, docketNumber);
    }
  }
  return { items: [...items.values()], rejected };
}
