import type { NominationOutcome } from "../db/schema";
import { congressStartYear } from "./congresses";
import type { NominationAction } from "./nominations";

// What became of a nomination, by the Senate's codes for its actions. The rules are in
// docs/wiki/integration-nominations.md.

/** Raise it with every change that can give a stored nomination another outcome. */
export const NOMINATION_RULES_VERSION = 3;

const outcomes = new Map<string | null, NominationOutcome>([
  ["S05310", "confirmed"],
  ["S05315", "rejected"],
  ["S05330", "withdrawn"],
  ["S05335", "returned"],
]);

/**
 * Every code we have seen and know to be final or not. After any other one, an outcome may no
 * longer hold.
 */
export const knownActionCodes: ReadonlySet<string> = new Set([
  "S05110", // received
  "S05120", // referred to a committee
  "S05140", // the committee discharged
  "S05155", // reported by the committee
  "S05180", // placed on the calendar
  "S05181",
  "S05183",
  "S05187", // information received
  "S05198", // hearings before the referral
  "S05205", // motion to proceed
  "S05215", // appeal of a ruling
  "S05220", // considered
  "S05230", // sent back to the committee
  "S05235", // cloture motion presented or withdrawn
  "S05240", // cloture voted on
  "S05247", // point of order
  "S05261", // ruling of the chair
  "S05307", // agreement on the debate
  "S05310", // the four outcomes
  "S05315",
  "S05330",
  "S05335",
  "S05360", // motion to reconsider
  "S05750", // hearings held
  "S05770", // considered by the committee
  "S05890", // ordered to be reported
]);

export const noOutcome = {
  outcome: null,
  outcomeOn: null,
  outcomeVoteSession: null,
  outcomeVoteNumber: null,
};

/**
 * The session of the Senate on a day. The record names a roll call without its session, and the
 * numbers start again in each. The second begins on January 3 of the year after the first. That
 * day gives null, because the first can go on until noon.
 */
function sessionOn(congress: number, day: string): number | null {
  const change = `${congressStartYear(congress) + 1}-01-03`;
  if (day === change) return null;
  return day < change ? 1 : 2;
}

type Action = Pick<NominationAction, "actionCode" | "actedOn">;

/** The latest final action. `actions` are in the API's order, newest first, which settles a tie. */
function decidingAction<A extends Action>(actions: A[]): A | undefined {
  return actions
    .filter(({ actionCode }) => outcomes.has(actionCode))
    .toSorted((a, b) => b.actedOn.localeCompare(a.actedOn))[0];
}

/** Whether an action that we do not know came after the one that gives the outcome. */
export function hasUnknownActionAfterOutcome(actions: Action[]): boolean {
  const last = decidingAction(actions);
  if (!last) return false;
  const position = actions.indexOf(last);
  return actions.some(
    ({ actionCode, actedOn }, index) =>
      !knownActionCodes.has(actionCode ?? "") &&
      (actedOn > last.actedOn ||
        (actedOn === last.actedOn && index < position)),
  );
}

/** Whether the words of an action read like an outcome. Only for counting, never to decide. */
export function readsLikeOutcome(text: string | null): boolean {
  // A cloture motion can be withdrawn too, which ends nothing.
  return /\b(confirmed|disapproved|rejected) by the senate\b|\breturned to the president\b|\bwithdrawal of (the )?nomination\b|\bnomination (was )?(withdrawn|rejected|returned)\b/i.test(
    text ?? "",
  );
}

/** The one roll call the words name, or null without one, or with several. */
function rollCallIn(text: string | null): number | null {
  const numbers = new Set(
    Array.from(
      (text ?? "").matchAll(/Record Vote Number: (\d{1,5})\b/g),
      ([, number]) => Number(number),
    ),
  );
  const [number] = numbers;
  return numbers.size === 1 && number !== undefined ? number : null;
}

/**
 * The outcome that the latest final action gives, with the roll call it names, or nulls without
 * one. The words of an action never decide, because a later motion repeats them. `actions` are
 * in the API's order.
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
  const last = decidingAction(actions);
  const outcome = outcomes.get(last?.actionCode ?? null);
  if (!last || !outcome) return noOutcome;
  const number = rollCallIn(last.text);
  const session = number === null ? null : sessionOn(congress, last.actedOn);
  return {
    outcome,
    outcomeOn: last.actedOn,
    outcomeVoteSession: session,
    // A number without its session could be that of another vote.
    outcomeVoteNumber: session === null ? null : number,
  };
}
