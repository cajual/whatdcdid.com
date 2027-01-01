import type { NominationOutcome } from "../db/schema";
import { congressStartYear } from "./congresses";
import type { NominationAction } from "./nominations";

// What became of a nomination, by the Senate's codes for its actions. The rules are in
// docs/wiki/integration-nominations.md.

/** Raise it with every change that can give a stored nomination another outcome. */
export const NOMINATION_RULES_VERSION = 1;

const outcomes = new Map<string | null, NominationOutcome>([
  ["S05310", "confirmed"],
  ["S05315", "rejected"],
  ["S05330", "withdrawn"],
  ["S05335", "returned"],
]);

const none = {
  outcome: null,
  outcomeOn: null,
  outcomeVoteSession: null,
  outcomeVoteNumber: null,
};

/**
 * The session of the Senate on a day. The record names a roll call without its session, and the
 * numbers start again in each. The second begins on January 3 of the year after the first.
 */
function sessionOn(congress: number, day: string): number {
  return day < `${congressStartYear(congress) + 1}-01-03` ? 1 : 2;
}

/**
 * The outcome that the latest final action gives, with the roll call it names, or nulls without
 * one. The words of an action never decide, because a later motion repeats them. `actions` are
 * in the API's order, newest first, which settles two on one day.
 */
export function nominationOutcome(
  congress: number,
  actions: Pick<NominationAction, "actionCode" | "actedOn" | "text">[],
): {
  outcome: NominationOutcome | null;
  outcomeOn: string | null;
  outcomeVoteSession: number | null;
  outcomeVoteNumber: number | null;
} {
  const [last] = actions
    .filter(({ actionCode }) => outcomes.has(actionCode))
    .toSorted((a, b) => b.actedOn.localeCompare(a.actedOn));
  const outcome = outcomes.get(last?.actionCode ?? null);
  if (!last || !outcome) return none;
  const number = /Record Vote Number: (\d{1,5})\b/.exec(last.text ?? "")?.[1];
  return {
    outcome,
    outcomeOn: last.actedOn,
    outcomeVoteSession: number ? sessionOn(congress, last.actedOn) : null,
    outcomeVoteNumber: number ? Number(number) : null,
  };
}
