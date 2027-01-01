import { type BillType, billTypes } from "../db/schema";
import { formatCount, ordinal } from "./format";

// How a search query is read, and the words of its page. See docs/wiki/search.md.

/** The longest query that is searched for, which is also the most the field accepts. */
export const MAX_QUERY = 100;

/** How many words of a query are searched for. */
const MAX_WORDS = 8;

/**
 * The query as it is searched for and shown. Characters without a visible form go, among them
 * NUL, which Postgres rejects, and so does a word of nothing but accents, which would match
 * every name once accents are left out. A query of nothing else is empty.
 */
export function normalizeQuery(typed: string): string {
  const visible = typed
    .replace(/\s+/g, " ")
    .replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu, "")
    .normalize("NFC")
    .replace(/ +/g, " ")
    .trim();
  // By character and not by UTF-16 unit, which could leave half of one at the end.
  const cut = [...visible].slice(0, MAX_QUERY).join("");
  return cut
    .split(" ")
    .filter((word) => /\P{M}/u.test(word))
    .join(" ");
}

export function searchWords(query: string): string[] {
  return query.split(" ").filter(Boolean).slice(0, MAX_WORDS);
}

/**
 * The bill a query such as "hr 1", "H.R. 1", or "hjres210" names, or null if it names none.
 * The number has the limits of a bill's address.
 */
export function parseBillRef(
  q: string,
): { type: BillType; number: number } | null {
  const [, letters = "", number] =
    /^([a-z. ]+)([1-9][0-9]{0,4})$/i.exec(q) ?? [];
  const written = letters.replace(/[. ]/g, "").toLowerCase();
  const type = billTypes.find((each) => each === written);
  return type ? { type, number: Number(number) } : null;
}

/** What a search covers. */
export function searchableSentence(congress: number): string {
  return `You can search the bills and resolutions of the ${ordinal(congress)} Congress by number or title, and the members this site has loaded, from any Congress it covers, by name. You can also search for a topic, such as “Taxes”.`;
}

/** For a query with more words than are searched for, or null when all of them are. */
export function firstWordsSentence(query: string): string | null {
  return query.split(" ").length > MAX_WORDS
    ? `This search used only the first ${MAX_WORDS} words.`
    : null;
}

/** For a group with more results than the page shows, or null when it shows them all. */
export function firstOfSentence(shown: number, total: number): string | null {
  return total > shown
    ? `This page shows the first ${formatCount(shown)} of ${formatCount(total)}.`
    : null;
}
