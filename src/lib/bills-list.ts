import { z } from "zod";
import { type BillType, billTypes } from "../db/schema";
import {
  type BillEvent,
  billEvents,
  type EventWindow,
  type StageCount,
  type StageFilter,
  stageFilters,
  stagesOf,
} from "../queries/bills";
import { isDate } from "../queries/bounds";
import {
  billTypeName,
  formatCount,
  formatDate,
  formatDateRange,
  ordinal,
} from "./format";
import type { Fact } from "./home-facts";
import { pageParam } from "./page-param";
import { partyLetters, partyOfLetter, type SponsorParty } from "./parties";
import { isConcurrent, stageLabel } from "./stages";

// The address and the words of the bills list. See docs/wiki/bills-list.md.

export interface BillsList {
  congress: number;
  stage?: StageFilter | undefined;
  type?: BillType | undefined;
  /** The party of the sponsor during the Congress. */
  party?: SponsorParty | undefined;
  /** Only the bills to which something happened on one of these days. */
  window?: EventWindow | undefined;
}

const day = z.string().refine(isDate);

// The three make sense only together, so one that is missing or wrong drops them all.
const windowParams = z
  .object({ event: z.enum(billEvents), from: day, to: day })
  .refine(({ from, to }) => from <= to)
  .optional()
  .catch(undefined);

// A value that is missing, empty, or unknown is dropped, so the list shows without it.
const billsParams = z.object({
  stage: z.enum(stageFilters).optional().catch(undefined),
  type: z.enum(billTypes).optional().catch(undefined),
  party: z.enum(partyLetters).optional().catch(undefined),
  window: windowParams,
  page: pageParam,
});

export function parseBillsParams(params: URLSearchParams) {
  return billsParams.parse({
    stage: params.get("stage"),
    type: params.get("type"),
    party: params.get("party"),
    window: {
      event: params.get("event"),
      from: params.get("from"),
      to: params.get("to"),
    },
    page: params.get("page"),
  });
}

/** The address of a page of the list. It leaves out the filters that are not in force. */
export function billsPath({
  congress,
  stage,
  type,
  party,
  window,
  page = 1,
}: BillsList & { page?: number }): string {
  const params = new URLSearchParams({ congress: String(congress) });
  if (stage) params.set("stage", stage);
  if (type) params.set("type", type);
  if (party) params.set("party", party);
  if (window) {
    params.set("event", window.event);
    params.set("from", window.from);
    params.set("to", window.to);
  }
  if (page > 1) params.set("page", String(page));
  return `/bills?${params}`;
}

/** The name of a stage filter, with the verb for the type in force if there is one. */
export function stageFilterLabel(stage: StageFilter, type?: BillType): string {
  if (stage === "became-law") return "Became law, including over a veto";
  if (stage === "passed-one-chamber") {
    const verb = type && isConcurrent(type) ? "Agreed to by" : "Passed";
    return `${verb} one chamber, waiting on the other`;
  }
  return stageLabel(stage, type);
}

const eventPhrases: Record<BillEvent, string> = {
  moved: "that had an action",
  introduced: "introduced",
  passed: "that passed a chamber",
  law: "that became law",
  failed: "that failed a vote",
};

/** Which dates limit the list, whatever the other filters. */
export function windowSentence({ event, from, to }: EventWindow): string {
  const days =
    from === to
      ? `on ${formatDate(from)}`
      : `from ${formatDateRange(from, to)}`;
  return `This list is limited to bills and resolutions ${eventPhrases[event]} ${days}.`;
}

/** For a list that goes by a date some bills lack, or null when none does. */
export function undatedSentence(undated: number): string | null {
  if (undated === 0) return null;
  return undated === 1
    ? "1 bill is left out of this list, because its dates are not loaded yet."
    : `${formatCount(undated)} bills are left out of this list, because their dates are not loaded yet.`;
}

/** For a list by party, or null when every loaded bill has a sponsor with a known party. */
export function unrecordedPartySentence(unrecorded: number): string | null {
  if (unrecorded === 0) return null;
  return unrecorded === 1
    ? "1 more bill has no sponsor on record, or a sponsor whose party is not recorded."
    : `${formatCount(unrecorded)} more bills have no sponsor on record, or a sponsor whose party is not recorded.`;
}

/** For a list by party, or null when every known party has a filter. */
export function otherPartySentence(otherParty: number): string | null {
  if (otherParty === 0) return null;
  const who =
    "a sponsor who is not a Democrat, an Independent, or a Republican.";
  return otherParty === 1
    ? `1 more bill has ${who}`
    : `${formatCount(otherParty)} more bills have ${who}`;
}

/** " within the dates of this list", which `windowSentence` gives. */
const withinWindow = ({ window }: Pick<BillsList, "window">) =>
  window ? " within the dates of this list" : "";

/** " in the 119th Congress listed as “In committee”." */
function scope(list: BillsList): string {
  const { congress, stage, type } = list;
  const listedAs = stage ? ` listed as “${stageFilterLabel(stage, type)}”` : "";
  return ` in the ${ordinal(congress)} Congress${withinWindow(list)}${listedAs}.`;
}

/** "House bills", or the general name without a type, in the number that `count` needs. */
function counted(type: BillType | undefined, count: number): string {
  if (type) return `${billTypeName(type)}${count === 1 ? "" : "s"}`;
  return count === 1 ? "bill or resolution" : "bills and resolutions";
}

/** " sponsored by Democrats", or by "a Democrat" for one bill. */
export function sponsoredBy(party: SponsorParty | undefined, count = 2) {
  if (!party) return "";
  const name = partyOfLetter(party);
  return ` sponsored by ${count === 1 ? `a${party === "I" ? "n" : ""} ${name}` : `${name}s`}`;
}

/**
 * What the large number at the top counts. It names the Congress, because the site has the bills of
 * others too and the filters say nothing of it.
 */
export function headCount(list: BillsList, total: number): string {
  const { congress, stage, type, party, window } = list;
  const isLimited = stage || type || party || window;
  return `${counted(type, total)} of the ${ordinal(congress)} Congress ${isLimited ? `${total === 1 ? "matches" : "match"} the filters` : "on this site"}`;
}

/** How many of the loaded bills became law, for the list without a filter. Null below two. */
export function lawsFact(
  congress: number,
  counts: Pick<StageCount, "stage" | "count">[],
): Fact | null {
  const sum = (rows: typeof counts) =>
    rows.reduce((total, { count }) => total + count, 0);
  const laws = sum(
    counts.filter(({ stage }) => stagesOf("became-law").includes(stage)),
  );
  const loaded = sum(counts.filter(({ stage }) => stage !== "not-loaded"));
  return laws < 2
    ? null
    : {
        figure: formatCount(laws),
        text: `of the ${formatCount(loaded)} bills and resolutions that this site has loaded from the ${ordinal(congress)} Congress have become law.`,
      };
}

/** What the list counts, such as "12 House bills in the 119th Congress." */
export function countSentence(list: BillsList, total: number): string {
  return `${formatCount(total)} ${counted(list.type, total)}${sponsoredBy(list.party, total)}${scope(list)}`;
}

/** For a Congress that has bills, when none matches the filters. */
export function nothingFoundSentence(list: BillsList): string {
  const missing = list.type
    ? `${billTypeName(list.type)}s`
    : "bills or resolutions";
  return `This site has no ${missing}${sponsoredBy(list.party)}${scope(list)}`;
}

/**
 * How many of the bills in the chart are loaded, or null when all of them are. It leaves out
 * the stage filter, as the chart does, and the party, which is not known for the bills that
 * wait. `waiting` ends the sentence, apart so that the page
 * can make it a link.
 */
export function loadingSentence(
  { congress, type, window }: BillsList,
  counts: Pick<StageCount, "stage" | "count">[],
): { loaded: string; waiting: string } | null {
  const waiting =
    counts.find(({ stage }) => stage === "not-loaded")?.count ?? 0;
  if (waiting === 0) return null;
  const total = counts.reduce((sum, { count }) => sum + count, 0);
  const where = ` in the ${ordinal(congress)} Congress${withinWindow({ window })}`;
  if (waiting === total) {
    return {
      loaded: `The details of the ${total === 1 ? "one" : formatCount(total)} ${counted(type, total)}${where}`,
      waiting: "are still waiting to be loaded",
    };
  }
  return {
    loaded: `This site has loaded the details of ${formatCount(total - waiting)} of the ${formatCount(total)} ${counted(type, total)}${where} so far, and`,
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
