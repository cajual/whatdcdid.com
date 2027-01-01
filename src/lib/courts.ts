import { justices, PER_CURIAM } from "../supreme-court/justices";
import type { CourtList, TermCounts } from "../supreme-court/summary";
import {
  currentTerm,
  dayInWashington,
  termEnd,
  termStart,
} from "../supreme-court/terms";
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

const nameOf = (code: string): string => {
  const justice = justices.get(code);
  return justice ? `${justice.title} ${justice.name}` : code;
};

/**
 * The justices as they sit, seen from the front. The Chief Justice has the middle, and the others
 * sit by the time they have served, in turn to the left and the right of it. A test fails if a
 * justice is added to `justices` and not here.
 */
export const bench = ["AB", "NG", "SS", "T", "R", "A", "EK", "BK", "KJ"];

/** Where a justice stood, by the values of `court_justice_positions`, and its words in the drawing. */
export const positionWords = {
  majority: "In the majority",
  "concurred-in-judgment": "Concurred in the judgment",
  "in-part": "Agreed in part",
  dissented: "Dissented",
  "did-not-take-part": "Did not take part",
} as const;

export type Position = keyof typeof positionWords;
export type Sides = Readonly<Record<string, Position>>;

/** The drawing of the bench in words. `sides` has the justices whose side is known. */
export function benchDescription(
  authorCode: string,
  sides: Sides = {},
): string {
  return [
    "The nine seats of the Court.",
    isSigned(authorCode)
      ? `${nameOf(authorCode)} wrote the opinion.`
      : "The opinion names no author.",
    ...Object.entries(positionWords).flatMap(([position, words]) => {
      const names = bench
        .filter((code) => sides[code] === position)
        .map(nameOf);
      return names.length > 0 ? `${words}: ${names.join(", ")}.` : [];
    }),
  ].join(" ");
}

/** How many opinions each justice signed, in the order of the bench, and then any other author. */
export function signedByJustice(
  opinions: { authorCode: string }[],
): { code: string; name: string; count: number }[] {
  const byAuthor = Map.groupBy(opinions, ({ authorCode }) => authorCode);
  const others = [...byAuthor.keys()].filter(
    (code) => isSigned(code) && !bench.includes(code),
  );
  return [...bench, ...others].map((code) => ({
    code,
    name: justices.get(code)?.name ?? code,
    count: byAuthor.get(code)?.length ?? 0,
  }));
}

export interface TermMonth {
  /** As 2026-10. */
  month: string;
  signed: number;
  unsigned: number;
  /** Whether it has not begun, so that its opinions are not zero but unknown. */
  isAhead: boolean;
}

/** The twelve months from the October a term begins in, and the next October if it has an opinion. */
export function termMonths(
  opinions: { decidedOn: string; authorCode: string }[],
  term: number,
  now: Date,
): TermMonth[] {
  const thisMonth = dayInWashington(now).slice(0, 7);
  const byMonth = Map.groupBy(opinions, ({ decidedOn }) => monthOf(decidedOn));
  return Array.from({ length: 13 }, (_, index) =>
    new Date(Date.UTC(term, 9 + index)).toISOString().slice(0, 7),
  ).flatMap((month, index) => {
    const decided = byMonth.get(month) ?? [];
    if (index === 12 && decided.length === 0) return [];
    const signed = decided.filter(({ authorCode }) => isSigned(authorCode));
    return {
      month,
      signed: signed.length,
      unsigned: decided.length - signed.length,
      isAhead: month > thisMonth,
    };
  });
}

/** The month of a day, as 2026-12. */
export const monthOf = (day: string): string => day.slice(0, 7);

/** Why nothing is shown for a term. */
export function notLoadedSentence(term: number, missing: CourtList[]): string {
  return missing.length === 0
    ? `This site has not loaded the Court's lists for October Term ${term} yet.`
    : `The Court had not posted its ${missing.length === 1 ? "list" : "lists"} of ${missing.join(" and ")} for October Term ${term} when this site last looked. The term appears here once both of its lists are posted.`;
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
