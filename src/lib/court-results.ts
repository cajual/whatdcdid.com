import type { OpinionRow } from "../queries/courts";
import { isApplication } from "../supreme-court/docket";
import { docketsOf } from "../supreme-court/dockets";
import {
  judgmentVotes,
  namesOtherCases,
  type Result,
  type Side,
} from "../supreme-court/judgment";
import { justices } from "../supreme-court/justices";
import { isSigned, type Position, positionWords } from "./courts";
import { formatCount } from "./format";

// The fixed words for what the Court's docket says about an opinion. Each one claims only what
// the stored record does: docs/wiki/courts-page.md has the reasons.

type Judged = Pick<
  OpinionRow,
  "docketNumber" | "caseName" | "authorCode" | "judgment" | "positions"
>;

/** Each result in a word, and in plain language for the chart of the term. */
export const resultWords: Record<Result, { word: string; meaning: string }> = {
  affirmed: {
    word: "Affirmed",
    meaning: "The Court left the judgment of the court below in place.",
  },
  reversed: {
    word: "Reversed",
    meaning: "The Court overturned the judgment of the court below.",
  },
  vacated: {
    word: "Vacated",
    meaning:
      "The Court set aside the judgment of the court below, so that it no longer has effect. This does not by itself say which side is right.",
  },
  dismissed: {
    word: "Dismissed",
    meaning:
      "The Court ended its review without ruling on the judgment of the court below, which stays in place.",
  },
  mixed: {
    word: "Mixed result",
    meaning:
      "The Court's result was for only part of a judgment, or it gave different results for parts of a judgment or for several cases.",
  },
};

export function resultLine(result: Result, isRemanded: boolean | null): string {
  const { word } = resultWords[result];
  if (!isRemanded) return word;
  // It can hold for only one of several cases, or for a part of the only one.
  return result === "mixed"
    ? `${word}, with at least part sent back to the court below`
    : `${word}, and sent back to the court below`;
}

/** Why an opinion has no result on the page, or null if it has one. */
export function resultGap({ judgment, docketNumber }: Judged): string | null {
  if (!judgment) {
    return "This site has no reading of the Court's docket entry for this opinion yet, so it shows no result and no votes.";
  }
  if (judgment.result) return null;
  return isApplication(docketNumber)
    ? "An application asks for an order and not for a judgment, so this opinion has no result such as “affirmed” or “reversed”."
    : "This site could not read the result in the Court's docket entry.";
}

const sides: Record<Side, { isFirst: boolean; meaning: string }> = {
  petitioner: {
    isFirst: true,
    meaning: "the side that asked it to review the case",
  },
  respondent: {
    isFirst: false,
    meaning: "the side opposite the one that asked it to review the case",
  },
  appellant: { isFirst: true, meaning: "the side that appealed to it" },
  appellee: {
    isFirst: false,
    meaning: "the side opposite the one that appealed to it",
  },
};

const noSide: Record<Result, string> = {
  affirmed:
    "This site names no winner here, because its rules cannot settle from the docket entry which side this result favors.",
  reversed:
    "This site names no winner here, because its rules cannot settle from the docket entry which side this result favors.",
  vacated:
    "This site names no winner, because setting a judgment aside does not by itself say which side is right.",
  dismissed:
    "The Court did not decide this for either side, because it ended its review without ruling on the judgment.",
  mixed:
    "This site names no winner, because no single result covers everything the Court decided here.",
};

/** Who won, or why the site names nobody. Null without a result. */
export function prevailing({
  judgment,
  caseName,
}: Judged): { name: string | null; sentence: string } | null {
  if (!judgment?.result) return null;
  const party = judgment.prevailingParty;
  if (!party) return { name: null, sentence: noSide[judgment.result] };
  const { isFirst, meaning } = sides[party];
  // The Court's name of a case has the side that brought it there first.
  const [first, second, ...more] = caseName.split(" v. ");
  const isPair = second !== undefined && more.length === 0;
  return {
    name: (isPair && (isFirst ? first : second)) || null,
    sentence: `The Court ruled for the ${party}, ${meaning}.`,
  };
}

/** The docket number an entry belongs to, if it points to another case than its own. */
const ownDocket = (docketNumber: string, entryText: string): string | null =>
  namesOtherCases(entryText)
    ? (docketsOf(docketNumber)[0] ?? docketNumber)
    : null;

export function otherCasesSentence({
  judgment,
  docketNumber,
}: Judged): string | null {
  const docket =
    judgment?.result && ownDocket(docketNumber, judgment.entryText);
  if (!docket) return null;
  return judgment.result === "mixed"
    ? `This is from the docket of No. ${docket}, whose entry can cover several cases decided together.`
    : `This is from the docket of No. ${docket}. The result of another case decided with it can be different.`;
}

/** The result for a list of opinions, or null without one. */
export function resultWord({
  judgment,
  docketNumber,
}: {
  docketNumber: string;
  judgment: { result: Result | null; entryText: string } | null;
}): string | null {
  if (!judgment?.result) return null;
  const { word } = resultWords[judgment.result];
  // A mixed result can be of several cases together and not of the one with this number.
  const docket =
    judgment.result === "mixed"
      ? null
      : ownDocket(docketNumber, judgment.entryText);
  return docket ? `${word} in No. ${docket}` : word;
}

export function splitSentence(
  counts: Parameters<typeof judgmentVotes>[0],
): string | null {
  const votes = judgmentVotes(counts);
  return (
    votes &&
    `${votes.forJudgment} justices voted for the judgment and ${votes.against || "none"} against it.`
  );
}

/** What a position means, for the key. */
export const positionMeanings: Record<Position, string> = {
  majority: "Joined the whole of the Court's opinion, or wrote it.",
  "concurred-in-judgment":
    "Agreed with the outcome but did not join the Court's opinion.",
  "in-part": "Agreed with only part of the Court's opinion or of the outcome.",
  dissented: "Disagreed with the outcome.",
  "did-not-take-part": "Took no part in deciding the case.",
};

const seniority = [...justices.keys()];

/** The justices at each position, the Chief Justice first and then by the time served. */
export const lineup = (
  positions: OpinionRow["positions"],
): { position: Position; codes: string[] }[] =>
  (Object.keys(positionWords) as Position[]).flatMap((position) => {
    const codes = positions
      .filter((each) => each.position === position)
      .map(({ justiceCode }) => justiceCode)
      .toSorted((a, b) => seniority.indexOf(a) - seniority.indexOf(b));
    return codes.length > 0 ? { position, codes } : [];
  });

/** Why an opinion has no positions on the page, or null if that is said already. */
export function lineupGap({
  judgment,
  positions,
  authorCode,
  docketNumber,
}: Judged): string | null {
  if (!judgment || positions.length > 0) return null;
  if (!isSigned(authorCode)) {
    return "The docket does not say where every justice stood on an unsigned opinion.";
  }
  return isApplication(docketNumber)
    ? "This site does not show where the justices stood on an application."
    : "This site could not read from the docket where every justice stood.";
}

type Counted = {
  docketNumber: string;
  judgment: Pick<
    NonNullable<OpinionRow["judgment"]>,
    "result" | "isRemanded" | "majorityCount" | "dissentCount"
  > | null;
};

/** How many opinions of a term had each result, and how many have none. */
export function resultCounts(opinions: Counted[]) {
  const read = opinions.filter(({ judgment }) => judgment?.result);
  const applications = opinions.filter(
    ({ judgment, docketNumber }) =>
      !judgment?.result && isApplication(docketNumber),
  ).length;
  return {
    read: read.length,
    rows: (Object.keys(resultWords) as Result[]).map((result) => ({
      result,
      count: read.filter(({ judgment }) => judgment?.result === result).length,
    })),
    sentBack: read.filter(({ judgment }) => judgment?.isRemanded).length,
    applications,
    unread: opinions.length - read.length - applications,
  };
}

/** How many opinions of a term had each split, the most agreement first. */
export function splitCounts(opinions: Counted[]) {
  const splits = opinions.flatMap(
    ({ judgment }) => (judgment && judgmentVotes(judgment)) ?? [],
  );
  const bySplit = Map.groupBy(
    splits,
    ({ forJudgment, against }) => `${forJudgment} to ${against}`,
  );
  return {
    read: splits.length,
    rows: [...bySplit.values()]
      .flatMap((same) => (same[0] ? { ...same[0], count: same.length } : []))
      .toSorted(
        (a, b) => a.against - b.against || b.forJudgment - a.forJudgment,
      ),
  };
}

/** Which opinions the splits are counted from. The Court can list more than the site has. */
export function splitsSentence(read: number, stored: number): string {
  return read === 1
    ? `This is the 1 opinion with a count of the votes, of ${formatCount(stored)} on this site.`
    : `These are the ${formatCount(read)} opinions with a count of the votes, of ${formatCount(stored)} on this site.`;
}

/** Said where a term has opinions that the splits leave out. */
export const splitsLeaveOut =
  "The other opinions can differ from these, so this does not describe the whole term.";
