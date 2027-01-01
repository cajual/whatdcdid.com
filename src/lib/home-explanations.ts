import { isMotionToConcur } from "../congress/vote-rules";
import type { BillType } from "../db/schema";
import type { VoteRow } from "../queries/votes";
import { formatCount } from "./format";
import { isOnSeveral } from "./votes";

// The fixed sentences that explain a record on the home page. Ryan approved their words. Each is
// shown only where the stored fields say that it holds. docs/wiki/home-page.md has the conditions.

/** What the newest law is, when it is a joint resolution and not a bill. */
export function jointResolutionSentence(type: BillType): string | null {
  const names: Partial<Record<BillType, string>> = {
    hjres: "H.J.Res. is short for House joint resolution.",
    sjres: "S.J.Res. is short for Senate joint resolution.",
  };
  const name = names[type];
  return name ? `${name} This one became law in the same way as a bill.` : null;
}

/** Why a vote matters, or null where the record does not show which sentence applies. */
export function voteExplanation({
  kind,
  question,
  subject,
  bill,
}: Pick<VoteRow, "kind" | "question" | "subject" | "bill">): string | null {
  if (kind === "cloture") {
    return "Debate has to end before the Senate can vote on the next step.";
  }
  // Only the Senate's title says what post it is, and whether the vote is on one person.
  if (kind === "nomination" && subject && !isOnSeveral(subject)) {
    return /\bto be (an )?ambassador\b/i.test(subject)
      ? "The president nominates ambassadors, and the Senate votes on them."
      : "The president nominates people to this post, and the Senate votes on them.";
  }
  // Resolutions are left out, because some of them never go to the president.
  if (
    kind === "other" &&
    isMotionToConcur(question, subject) &&
    (bill?.type === "hr" || bill?.type === "s")
  ) {
    return "Both chambers have to agree on the same text before a bill can go to the president.";
  }
  return null;
}

/** For a vote to end debate that had more yes than no votes and still failed. */
export function thresholdSentence({
  kind,
  requirement,
  outcome,
  yeas,
  nays,
}: Pick<VoteRow, "kind" | "requirement" | "outcome" | "yeas" | "nays">):
  | string
  | null {
  return kind === "cloture" &&
    requirement === "3/5" &&
    outcome === "failed" &&
    yeas > nays
    ? `This vote to end debate needed three fifths of all senators, so it failed with ${formatCount(yeas)} yes votes.`
    : null;
}

/** Null for a year with a surplus. */
export function deficitSentence(deficit: bigint): string | null {
  return deficit > 0n
    ? "A deficit is what the government paid out beyond what it took in."
    : null;
}
