import type {
  Chamber,
  VoteKind,
  VoteOutcome,
  VotePosition,
} from "../db/schema";

// The rules are described in docs/wiki/data-model.md, under "Roll-call votes". They match
// only the words of the question and the result. Unfamiliar wording gives "other" or null,
// and an unfamiliar cast rejects its vote.

/** Raise this with every change that can give a stored vote another kind or outcome. */
export const VOTE_RULES_VERSION = 2;

/** A vote whose record holds something the rules cannot store. Only that vote is skipped. */
export class VoteError extends Error {
  override name = "VoteError";
}

const casts = new Map<string, VotePosition>([
  ["Yea", "yea"],
  ["Aye", "yea"],
  ["Guilty", "yea"],
  ["Nay", "nay"],
  ["No", "nay"],
  ["Not Guilty", "nay"],
  ["Present", "present"],
  // Of a senator who would have voted, but pairs with an absent one on the other side.
  ["Present, Giving Live Pair", "present"],
  ["Not Voting", "not-voting"],
]);

/** Whether members named a candidate, as for the Speaker, instead of voting yea or nay. */
export function isElection(question: string): boolean {
  return /^Election of\b/i.test(question);
}

/** For an election: every word but these two is what a member named. */
export function electionCastOf(text: string): VotePosition {
  return text === "Present" || text === "Not Voting" ? castOf(text) : "other";
}

/**
 * For any other vote. Throws for a word that is not in the table, so that no position is left
 * out of a total.
 */
export function castOf(text: string): VotePosition {
  const cast = casts.get(text);
  if (cast === undefined) {
    throw new VoteError(`unknown cast ${JSON.stringify(text)}`);
  }
  return cast;
}

const passed = "(passed|agreed to|confirmed|overridden|sustained|well taken)";
const passedWords = new RegExp(`\\b${passed}\\b`, "i");
// Tested first, because "not agreed to" also holds the words of the opposite outcome.
const failedWords = new RegExp(
  `\\b(rejected|failed|defeated|veto sustained|not\\s+${passed})\\b`,
  "i",
);

export function voteOutcome(resultText: string): VoteOutcome | null {
  if (failedWords.test(resultText)) return "failed";
  return passedWords.test(resultText) ? "passed" : null;
}

const passageQuestions =
  /^On (Passage|(Agreeing to )?the (Resolution|Conference Report)|the (Joint|Concurrent) Resolution|Motion to Suspend the Rules and (Pass|Agree))\b/i;

/**
 * Whether the vote is on accepting the other chamber's text. The Senate's question can be no more
 * than "On the Motion", and then only the start of the title says which motion it was. Further on,
 * a title can name a motion to concur that another motion is about.
 */
export function isMotionToConcur(
  question: string,
  subject: string | null | undefined,
): boolean {
  return (
    /\bconcur(ring)?\b|\bagree(ing)? to the (senate|house) amendments?\b/i.test(
      question,
    ) ||
    (question === "On the Motion" && /^Motion to Concur\b/i.test(subject ?? ""))
  );
}

/** What a vote decided, from the words of its question. The first rule that matches wins. */
export function voteKind({
  chamber,
  question,
  subject,
  voteType,
  hasAmendment,
  subjectIsNomination,
}: {
  chamber: Chamber;
  question: string;
  /** The Senate's title for the vote. Null for the House, which gives none. */
  subject: string | null;
  /** The House's type of vote. Only "Quorum" matters. Null for the Senate, which has none. */
  voteType: string | null;
  hasAmendment: boolean;
  subjectIsNomination: boolean;
}): VoteKind {
  // The question does not tell: it can be "Call of the House" or "Call By States".
  if (chamber === "house" && voteType === "Quorum") return "quorum";
  if (isElection(question)) return "election";
  // The House's question on a veto does not use the word. A motion to refer or table a veto
  // message does, and overrides nothing.
  if (
    /\boverriding the veto\b|\bobjections of the president\b/i.test(question)
  ) {
    return "veto-override";
  }
  // Before nominations, because most of the Senate's cloture votes are on one.
  if (/\bcloture\b/i.test(question)) return "cloture";
  // Accepting the other chamber's text is neither procedure nor a vote on an amendment, also
  // when it is done under suspension of the rules.
  if (isMotionToConcur(question, subject)) return "other";
  if (/^On (Agreeing to )?the Amendments?\b/i.test(question)) {
    return "amendment";
  }
  if (passageQuestions.test(question)) return "passage";
  // Before the two rules below: agreeing to table an amendment does not adopt it.
  if (
    /^On Consideration of\b|\b(motion|previous question|point of order|decision of the chair|appeal|journal)\b/i.test(
      question,
    )
  ) {
    return "procedural";
  }
  if (subjectIsNomination) return "nomination";
  if (hasAmendment || /\bamendments?\b/i.test(question)) return "amendment";
  return "other";
}
