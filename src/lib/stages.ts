import {
  type BillStage,
  type BillType,
  billStages,
  type Chamber,
} from "../db/schema";
import { billLabel } from "./format";

// The wording rules are in docs/wiki/page-words.md.

/**
 * What a page calls a bill's stage: the stored stage, or
 * - `not-loaded`: the bill was only listed, and its detail has not been fetched;
 * - `no-actions`: Congress.gov records no action, as for a reserved bill number;
 * - `none`: the actions do not settle a stage.
 */
export type DisplayStage = BillStage | "none" | "not-loaded" | "no-actions";

export function displayStage(bill: {
  stage: BillStage | null;
  detailVersion: string | null;
  latestActionDate: string | null;
}): DisplayStage {
  if (bill.detailVersion === null) return "not-loaded";
  if (bill.latestActionDate === null) return "no-actions";
  return bill.stage ?? "none";
}

/**
 * The stage for a bill's own page. A reserved number that has been used since its last full
 * load has a latest action from the bill list but no stored actions. Its stored stage then
 * says that it was introduced, although nothing was when it was loaded.
 */
export function stageAtLastLoad(bill: {
  displayStage: DisplayStage;
  pending: boolean;
  actions: readonly unknown[];
}): DisplayStage {
  const { displayStage, pending, actions } = bill;
  const loaded = displayStage !== "not-loaded";
  return loaded && pending && actions.length === 0
    ? "no-actions"
    : displayStage;
}

/**
 * What a page adds to the stage of a loaded bill with an update waiting. The bill list
 * updates the latest action at once, but the stage waits for the full load, so until then
 * the two can disagree.
 */
export function stageAsOf(bill: {
  displayStage: DisplayStage;
  pending: boolean;
}): string | undefined {
  return bill.pending && bill.displayStage !== "not-loaded"
    ? "as of the last full load"
    : undefined;
}

const stageLabels: Record<DisplayStage, string> = {
  introduced: "Introduced",
  "in-committee": "In committee",
  "passed-house": "Passed the House",
  "passed-senate": "Passed the Senate",
  "failed-house": "Failed a House vote",
  "failed-senate": "Failed a Senate vote",
  "chambers-disagree": "House and Senate versions differ",
  "passed-both": "Passed the House and the Senate",
  "to-president": "Sent to the president",
  law: "Became law",
  vetoed: "Vetoed",
  "veto-overridden": "Became law over a veto",
  "pocket-vetoed": "Pocket vetoed",
  "sent-to-states": "Passed by Congress as a proposed amendment",
  "agreed-to": "Agreed to",
  died: "Unfinished when the Congress ended",
  none: "No stage determined",
  "not-loaded": "Waiting to be loaded",
  "no-actions": "No actions recorded",
};

/**
 * The label for a bill's stage. With a type, it uses the verb for that type, as the
 * sentence from `whatHappened` does: the chambers agree to a concurrent resolution. Leave
 * the type out where one label covers bills of every type, as in the stage chart and filter.
 */
export function stageLabel(stage: DisplayStage, type?: BillType): string {
  if (type !== undefined && isConcurrent(type)) {
    if (stage === "passed-house") return "Agreed to by the House";
    if (stage === "passed-senate") return "Agreed to by the Senate";
  }
  return stageLabels[stage];
}

/** What a page calls a bill that is at no stage, in the order a page lists them. */
export const withoutStage: readonly DisplayStage[] = [
  "none",
  "no-actions",
  "not-loaded",
];

/** Every value of `DisplayStage`: the stages along a bill's path, then the others. */
export const displayStages: readonly DisplayStage[] = [
  ...billStages,
  ...withoutStage,
];

const chamberNames: Record<Chamber, string> = {
  house: "House",
  senate: "Senate",
};

/** The chamber a measure starts in, then the other one. */
function chambersInOrder(type: BillType): [Chamber, Chamber] {
  return type.startsWith("h") ? ["house", "senate"] : ["senate", "house"];
}

function isSimple(type: BillType): boolean {
  return type === "hres" || type === "sres";
}

function isConcurrent(type: BillType): boolean {
  return type === "hconres" || type === "sconres";
}

export interface StageStep {
  label: string;
  state: "done" | "current" | "todo" | "ended";
}

const endings: DisplayStage[] = [
  "failed-house",
  "failed-senate",
  "vetoed",
  "pocket-vetoed",
];

/**
 * The steps of the stage tracker. The current one is the last step the record shows the
 * measure reached. A step before it can still be to come, when the chamber a measure
 * started in has taken back its passage. Empty when the stage does not say how far the
 * measure got, or is not on its path.
 */
export function stageSteps(
  kind: { type: BillType; isAmendment: boolean },
  stage: DisplayStage,
): StageStep[] {
  const { type } = kind;
  const [first, second] = chambersInOrder(type);
  const firstStep = chamberNames[first];
  const secondStep = chamberNames[second];
  // A law number outranks the title that reads as an amendment, as in deriveStage.
  const isAmendment =
    kind.isAmendment && stage !== "law" && stage !== "veto-overridden";

  const steps = ["Introduced", "Committee", firstStep];
  const reached = new Map<DisplayStage, string>([
    ["introduced", "Introduced"],
    ["in-committee", "Committee"],
    [`failed-${first}`, firstStep],
  ]);
  if (isSimple(type)) {
    reached.set("agreed-to", firstStep);
  } else {
    steps.push(secondStep);
    reached
      .set(`passed-${first}`, firstStep)
      .set(`passed-${second}`, secondStep)
      .set(`failed-${second}`, secondStep)
      .set("chambers-disagree", secondStep);
    if (isConcurrent(type)) {
      reached.set("agreed-to", secondStep);
    } else if (isAmendment) {
      steps.push("States");
      // The stage comes from the two chambers' votes, so the states are still to come.
      reached.set("sent-to-states", secondStep);
    } else {
      steps.push("President", "Law");
      reached
        .set("passed-both", secondStep)
        .set("to-president", "President")
        .set("vetoed", "President")
        .set("pocket-vetoed", "President")
        .set("law", "Law")
        .set("veto-overridden", "Law");
    }
  }

  const step = reached.get(stage);
  if (step === undefined) return [];
  // Some measures are voted on without going to a committee, and a later stage does not
  // say whether this one did.
  const shown =
    stage === "introduced" || stage === "in-committee"
      ? steps
      : steps.filter((label) => label !== "Committee");
  const position = shown.indexOf(step);
  return shown.map((label, index) => {
    // Only the second chamber's passage stands, because the first took its own back.
    if (label === firstStep && stage === `passed-${second}`) {
      return { label, state: "todo" };
    }
    if (index < position) return { label, state: "done" };
    if (index > position) return { label, state: "todo" };
    return { label, state: endings.includes(stage) ? "ended" : "current" };
  });
}

/**
 * One sentence on what the record shows, or null when it shows no stage. It has no date,
 * because the latest action, the one dated event a bill's row holds, is often another event.
 */
export function whatHappened(
  bill: { type: BillType; number: number },
  stage: DisplayStage,
): string | null {
  const { type } = bill;
  const label = billLabel(type, bill.number);
  const chamber = `the ${chamberNames[chambersInOrder(type)[0]]}`;
  // The chambers pass a joint resolution, as they do a bill.
  const passed = isSimple(type) || isConcurrent(type) ? "agreed to" : "passed";

  switch (stage) {
    case "introduced":
      return `${label} was introduced in ${chamber}.`;
    case "in-committee":
      return `${label} is in committee.`;
    case "passed-house":
      return `The House ${passed} ${label}.`;
    case "passed-senate":
      return `The Senate ${passed} ${label}.`;
    // Not "voted against": a vote that needs two-thirds can fail with a majority in favour.
    case "failed-house":
      return `${label} failed a vote in the House.`;
    case "failed-senate":
      return `${label} failed a vote in the Senate.`;
    case "chambers-disagree":
      return `The House and the Senate ${passed} different versions of ${label}.`;
    case "passed-both":
      return `The House and the Senate ${passed} the same version of ${label}.`;
    case "to-president":
      return `Congress sent ${label} to the president.`;
    case "law":
      return `${label} became law.`;
    case "vetoed":
      return `The president vetoed ${label}.`;
    case "veto-overridden":
      return `${label} became law after the House and the Senate voted to override the president's veto.`;
    case "pocket-vetoed":
      return `The president pocket vetoed ${label}.`;
    case "sent-to-states":
      return `The House and the Senate ${passed} ${label}, which proposes an amendment to the Constitution.`;
    case "agreed-to":
      return isSimple(type)
        ? `The ${chamberNames[chambersInOrder(type)[0]]} agreed to ${label}.`
        : `The House and the Senate agreed to ${label}.`;
    case "died":
      if (type === "hr" || type === "s") {
        return `The Congress ended without ${label} becoming law.`;
      }
      if (isSimple(type)) {
        return `The Congress ended without ${chamber} agreeing to ${label}.`;
      }
      // For a joint resolution too: one that proposes a constitutional amendment never
      // becomes law. A measure both chambers passed in one version is not "died".
      return `The Congress ended without the House and the Senate ${isConcurrent(type) ? "agreeing to" : "passing"} the same version of ${label}.`;
    case "none":
    case "not-loaded":
    case "no-actions":
      return null;
  }
}
