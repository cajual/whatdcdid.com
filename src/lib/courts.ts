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

/** Says that an address asks for a term the site does not hold, or null if it does not. */
export function unheldSentence(value: string | null, now: Date): string | null {
  const shown = parseTerm(value, now);
  return value !== null && /^\d{4}$/.test(value) && Number(value) !== shown
    ? `This site does not hold October Term ${value}. Showing October Term ${shown}.`
    : null;
}

/** The ids have the term, so that an old link never leads to another term's opinion. */
export const opinionId = (term: number, rNumber: number): string =>
  `opinion-${term}-${rNumber}`;
export const monthId = (term: number, month: string): string =>
  `opinions-${term}-${month}`;

/** The address of an opinion or a month. It has the term, so that it holds when the next begins. */
export const courtsPartPath = (term: number, id: string): string =>
  `/courts?term=${term}#${id}`;

/** The address of a term as a whole. */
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
 * The nine justices of a term as they sit, seen from the front. The Chief Justice has the middle,
 * and the others sit by the time they have served, in turn to the left and the right of it. An
 * entry holds from its term until the next entry. docs/wiki/courts-page.md says what to change
 * when a justice joins or leaves.
 */
export const benches = [
  {
    from: 2025,
    seats: ["AB", "NG", "SS", "T", "R", "A", "EK", "BK", "KJ"],
  },
];

export function benchOf(term: number): string[] {
  const bench = benches.findLast(({ from }) => from <= term);
  if (!bench) throw new Error(`no bench for October Term ${term}`);
  return bench.seats;
}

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

/** The positions of an opinion as the drawing takes them. */
export const sidesOf = (
  positions: { justiceCode: string; position: Position }[],
): Sides =>
  Object.fromEntries(
    positions.map(({ justiceCode, position }) => [justiceCode, position]),
  );

/** What a seat in the drawing can say, in the order of the key. */
export const markWords = {
  author: "Wrote the opinion",
  ...positionWords,
  unknown: "Position not shown",
} as const;

export type Mark = keyof typeof markWords;

/** Whose opinion a drawing of the bench is about, and the positions that are known. */
export interface Bench {
  term: number;
  /** The Court's code for the author, such as "NG", or "PC" for an unsigned opinion. */
  authorCode: string;
  sides?: Sides | undefined;
}

/** Without a position, the drawing says something only if the author has a seat. */
export const hasDrawing = ({ term, authorCode, sides = {} }: Bench): boolean =>
  benchOf(term).includes(authorCode) || Object.keys(sides).length > 0;

/** How each seat is drawn, from the left. */
export const seatMarks = ({
  term,
  authorCode,
  sides = {},
}: Bench): { code: string; isAuthor: boolean; mark: Mark }[] =>
  benchOf(term).map((code) => {
    const isAuthor = code === authorCode;
    return {
      code,
      isAuthor,
      mark: sides[code] ?? (isAuthor ? "author" : "unknown"),
    };
  });

/** The marks that these drawings use, for the key. */
export function marksIn(drawings: Bench[]): Mark[] {
  const seats = drawings.flatMap(seatMarks);
  const used = new Set<Mark>(seats.map(({ mark }) => mark));
  if (seats.some(({ isAuthor }) => isAuthor)) used.add("author");
  return (Object.keys(markWords) as Mark[]).filter((mark) => used.has(mark));
}

/** The drawing of the bench in words. */
export function benchDescription(drawing: Bench): string {
  const { authorCode } = drawing;
  const seats = seatMarks(drawing);
  const namesAt = (wanted: Mark) =>
    seats.filter(({ mark }) => mark === wanted).map(({ code }) => nameOf(code));
  const hasPositions = Object.keys(drawing.sides ?? {}).length > 0;
  return [
    "The nine seats of the Court.",
    isSigned(authorCode)
      ? `${nameOf(authorCode)} wrote the opinion.`
      : "The opinion names no author.",
    ...(hasPositions
      ? (Object.keys(markWords) as Mark[])
          .filter((mark) => mark !== "author" && namesAt(mark).length > 0)
          .map((mark) => `${markWords[mark]}: ${namesAt(mark).join(", ")}.`)
      : ["The drawing does not show how the justices voted."]),
  ].join(" ");
}

/** How many opinions each justice signed, in the order of the bench, and then any other author. */
export function signedByJustice(
  opinions: { authorCode: string }[],
  term: number,
): { code: string; name: string; count: number }[] {
  const bench = benchOf(term);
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
  /**
   * Whether the number is what the site read. A month that has not begun, or that began after
   * the last successful read, has no number, because a zero would say that it had no opinion.
   */
  state: "read" | "unread" | "ahead";
  /** The day the number goes up to, if the last read fell in this month and is old. */
  readTo: string | undefined;
}

/** Whether the last read is more than a day ago, so that the lists may have more by now. */
const isOld = (readAt: Date, now: Date): boolean =>
  now.getTime() - readAt.getTime() > 24 * 60 * 60 * 1000;

/** The twelve months from the October a term begins in, and the next October if it has an opinion. */
export function termMonths(
  opinions: { decidedOn: string; authorCode: string }[],
  term: number,
  now: Date,
  /** When the term was last read, or null if that is not known. */
  readAt: Date | null,
): TermMonth[] {
  const thisMonth = monthOf(dayInWashington(now));
  const lastDay = readAt ? dayInWashington(readAt) : "";
  const lastRead = monthOf(lastDay);
  const oldMonth = readAt && isOld(readAt, now) ? lastRead : null;
  const stateOf = (month: string) => {
    if (month > thisMonth) return "ahead";
    return month > lastRead ? "unread" : "read";
  };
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
      state: decided.length > 0 ? "read" : stateOf(month),
      readTo: month === oldMonth ? lastDay : undefined,
    };
  });
}

/** What the last read does not cover, or null if it covers the term until now or to its end. */
export function lastReadSentence(
  term: number,
  /** The months in the chart, if there is one. */
  months: TermMonth[],
  readAt: Date | null,
  now: Date,
): string | null {
  const hasUnread = months.some(({ state }) => state === "unread");
  if (!readAt) {
    return hasUnread
      ? "This site cannot tell which months it has read, so a month without an opinion here has no number."
      : null;
  }
  const lastDay = dayInWashington(readAt);
  if (!hasUnread && (!isOld(readAt, now) || lastDay > termEnd(term))) {
    return null;
  }
  return `The Court's list was last read on ${formatDate(lastDay)}, so ${hasUnread ? "the months after that have no number yet" : "a later opinion is not here yet"}.`;
}

/** The month of a day, as 2026-12. */
export const monthOf = (day: string): string => day.slice(0, 7);

/** Why nothing is shown for a term. */
export function notLoadedSentence(term: number, missing: CourtList[]): string {
  return missing.length === 0
    ? `This site has not loaded the Court's lists for October Term ${term} yet.`
    : `The Court had not posted its ${missing.length === 1 ? "list" : "lists"} of ${missing.join(" and ")} for October Term ${term} when this site last looked. The term appears here once both of its lists are posted.`;
}

/**
 * The Court gives an application a number such as 26A560. What is printed can name several cases,
 * as in "25A312 and 25A810".
 */
export const isOnApplication = (docketNumber: string): boolean =>
  /\b\d+A\d+\b/.test(docketNumber);

export function revisedLine(days: string[]): string | null {
  return days.length > 0 ? `Revised ${days.map(formatDate).join("; ")}` : null;
}

/** Writes a sentence for a count that is not zero. */
const say = (
  count: number,
  write: (figure: string, isOne: boolean) => string,
): string[] => (count > 0 ? [write(formatCount(count), count === 1)] : []);

/**
 * The number of records, or null if the site has none although the Court's list may have some.
 * `listed` is how many the last run found there, if it read the term.
 */
export const knownCount = (
  stored: number,
  listed: number | undefined,
): number | null => (stored > 0 || listed === 0 ? stored : null);

/** Why a term has none of these on the page, as far as the last run knows. */
export function noneSentence(
  what: "opinion" | "argument",
  term: number,
  counts: TermCounts | null,
): string {
  if (!counts) return `This site has no ${what} for October Term ${term} yet.`;
  return counts[`${what}sListed`] === 0
    ? `The Court's list had no ${what} for October Term ${term} when this site last read it.`
    : `This site could not read any ${what} in the Court's list for October Term ${term}.`;
}

/** Why the number of opinions may be too low. */
export const unreadOpinionSentences = (counts: TermCounts | null): string[] =>
  say(
    counts?.opinionsRejected ?? 0,
    (n, isOne) =>
      `${n} ${isOne ? "opinion" : "opinions"} in the Court's list could not be read, so the number of opinions may be up to ${n} too low.`,
  );

/** Why the number of arguments may be too low. */
export const unreadArgumentSentences = (counts: TermCounts | null): string[] =>
  say(
    counts?.argumentsRejected ?? 0,
    (n, isOne) =>
      `${n} ${isOne ? "argument" : "arguments"} in the Court's list could not be read, so the number of arguments may be up to ${n} too low.`,
  );

/** What the last run left out of the opinions, or may have wrong in them. */
export function opinionGapSentences(counts: TermCounts | null): string[] {
  if (!counts) return [];
  return [
    ...say(
      counts.decrees,
      (n, isOne) =>
        `The Court's list also has ${n} ${isOne ? "decree, which is" : "decrees, which are"} not counted here.`,
    ),
    ...unreadOpinionSentences(counts),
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
    ...unreadArgumentSentences(counts),
    ...say(
      unreadOpinions,
      (n, isOne) =>
        `${n} ${isOne ? "opinion" : "opinions"} could not be read, so an argument may be shown without an opinion that the Court does list.`,
    ),
  ];
}
