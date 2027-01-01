import { docketOf, type Filer, isApplication } from "./docket";
import {
  justices,
  PER_CURIAM,
  ROSTER_CHECKED_THROUGH,
  sittingOn,
} from "./justices";

// What the site reads from the docket's entry on a decision. Every sentence has to be one these
// rules know, word for word: an entry with any other wording gives null, never a guess. The
// rules are listed in docs/wiki/integration-supreme-court.md.

/**
 * Raise it when a rule or the roster of justices changes, so that the next run reads the stored
 * entries again.
 */
export const JUDGMENT_RULES_VERSION = 3;

export type Result =
  "affirmed" | "reversed" | "vacated" | "dismissed" | "mixed";
export type Side = "petitioner" | "respondent" | "appellant" | "appellee";
export type Position =
  | "majority"
  | "concurred-in-judgment"
  | "in-part"
  | "dissented"
  | "did-not-take-part";

export type RefusalCode =
  | "application"
  | "unsigned"
  | "judgment-unread"
  | "unrecognised-sentence"
  | "unrecognised-clause"
  | "unknown-name"
  | "author-mismatch"
  | "roster-not-checked"
  | "roster-too-large"
  | "not-sitting"
  /** A justice is named only as joining a part of a separate opinion. */
  | "partial-join"
  | "unplaced"
  | "placed-twice"
  | "dissenters-not-fewer";

export interface JusticePosition {
  justiceCode: string;
  position: Position;
  isAuthor: boolean;
}

export interface Judgment {
  result: Result | null;
  isRemanded: boolean | null;
  prevailingParty: Side | null;
  /** Every justice on the Court that day, or null if one of them could not be placed. */
  positions: JusticePosition[] | null;
  /** Why `positions` is null. It can quote the entry, so it does not go into a run's summary. */
  refusal: string | null;
  /** The same as a fixed code, for the summary. */
  refusalCode: RefusalCode | null;
  /**
   * The justices who voted for the judgment: those who joined the opinion of the Court and those
   * who concurred in the judgment. It is not the number who joined the opinion.
   */
  majorityCount: number | null;
  /** The justices who dissented. */
  dissentCount: number | null;
}

/**
 * The stored counts under names that say what they count, for pages. Say "7 voted for the
 * judgment" and not "a majority of 7". Null if the split is not known or not a simple one.
 */
export function judgmentVotes({
  majorityCount,
  dissentCount,
}: Pick<Judgment, "majorityCount" | "dissentCount">): {
  forJudgment: number;
  against: number;
} | null {
  return majorityCount === null || dissentCount === null
    ? null
    : { forJudgment: majorityCount, against: dissentCount };
}

/**
 * Whether the entry points to another case than its own, whose result it may not give: "VIDED"
 * is the docket's word for "see the other docket". A page then has to name the docket number
 * beside the result. It is also true of an entry that gives only its own number.
 */
export const namesOtherCases = (entryText: string): boolean =>
  /\bVIDED\b|\bNos?\. \d\d(?:-|A)\d+\b/.test(entryText);

export interface JudgedCase {
  docketNumber: string;
  decidedOn: string;
  authorCode: string;
  filer: Filer | null;
}

/** Why an entry for "a unanimous Court" places nobody after `ROSTER_CHECKED_THROUGH`. */
export const ROSTER_NOT_CHECKED = "the roster was not checked for that day";

/** An entry, or a part of one, that the rules do not know. */
class Refusal extends Error {
  constructor(
    readonly code: RefusalCode,
    message: string,
  ) {
    super(message);
  }
}

// What can follow "REMANDED". The opinion can be written with a capital.
const further =
  " for further proceedings (?:not inconsistent|consistent) with the opinion of the Court";
const orders = " with instructions to dismiss for lack of jurisdiction";
const verb = "(?:affirmed|reversed|vacated)";
// "Judgment REVERSED", "Adjudged to be AFFIRMED", "Judgment in No. 25-250 is AFFIRMED", or
// "No. 25-567, adjudged to be affirmed", and what was done to it, whole or in parts. The case
// number, if any, is in one of the first two groups.
const clause = new RegExp(
  `(?:(?:the )?judgment(?: in No\\. (\\d\\d-\\d+))?(?: is)?|(?:No\\. (\\d\\d-\\d+), )?adjudged to be) (${verb}(?: in part(?:(?:, and|,| and) ${verb} in part)*)?)(,? and case remanded(?:${further}|(${orders}))?)?(?:\\. |; |\\.$)`,
  "iy",
);
const dismissal = /^Writ of certiorari DISMISSED as improvidently granted\. /;
/** What has to follow the judgment, so that no part of it is left out. */
const opinionStart =
  /^(?:[A-Z][a-z]+, (?:C\. )?J\., (?:delivered|announced) the |Opinion per curiam\.|Justice [A-Z][a-z]+ )/;
/** A word about a judgment after the last one that was read, which could change what it means. */
const moreResults = /\b(?:affirm|revers|vacat|dismiss|remand)/i;

interface Disposition {
  result: Result;
  isRemanded: boolean;
  /** Whether one result holds for the whole case and nothing else was ordered. */
  isPlain: boolean;
  /** The entry from the opinion on. */
  rest: string;
}

function readDisposition(
  entry: string,
  docketNumber: string,
): Disposition | null {
  const dismissed = dismissal.exec(entry)?.[0];
  let at = dismissed?.length ?? 0;
  const clauses: RegExpExecArray[] = [];
  if (!dismissed) {
    const granted = "Petition GRANTED. ";
    if (entry.startsWith(granted)) at = granted.length;
    while (true) {
      clause.lastIndex = at;
      const found = clause.exec(entry);
      if (!found) break;
      clauses.push(found);
      at = clause.lastIndex;
    }
  }
  const rest = entry.slice(at);
  if (!opinionStart.test(rest) || moreResults.test(rest)) return null;
  if (dismissed) {
    return { result: "dismissed", isRemanded: false, isPlain: false, rest };
  }
  const [first, ...others] = clauses;
  // None of them may be about the opinion's own case. One without a number is.
  const isOwn = ([, numbered, listed]: RegExpExecArray) =>
    (numbered ?? listed ?? docketOf(docketNumber)) === docketOf(docketNumber);
  if (!first || !clauses.some(isOwn)) return null;
  const done = (first[3] ?? "").toLowerCase();
  // Several cases with one result, all sent back or none, have that result. "Mixed" would say
  // that the results differ.
  const isSame = (found: RegExpExecArray) =>
    (found[3] ?? "").toLowerCase() === done &&
    (found[4] !== undefined) === (first[4] !== undefined) &&
    found[5] === first[5];
  const isWhole = !done.includes("in part") && others.every(isSame);
  return {
    result: isWhole ? (done as Result) : "mixed",
    isRemanded: clauses.some((found) => found[4] !== undefined),
    // No winner is named for several cases: the side that brought one can have been brought to
    // the Court in the next.
    isPlain: isWhole && others.length === 0 && first[5] === undefined,
    rest,
  };
}

const opponents = { petitioner: "respondent", appellant: "appellee" } as const;

function findPrevailing(
  { result, isPlain }: Disposition,
  filer: Filer | null,
): Side | null {
  // A vacated judgment sends the question back, which need not favour who asked for the review.
  if (!isPlain || !filer || result === "vacated") return null;
  return result === "affirmed" ? opponents[filer] : filer;
}

const codes = new Map([...justices].map(([code, { name }]) => [name, code]));

/** The codes of justices written as "Roberts, CJ, and Thomas, Alito, and Barrett, JJ". */
function readNames(text: string): string[] {
  const found: string[] = [];
  // Those whose title comes after them.
  let untitled: string[] = [];
  for (const word of text.split(/,? /)) {
    const code = codes.get(word);
    if (code) untitled.push(code);
    else if (word === "J" || word === "JJ" || word === "CJ") {
      const isChief = word === "CJ";
      if (
        (word === "JJ" ? untitled.length < 2 : untitled.length !== 1) ||
        untitled.some(
          (code) => (justices.get(code)?.title === "Chief Justice") !== isChief,
        )
      ) {
        throw new Refusal("unrecognised-clause", `names "${text}"`);
      }
      found.push(...untitled);
      untitled = [];
    } else if (word !== "and") {
      // A word in small letters is not a name, so the sentence has another form.
      throw new Refusal(
        /^[a-z]/.test(word) ? "unrecognised-sentence" : "unknown-name",
        `names "${text}"`,
      );
    }
  }
  if (
    found.length === 0 ||
    untitled.length > 0 ||
    new Set(found).size !== found.length
  ) {
    throw new Refusal("unrecognised-clause", `names "${text}"`);
  }
  return found;
}

const partWord =
  /^(?:the|introduction|and|Parts?|n|nn|\d+|[IVX]+(?:[–-][A-Z\d]+)*)$/;

/** Who joined an opinion, from "Kagan and Jackson, JJ, joined as to Part I". */
function readJoined(text: string): { codes: string[]; isWhole: boolean } {
  const [names = "", extent, ...more] = text.split(", joined");
  if (extent === undefined || more.length > 0) {
    throw new Refusal("unrecognised-clause", `clause "${text}"`);
  }
  if (extent !== "") {
    const [lead = ""] =
      /^ (?:as to all but|except as to|except for|as to) /.exec(extent) ?? [];
    const parts = extent.slice(lead.length).split(/,? /);
    if (!lead || !parts.every((word) => partWord.test(word))) {
      throw new Refusal("unrecognised-clause", `clause "${text}"`);
    }
  }
  return { codes: readNames(names), isWhole: extent === "" };
}

/** Where a separate opinion puts its author and who joined it. */
const separate = new Map<string, Position>([
  ["concurring opinion", "majority"],
  ["opinion concurring in the judgment", "concurred-in-judgment"],
  ["opinion concurring in part and concurring in the judgment", "in-part"],
  ["opinion concurring in part and dissenting in part", "in-part"],
  [
    "opinion concurring in the judgment in part and dissenting in part",
    "in-part",
  ],
  ["opinion concurring in the judgment and dissenting in part", "in-part"],
  ["dissenting opinion", "dissented"],
]);

/** The sentences, with the full stops of titles and numbers left out. */
function splitSentences(text: string): string[] {
  if (!text.endsWith("."))
    throw new Refusal("unrecognised-sentence", "the entry does not end");
  return text
    .slice(0, -1)
    .replace(/\bC\. J\./g, "CJ")
    .replace(/\b(JJ?|Nos?|nn?)\./g, "$1")
    .split(". ");
}

function readPositions(
  text: string,
  { decidedOn, authorCode }: JudgedCase,
): JusticePosition[] {
  // Its entry names only justices who wrote or disagreed, and silence is not a vote.
  if (authorCode === PER_CURIAM) throw new Refusal("unsigned", "unsigned");
  const sitting = sittingOn(decidedOn);
  if (sitting.length > 9)
    throw new Refusal("roster-too-large", "more than nine justices");
  const placed = new Map<string, Position>();
  const place = (codes: string[], position: Position) => {
    for (const code of codes) {
      if ((placed.get(code) ?? position) !== position) {
        throw new Refusal(
          "placed-twice",
          `${justices.get(code)?.name} placed twice`,
        );
      }
      placed.set(code, position);
    }
  };
  // What says nothing new about a justice, but has to fit where the rest of the entry puts them.
  const fitting: { codes: string[]; position: Position }[] = [];
  let author: string | undefined;
  let isUnanimous = false;

  for (const sentence of splitSentences(text)) {
    if (
      sentence === "VIDED" ||
      /^\(Opinion also for No \d\d-\d+\)$/.test(sentence)
    ) {
      continue;
    }
    const [head = "", ...clauses] = sentence.split(/,? (?:and )?in which /);
    const joined = clauses.map(readJoined);
    const [, names = "", what = ""] =
      /^([^()]{1,200}?),? ((?:delivered|filed|took) .*)$/.exec(head) ?? [];
    if (!what)
      throw new Refusal("unrecognised-sentence", `sentence "${sentence}"`);
    const subjects = readNames(names);

    if (what.startsWith("delivered ")) {
      const [by, ...others] = subjects;
      if (author || !by || others.length > 0) {
        throw new Refusal("unrecognised-sentence", "more than one author");
      }
      author = by;
      place([by], "majority");
      if (
        what === "delivered the opinion for a unanimous Court" &&
        !joined[0]
      ) {
        isUnanimous = true;
      } else if (what !== "delivered the opinion of the Court") {
        throw new Refusal("unrecognised-sentence", `sentence "${sentence}"`);
      }
      for (const { codes, isWhole } of joined) {
        place(codes, isWhole ? "majority" : "in-part");
      }
    } else if (
      /^took no part in the (?:consideration or )?decision of (?:the|this|these) cases?$/.test(
        what,
      ) &&
      joined.length === 0
    ) {
      place(subjects, "did-not-take-part");
    } else {
      const kind = what
        .replace(/^filed (?:an? )?/, "")
        .replace(/\bopinions\b/, "opinion");
      const position = separate.get(kind);
      // Of two opinions in one sentence it is not certain which one was joined.
      if (!position || (joined.length > 0 && subjects.length > 1)) {
        throw new Refusal("unrecognised-sentence", `sentence "${sentence}"`);
      }
      const isConcurrence = position === "majority";
      const claims = [{ codes: subjects, isWhole: true }, ...joined];
      for (const { codes, isWhole } of claims) {
        if (isWhole && !isConcurrence) place(codes, position);
        else fitting.push({ codes, position });
      }
    }
  }

  if (!author) throw new Refusal("unrecognised-sentence", "no author");
  if (author !== authorCode)
    throw new Refusal("author-mismatch", "another author than the list");
  if (isUnanimous) {
    if (decidedOn > ROSTER_CHECKED_THROUGH) {
      throw new Refusal("roster-not-checked", ROSTER_NOT_CHECKED);
    }
    place(
      sitting.filter((code) => placed.get(code) !== "did-not-take-part"),
      "majority",
    );
  }
  const names = (codes: string[]) =>
    codes.map((code) => justices.get(code)?.name).join(", ");
  const unplaced = sitting.filter((code) => !placed.has(code));
  if (unplaced.length > 0) {
    const isNamed = (code: string) =>
      fitting.some(({ codes }) => codes.includes(code));
    throw new Refusal(
      unplaced.every(isNamed) ? "partial-join" : "unplaced",
      `no place for ${names(unplaced)}`,
    );
  }
  if (placed.size > sitting.length)
    throw new Refusal("not-sitting", "a justice not sitting");
  for (const { codes, position } of fitting) {
    const others = codes.filter((code) => {
      const own = placed.get(code);
      return own !== position && own !== "in-part";
    });
    if (others.length > 0)
      throw new Refusal("placed-twice", `${names(others)} placed twice`);
  }
  // Such an opinion would not be the Court's, so a name was read wrongly or is missing.
  const at = [...placed.values()];
  const dissenters = at.filter((position) => position === "dissented").length;
  const absent = at.filter((position) => position === "did-not-take-part");
  if (dissenters >= at.length - dissenters - absent.length) {
    throw new Refusal("dissenters-not-fewer", "the dissenters are not fewer");
  }
  return [...placed].map(([justiceCode, position]) => ({
    justiceCode,
    position,
    isAuthor: justiceCode === author,
  }));
}

/** The justices who voted for the judgment and those who dissented, or null if one agreed only in part. */
function countSides(positions: JusticePosition[] | null) {
  const count = (...of: Position[]) =>
    positions?.filter(({ position }) => of.includes(position)).length ?? 0;
  return positions && count("in-part") === 0
    ? {
        majorityCount: count("majority", "concurred-in-judgment"),
        dissentCount: count("dissented"),
      }
    : { majorityCount: null, dissentCount: null };
}

/** What the entry says about the judgment and about where each justice stood. */
export function readJudgment(entry: string, judged: JudgedCase): Judgment {
  // An application asks for an order and not for a judgment, so no result fits one.
  const disposition = isApplication(judged.docketNumber)
    ? null
    : readDisposition(entry, judged.docketNumber);
  let positions: JusticePosition[] | null = null;
  let refusal: Refusal | null = null;
  try {
    if (!disposition) {
      throw isApplication(judged.docketNumber)
        ? new Refusal("application", "an application")
        : new Refusal("judgment-unread", "the judgment cannot be read");
    }
    positions = readPositions(disposition.rest, judged);
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    refusal = error;
  }
  return {
    result: disposition?.result ?? null,
    isRemanded: disposition?.isRemanded ?? null,
    prevailingParty: disposition && findPrevailing(disposition, judged.filer),
    positions,
    refusal: refusal?.message ?? null,
    refusalCode: refusal?.code ?? null,
    ...countSides(positions),
  };
}
