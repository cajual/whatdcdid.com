import { attributesOf, elements, textOf } from "./html";
import { openPage } from "./pages";

// The Court's docket page for one case. See docs/wiki/integration-supreme-court.md. Only the
// entry of the decision and the word for who brought the case leave this file: the page also has
// the names, addresses, and telephone numbers of the lawyers.

const folder = "https://www.supremecourt.gov/docket/docketfiles/html/public/";

/**
 * The first docket number in one as printed, as the Court's addresses write it, such as
 * `25-459`, `26a560`, or `22o141` for "141, Orig.". Null if it has none of these forms.
 */
export function docketOf(printed: string): string | null {
  const original = /^(\d{1,4}), Orig\.?$/.exec(printed)?.[1];
  if (original) return `22o${original}`;
  return (
    /^\d{2}(?:-|A)\d{1,5}(?![\w-])/i.exec(printed)?.[0].toLowerCase() ?? null
  );
}

/** The address of the docket page, or null if the number has no form that we know. */
export function docketUrl(printed: string): string | null {
  const docket = docketOf(printed);
  return docket && `${folder}${docket}.html`;
}

/** Whether the number is that of an application, such as an emergency request for a stay. */
export const isApplication = (printed: string): boolean =>
  /^\d{2}A\d/i.test(printed);

/** What the docket calls the side that brought the case to the Court. */
export type Filer = "petitioner" | "appellant";

export interface DocketEntry {
  /** As printed, with each run of white space as one space. */
  text: string;
  /** Null if the docket calls that side something else, such as an applicant or a plaintiff. */
  filer: Filer | null;
}

const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
// The longest entry seen has 1,100 characters. The rules that read one rely on this limit.
const maxEntryLength = 10_000;

/** A day written as "Dec 09 2026", as 2026-12-09. */
function readDay(text: string | null): string {
  const [, month = "", day, year] =
    /^([A-Z][a-z]{2}) (\d{2}) (\d{4})$/.exec(text ?? "") ?? [];
  const index = months.indexOf(month);
  if (index === -1) throw new Error("an entry has no day that can be read");
  return `${year}-${String(index + 1).padStart(2, "0")}-${day}`;
}

/** The text of an entry without the links to documents that follow it. */
function readEntry(cell: string): string {
  const at = cell.search(/<span\b/i);
  const [links, ...more] = at === -1 ? [] : elements(cell.slice(at), "span");
  if (
    at !== -1 &&
    (more.length > 0 ||
      attributesOf(links?.tag ?? "").values.get("class") !== "documentlinks" ||
      textOf(cell.slice(at).split(/<\/span\s*>/i)[1] ?? "") !== "")
  ) {
    throw new Error("an entry has a part that we do not know");
  }
  const text = textOf(at === -1 ? cell : cell.slice(0, at));
  if (text === null) throw new Error("an entry cannot be read");
  if (text.length > maxEntryLength) throw new Error("an entry is too long");
  return text;
}

const hasOpinion = (text: string) =>
  /\b(?:delivered|announced) the (?:opinion|judgment)\b|\bopinion per curiam\b/i.test(
    text,
  );
const hasJudgment = (text: string) =>
  /^(?:Petition GRANTED\. )?(?:Judgment|Adjudged|Writ)\b/.test(text) &&
  /\b(?:AFFIRMED|REVERSED|VACATED|DISMISSED)\b/.test(text);

/** Whether an entry gives a judgment in any wording, also one that the rules cannot read. */
const mentionsJudgment = (text: string) =>
  hasOpinion(text) ||
  /\badjudged to be\b/i.test(text) ||
  (/\b(?:judgment|writ)\b/i.test(text) &&
    /\b(?:AFFIRMED|REVERSED|VACATED|DISMISSED)\b/.test(text));

function readFiler(page: string): Filer | null {
  const [, title, ...more] = page.split('<span class="title">');
  if (title === undefined || more.length > 0) return null;
  const text = textOf(title.split(/<\/span\b/i)[0] ?? "") ?? "";
  const [filer, ...others] = text.match(/, [A-Z][a-z]+(?= v\. )/g) ?? [];
  if (others.length > 0) return null;
  if (/^, Petitioners?$/.test(filer ?? "")) return "petitioner";
  return /^, Appellants?$/.test(filer ?? "") ? "appellant" : null;
}

/**
 * The entry of the day of the decision that gives the opinion or, if none does, the judgment.
 * "several entries" if another entry of the day gives a judgment or an opinion too, because one
 * of them alone could be wrong about the case. Throws if the page is not the docket of
 * this case or has an entry that cannot be read.
 */
export function readDocket(
  html: string,
  printed: string,
  decidedOn: string,
): DocketEntry | "no entry" | "several entries" {
  const title = `Docket for ${docketOf(printed)?.toUpperCase()}`;
  // A note can follow, such as "*** CAPITAL CASE ***".
  const page = openPage(html, title, (found) =>
    `${found.toUpperCase()} `.startsWith(`${title.toUpperCase()} `),
  );
  const entries = elements(page, "table").filter(
    ({ tag }) => attributesOf(tag).values.get("class") === "ProceedingItem",
  );
  if (entries.length === 0) throw new Error("it has no entries");
  const ofDay = entries.flatMap(({ inner }) => {
    const [day, text, ...more] = elements(inner, "td");
    if (!day || !text || more.length > 0) {
      throw new Error("an entry does not have a day and a text");
    }
    return readDay(textOf(day.inner)) === decidedOn
      ? readEntry(text.inner)
      : [];
  });
  const text = ofDay.find(hasOpinion) ?? ofDay.find(hasJudgment);
  if (text === undefined) return "no entry";
  return ofDay.filter(mentionsJudgment).length > 1
    ? "several entries"
    : { text, filer: readFiler(page) };
}
