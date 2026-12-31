import { z } from "zod";
import { type BillType, billTypes } from "../db/schema";
import {
  type StageCount,
  type StageFilter,
  stageFilters,
} from "../queries/bills";
import { MAX_PAGE } from "../queries/bounds";
import { billTypeName, formatCount, ordinal } from "./format";
import { stageLabel } from "./stages";

// The address and the words of the bills list. See docs/wiki/bills-list.md.

export interface BillsList {
  congress: number;
  stage?: StageFilter | undefined;
  type?: BillType | undefined;
}

// A value that is missing, empty, or unknown is dropped, so the list shows without it.
const billsParams = z.object({
  stage: z.enum(stageFilters).optional().catch(undefined),
  type: z.enum(billTypes).optional().catch(undefined),
  page: z
    .string()
    .regex(/^[1-9]\d*$/)
    .transform(Number)
    .pipe(z.number().max(MAX_PAGE))
    .catch(1),
});

export function parseBillsParams(params: URLSearchParams) {
  return billsParams.parse({
    stage: params.get("stage"),
    type: params.get("type"),
    page: params.get("page"),
  });
}

/** The address of a page of the list. It leaves out the filters that are not in force. */
export function billsPath({
  congress,
  stage,
  type,
  page = 1,
}: BillsList & { page?: number }): string {
  const params = new URLSearchParams({ congress: String(congress) });
  if (stage) params.set("stage", stage);
  if (type) params.set("type", type);
  if (page > 1) params.set("page", String(page));
  return `/bills?${params}`;
}

/** The name of a stage filter, with the verb for the type in force if there is one. */
export function stageFilterLabel(stage: StageFilter, type?: BillType): string {
  return stage === "became-law"
    ? "Became law, including over a veto"
    : stageLabel(stage, type);
}

/** " in the 119th Congress listed as “In committee”." */
function scope({ congress, stage, type }: BillsList): string {
  const listedAs = stage ? ` listed as “${stageFilterLabel(stage, type)}”` : "";
  return ` in the ${ordinal(congress)} Congress${listedAs}.`;
}

/** "House bills", or the general name without a type, in the number that `count` needs. */
function counted(type: BillType | undefined, count: number): string {
  if (type) return `${billTypeName(type)}${count === 1 ? "" : "s"}`;
  return count === 1 ? "bill or resolution" : "bills and resolutions";
}

/** What the list counts, such as "12 House bills in the 119th Congress." */
export function countSentence(list: BillsList, total: number): string {
  return `${formatCount(total)} ${counted(list.type, total)}${scope(list)}`;
}

/** For a Congress that has bills, when none matches the filters. */
export function nothingFoundSentence(list: BillsList): string {
  const missing = list.type
    ? `${billTypeName(list.type)}s`
    : "bills or resolutions";
  return `This site has no ${missing}${scope(list)}`;
}

/**
 * How many of the bills in the chart are loaded, or null when all of them are. It leaves out
 * the stage filter, as the chart does. `waiting` ends the sentence, apart so that the page
 * can make it a link.
 */
export function loadingSentence(
  { congress, type }: BillsList,
  counts: Pick<StageCount, "stage" | "count">[],
): { loaded: string; waiting: string } | null {
  const waiting =
    counts.find(({ stage }) => stage === "not-loaded")?.count ?? 0;
  if (waiting === 0) return null;
  const total = counts.reduce((sum, { count }) => sum + count, 0);
  if (waiting === total) {
    return {
      loaded: `The details of the ${total === 1 ? "one" : formatCount(total)} ${counted(type, total)} in the ${ordinal(congress)} Congress`,
      waiting: "are still waiting to be loaded",
    };
  }
  return {
    loaded: `This site has loaded the details of ${formatCount(total - waiting)} of the ${formatCount(total)} ${counted(type, total)} in the ${ordinal(congress)} Congress so far, and`,
    waiting: `${formatCount(waiting)} ${waiting === 1 ? "is" : "are"} still waiting to be loaded`,
  };
}

/**
 * How many of the bills counted were loaded and have an update waiting, or null when none
 * has. The words are those that `stageAsOf` puts on a single bill.
 */
export function updateWaitingSentence(
  type: BillType | undefined,
  counts: Pick<StageCount, "count" | "awaitingUpdate">[],
): string | null {
  const total = counts.reduce((sum, { count }) => sum + count, 0);
  const waiting = counts.reduce((sum, stage) => sum + stage.awaitingUpdate, 0);
  if (waiting === 0) return null;
  const subject =
    total === 1
      ? `The ${counted(type, 1)}`
      : `${formatCount(waiting)} of the ${counted(type, total)}`;
  return waiting === 1
    ? `${subject} counted here has an update waiting, so its stage is as of its last full load.`
    : `${subject} counted here have an update waiting, so their stage is as of their last full load.`;
}
