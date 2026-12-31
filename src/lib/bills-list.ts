import { z } from "zod";
import { type BillType, billTypes } from "../db/schema";
import { type StageFilter, stageFilters } from "../queries/bills";
import { MAX_PAGE } from "../queries/bounds";
import { billTypeName, formatCount, ordinal } from "./format";
import { type DisplayStage, stageLabel } from "./stages";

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

/** The name of a stage filter. It covers every type, so it has the general wording. */
export function stageFilterLabel(stage: StageFilter): string {
  return stage === "became-law"
    ? "Became law, including over a veto"
    : stageLabel(stage);
}

/** " in the 119th Congress listed as “In committee”." */
function scope({ congress, stage }: BillsList): string {
  const listedAs = stage ? ` listed as “${stageFilterLabel(stage)}”` : "";
  return ` in the ${ordinal(congress)} Congress${listedAs}.`;
}

/** What the list counts, such as "12 House bills in the 119th Congress." */
export function countSentence(list: BillsList, total: number): string {
  const one = total === 1;
  const counted = list.type
    ? `${billTypeName(list.type)}${one ? "" : "s"}`
    : one
      ? "bill or resolution"
      : "bills and resolutions";
  return `${formatCount(total)} ${counted}${scope(list)}`;
}

/** For a Congress that has bills, when none matches the filters. */
export function nothingFoundSentence(list: BillsList): string {
  const missing = list.type
    ? `${billTypeName(list.type)}s`
    : "bills or resolutions";
  return `This site has no ${missing}${scope(list)}`;
}

/**
 * How much of a Congress is loaded, from its counts for every type, or null when all of it
 * is. `waiting` ends the sentence, apart so that the page can make it a link.
 */
export function loadingSentence(
  congress: number,
  counts: { stage: DisplayStage; count: number }[],
): { loaded: string; waiting: string } | null {
  const waiting =
    counts.find(({ stage }) => stage === "not-loaded")?.count ?? 0;
  if (waiting === 0) return null;
  const total = counts.reduce((sum, { count }) => sum + count, 0);
  return {
    loaded: `This site has loaded the details of ${formatCount(total - waiting)} of the ${formatCount(total)} bills and resolutions in the ${ordinal(congress)} Congress so far, and`,
    waiting: `${formatCount(waiting)} ${waiting === 1 ? "is" : "are"} still waiting to be loaded`,
  };
}
