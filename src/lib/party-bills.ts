import { z } from "zod";
import { type BillType, billTypes } from "../db/schema";
import { formatCount } from "./format";
import {
  type DisplayStage,
  isAgreedTo,
  isConcurrent,
  stageLabel,
} from "./stages";

// The steps and the words of the page of bills by party. See docs/wiki/party-bills.md.

/** The steps of a bill's path whose bills the page counts, each with those that went further. */
export const steps = [
  "introduced",
  "one-chamber",
  "both-chambers",
  "president",
  "law",
] as const;

export type Step = (typeof steps)[number];

const becameLaw: DisplayStage[] = ["law", "veto-overridden"];
const reachedPresident: DisplayStage[] = [
  "to-president",
  "vetoed",
  "pocket-vetoed",
  ...becameLaw,
];

/**
 * The stages that show a bill reached a step. A concurrent resolution at `agreed-to` was agreed
 * to by both chambers too, which the query adds. A stage such as `died` hides an earlier
 * passage, so for one chamber the query also goes by the dates of the passages.
 */
export const stagesAt = {
  "one-chamber": [
    "passed-house",
    "passed-senate",
    "chambers-disagree",
    "agreed-to",
    "passed-both",
    "sent-to-states",
    ...reachedPresident,
  ],
  "both-chambers": ["passed-both", "sent-to-states", ...reachedPresident],
  president: reachedPresident,
  law: becameLaw,
} satisfies Record<Exclude<Step, "introduced">, DisplayStage[]>;

/** The stages that can hide a passage, for which the step for one chamber needs the dates. */
export const stagesHidingPassage: DisplayStage[] = [
  "failed-house",
  "failed-senate",
  "died",
  "none",
];

/** The steps a measure of the type can reach, or all of them without a type. */
export function stepsFor(type?: BillType): readonly Step[] {
  if (!type || !isAgreedTo(type)) return steps;
  return steps.slice(0, isConcurrent(type) ? 3 : 2);
}

/** The label of a stage where a step has one, with the verb for the type. */
export function stepLabel(step: Step, type?: BillType): string {
  const agreedTo = type !== undefined && isAgreedTo(type);
  switch (step) {
    case "introduced":
      return stageLabel("introduced");
    case "one-chamber":
      if (!agreedTo) return "Passed at least one chamber";
      return isConcurrent(type)
        ? "Agreed to by at least one chamber"
        : stageLabel("agreed-to");
    case "both-chambers":
      return agreedTo
        ? "Agreed to by the House and the Senate"
        : stageLabel("passed-both");
    case "president":
      return stageLabel("to-president");
    case "law":
      return stageLabel("law");
  }
}

const typeParam = z.enum(billTypes).optional().catch(undefined);

/** A type that is missing, empty, or unknown is dropped, as on the bills list. */
export function parsePartyBillsType(
  params: URLSearchParams,
): BillType | undefined {
  return typeParam.parse(params.get("type"));
}

export function partyBillsPath({
  congress,
  type,
}: {
  congress: number;
  type?: BillType | undefined;
}): string {
  const params = new URLSearchParams({ congress: String(congress) });
  if (type) params.set("type", type);
  return `/bills/parties?${params}`;
}

/** A share with one decimal, which never rounds a few to none or nearly all to all. */
export function formatShare(count: number, total: number): string {
  const percent = (100 * count) / total;
  if (count > 0 && percent < 0.1) return "under 0.1%";
  if (count < total && percent > 99.9) return "over 99.9%";
  return `${percent.toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
}

/** How many of the bills are in committee, or null when none is. */
export function committeeSentence(
  parties: { loaded: number; inCommittee: number }[],
): string | null {
  const total = parties.reduce((sum, { loaded }) => sum + loaded, 0);
  const waiting = parties.reduce(
    (sum, { inCommittee }) => sum + inCommittee,
    0,
  );
  if (waiting === 0) return null;
  if (total === 1) return "The one bill counted here is in committee.";
  const count = `${formatCount(waiting)} of the ${formatCount(total)}`;
  return parties.every(({ loaded, inCommittee }) => 2 * inCommittee > loaded)
    ? `Most of the bills of every party are in committee: ${count} counted here.`
    : `${count} bills counted here ${waiting === 1 ? "is" : "are"} in committee.`;
}

/** For the step that goes by dates some bills lack, or null when none does. */
export function undatedStepSentence(
  undated: number,
  type?: BillType,
): string | null {
  if (undated === 0) return null;
  const step = `“${stepLabel("one-chamber", type)}”`;
  return undated === 1
    ? `1 bill may be missing from ${step}, because its dates are not loaded yet.`
    : `${formatCount(undated)} bills may be missing from ${step}, because their dates are not loaded yet.`;
}

export function crossPartySentence(count: number, total: number): string {
  return `${formatCount(count)} of ${formatCount(total)} ${total === 1 ? "bill" : "bills"} ${count === 1 || total === 1 ? "has" : "have"} a cosponsor from another party`;
}
