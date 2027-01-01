import { justices, PER_CURIAM } from "../supreme-court/justices";
import type { TermCounts } from "../supreme-court/summary";
import { currentTerm, termEnd, termStart } from "../supreme-court/terms";
import { formatCount, formatDate } from "./format";

// The address and the words of the page on the Supreme Court. What it must not say is in
// docs/wiki/courts-page.md.

/** The term that `?term=` asks for, or the current one if it is not one of the two we load. */
export function parseTerm(value: string | null, now: Date): number {
  const current = currentTerm(now);
  return value === String(current - 1) ? current - 1 : current;
}

export function courtsPath(term: number, current: number): string {
  return term === current ? "/courts" : `/courts?term=${term}`;
}

export function termSentence(term: number, current: number): string {
  const start = formatDate(termStart(term));
  return term === current
    ? `October Term ${term} is the Court's year that began on ${start}.`
    : `October Term ${term} is the Court's year from ${start} to ${formatDate(termEnd(term))}.`;
}

export const isSigned = (authorCode: string): boolean =>
  authorCode !== PER_CURIAM;

export function authorLine(authorCode: string): string {
  if (!isSigned(authorCode)) return "Unsigned opinion (per curiam)";
  const author = justices.get(authorCode);
  // The ingest fails on a code it does not know, so only a mistake in a deploy leads here.
  return author
    ? `Opinion by ${author.title} ${author.name}`
    : `Opinion by the author with the Court's code ${authorCode}`;
}

/** The Court gives an application, which is mostly for an emergency stay, a number such as 26A560. */
export const isEmergencyRuling = (docketNumber: string): boolean =>
  /^\d+A\d+$/.test(docketNumber);

export function revisedLine(days: string[]): string | null {
  return days.length > 0 ? `Revised ${days.map(formatDate).join("; ")}` : null;
}

/** Writes a sentence for a count that is not zero. */
const say = (
  count: number,
  write: (figure: string, isOne: boolean) => string,
): string[] => (count > 0 ? [write(formatCount(count), count === 1)] : []);

/** What the last run left out of the opinions, or may have wrong in them. */
export function opinionGapSentences(counts: TermCounts | null): string[] {
  if (!counts) return [];
  return [
    ...say(
      counts.decrees,
      (n, isOne) =>
        `The Court's list also has ${n} ${isOne ? "decree, which is" : "decrees, which are"} not counted here.`,
    ),
    ...say(
      counts.opinionsRejected,
      (n, isOne) =>
        `${n} ${isOne ? "opinion" : "opinions"} in the Court's list could not be read, so the number of opinions may be up to ${n} too low.`,
    ),
    ...say(counts.summariesMalformed, (n, isOne) =>
      isOne
        ? `The Court's summary of ${n} opinion could not be read, so it may be missing or out of date.`
        : `The Court's summaries of ${n} opinions could not be read, so they may be missing or out of date.`,
    ),
    ...say(counts.revisionsMalformed, (n, isOne) =>
      isOne
        ? `${n} revision of an opinion could not be read, so a date may be missing.`
        : `${n} revisions of opinions could not be read, so dates may be missing.`,
    ),
  ];
}

/** The same for the arguments. `unreadOpinions` are those that could belong to one of them. */
export function argumentGapSentences(
  counts: TermCounts | null,
  unreadOpinions: number,
): string[] {
  if (!counts) return [];
  return [
    ...say(
      counts.argumentsRejected,
      (n, isOne) =>
        `${n} ${isOne ? "argument" : "arguments"} in the Court's list could not be read, so the number of arguments may be up to ${n} too low.`,
    ),
    ...say(
      unreadOpinions,
      (n, isOne) =>
        `${n} ${isOne ? "opinion" : "opinions"} could not be read, so an argument may be shown without an opinion that the Court does list.`,
    ),
  ];
}
