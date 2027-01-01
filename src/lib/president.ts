import { z } from "zod";
import {
  type PresidentialDocumentKind,
  presidentialDocumentKinds,
} from "../db/schema";
import { TERM_START } from "../federal-register/schemas";
import type { DocumentGaps } from "../ingest/freshness";
import { type StageCount, type StageFilter, stagesOf } from "../queries/bills";
import type { MonthCount } from "../queries/president";
import { billsPath } from "./bills-list";
import { formatCount } from "./format";
import { pageParam } from "./page-param";
import { stageLabel } from "./stages";

// The address and the words of the president's page. See docs/wiki/president-page.md, which also
// has the source of each sentence on a kind.

export const kindWords: Record<
  PresidentialDocumentKind,
  { one: string; many: string }
> = {
  "executive-order": { one: "Executive order", many: "Executive orders" },
  proclamation: { one: "Proclamation", many: "Proclamations" },
  memorandum: { one: "Memorandum", many: "Memorandums" },
  determination: { one: "Determination", many: "Determinations" },
  notice: { one: "Notice", many: "Notices" },
  "presidential-order": {
    one: "Presidential order",
    many: "Presidential orders",
  },
  other: { one: "Other document", many: "Other documents" },
};

/**
 * What each kind is, for the president's page and the methodology page. They explain a rule of
 * government, which the wording rules leave to an explainer. Ryan has still to approve them.
 */
export const kindDefinitions: Record<PresidentialDocumentKind, string> = {
  "executive-order":
    "A numbered order from the president, usually telling federal agencies what to do.",
  proclamation:
    "Usually marks a special day or event, or deals with foreign trade or federal land.",
  memorandum:
    "Usually an instruction to federal officials. It is published only if the president decides that it should be, so there can be others that are not listed here.",
  determination:
    "Often records a decision that the president makes under a particular law.",
  notice:
    "Usually says that a national emergency declared earlier continues for another year.",
  "presidential-order":
    "An order that the Federal Register lists apart from the numbered executive orders.",
  other:
    "A document of any other kind, such as a permit for a pipeline or a border crossing.",
};

const presidentParams = z.object({
  // One that is missing, empty, or unknown is dropped, so the list shows every kind.
  kind: z.enum(presidentialDocumentKinds).optional().catch(undefined),
  page: pageParam,
});

export function parsePresidentParams(params: URLSearchParams) {
  return presidentParams.parse({
    kind: params.get("kind"),
    page: params.get("page"),
  });
}

/** `congress` only when the address had one. It decides which bills are counted. */
export function presidentPath({
  kind,
  congress,
  page = 1,
}: {
  kind?: PresidentialDocumentKind | undefined;
  congress?: number | undefined;
  page?: number;
}): string {
  const params = new URLSearchParams();
  if (kind) params.set("kind", kind);
  if (congress !== undefined) params.set("congress", String(congress));
  if (page > 1) params.set("page", String(page));
  return params.size > 0 ? `/president?${params}` : "/president";
}

/** "Executive Order 14444", or the name of the kind for a document without such a number. */
export function documentLabel({
  kind,
  executiveOrderNumber,
}: {
  kind: PresidentialDocumentKind;
  executiveOrderNumber: number | null;
}): string {
  return kind === "executive-order" && executiveOrderNumber !== null
    ? `Executive Order ${executiveOrderNumber}`
    : kindWords[kind].one;
}

export function countOf(
  months: MonthCount[],
  kind?: PresidentialDocumentKind,
): number {
  return months
    .filter((counted) => !kind || counted.kind === kind)
    .reduce((sum, { count }) => sum + count, 0);
}

/** "298 executive orders" */
export function documentsHeading(
  total: number,
  kind?: PresidentialDocumentKind,
): string {
  const { one, many } = kind
    ? kindWords[kind]
    : { one: "document", many: "documents" };
  return `${formatCount(total)} ${(total === 1 ? one : many).toLowerCase()}`;
}

const gapWords = {
  home: {
    numbers: "the number of executive orders",
    unknownKind: (n: string, isOne: boolean) =>
      isOne
        ? "and is not counted as an executive order. If it is one, the number of executive orders may be 1 too low."
        : `and are not counted as executive orders. If some are, the number of executive orders may be up to ${n} too low.`,
  },
  // A document can be the previous president's, so it does not always count.
  president: {
    numbers: "the numbers of documents",
    unknownKind: (n: string, isOne: boolean) =>
      isOne
        ? `so it is under “${kindWords.other.many}” if it counts here. If it belongs to another kind, the number of that kind may be 1 too low.`
        : `so those that count here are under “${kindWords.other.many}”. If some belong to other kinds, the numbers of those kinds may be too low, by up to ${n} in all.`,
  },
};

/** What is in doubt about the numbers on the page. */
export function documentGapSentences(
  {
    rejected,
    malformed,
    unlisted,
    unknownSubtypes,
    withoutPresident,
    otherPresident,
  }: DocumentGaps,
  page: keyof typeof gapWords,
): string[] {
  const { numbers, unknownKind } = gapWords[page];
  return [
    sentence(
      rejected,
      (n, isOne) =>
        `${unreadable(n, isOne)}, so ${numbers} may be up to ${n} too low.`,
    ),
    sentence(
      malformed,
      (n, isOne) =>
        `${n} ${isOne ? "detail of a document (its kind, signing date, or president)" : "details of documents (kinds, signing dates, or presidents)"} could not be read, so ${numbers} may be off by up to ${n}.`,
    ),
    sentence(
      unlisted,
      (n, isOne) =>
        `The Federal Register no longer lists ${n} ${isOne ? "document stored here, or lists it as a correction of another" : "documents stored here, or lists them as corrections of others"}, so ${numbers} may be up to ${n} too high.`,
    ),
    sentence(
      unknownSubtypes,
      (n, isOne) =>
        `${n} ${isOne ? "document has" : "documents have"} no kind, or one this site does not know, ${unknownKind(n, isOne)}`,
    ),
    sentence(
      withoutPresident,
      (n, isOne) =>
        `${n} ${isOne ? "document names no president and is" : "documents name no president and are"} not counted, so ${numbers} may be up to ${n} too low.`,
    ),
    sentence(
      otherPresident,
      (n, isOne) =>
        `${n} ${isOne ? "document from the current term names another president and is" : "documents from the current term name another president and are"} not counted, so ${numbers} may be up to ${n} too low.`,
    ),
  ].flat();
}

/** Why a page has no number of documents, if it is not that there are none. */
export function noPresidentSentences(
  unnamed: number,
  rejected: number,
): string[] {
  return [
    sentence(
      unnamed,
      (n, isOne) =>
        `${n} ${isOne ? "document from the current term is" : "documents from the current term are"} stored here without the name of a president that this site could read, so ${isOne ? "it is" : "they are"} not shown.`,
    ),
    sentence(
      rejected,
      (n, isOne) =>
        `${unreadable(n, isOne)}, and ${isOne ? "it" : "some"} may be from the current term.`,
    ),
  ].flat();
}

function sentence(
  count: number,
  write: (figure: string, isOne: boolean) => string,
): string[] {
  return count > 0 ? [write(formatCount(count), count === 1)] : [];
}

const unreadable = (n: string, isOne: boolean) =>
  `${n} ${isOne ? "document" : "documents"} in the Federal Register's list could not be read`;

/** The parts of a bar, from the bottom up. */
export const chartParts = [
  { key: "orders", label: "Executive orders" },
  { key: "proclamations", label: "Proclamations" },
  { key: "others", label: "All other kinds" },
] as const;

export interface ChartMonth {
  /** As 2026-12. */
  month: string;
  /** In the order of `chartParts`. */
  counts: [orders: number, proclamations: number, others: number];
  total: number;
}

/**
 * Every month from the start of the term to that of `now`, in UTC, or to the last with a document
 * if that is later, so that the bars always add up to the number of documents.
 */
export function chartMonths(months: MonthCount[], now: Date): ChartMonth[] {
  const byMonth = Map.groupBy(months, ({ month }) => month);
  const start = new Date(TERM_START);
  const end = new Date(
    Math.max(now.getTime(), ...months.map(({ month }) => Date.parse(month))),
  );
  const length =
    12 * (end.getUTCFullYear() - start.getUTCFullYear()) +
    end.getUTCMonth() -
    start.getUTCMonth() +
    1;
  return Array.from({ length }, (_, index) => {
    const month = new Date(
      Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + index),
    )
      .toISOString()
      .slice(0, 7);
    const counted = byMonth.get(month) ?? [];
    const orders = countOf(counted, "executive-order");
    const proclamations = countOf(counted, "proclamation");
    const total = countOf(counted);
    return {
      month,
      counts: [orders, proclamations, total - orders - proclamations],
      total,
    };
  });
}

const monthFormat = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** "December 2026" */
export function formatMonth(month: string): string {
  return monthFormat.format(new Date(`${month}-01`));
}

/** The chart in words. */
export function chartDescription(months: ChartMonth[]): string {
  const [first] = months;
  const last = months.at(-1);
  if (!first || !last) throw new Error("the chart has no month");
  const most = Math.max(...months.map(({ total }) => total));
  const highest = months.filter(({ total }) => total === most);
  const { month, counts } = highest.at(-1) ?? last;
  const [orders, proclamations, others] = counts;
  return `Bar chart of the documents signed in each month from ${formatMonth(first.month)} to ${formatMonth(last.month)}. Each bar has a part for executive orders, one for proclamations, and one for all other kinds. A document without a signing date is in the month it was published. ${highest.length === 1 ? "The month with the most was" : "One of the months with the most was"} ${formatMonth(month)}, with ${most}: executive orders ${orders}, proclamations ${proclamations}, all other kinds ${others}.`;
}

/** The chart of one kind in words. */
export function kindChartDescription(
  kind: PresidentialDocumentKind,
  towers: { month: string; count: number }[],
): string {
  const [first] = towers;
  const last = towers.at(-1);
  if (!first || !last) throw new Error("the chart has no month");
  const many = kindWords[kind].many.toLowerCase();
  const most = Math.max(...towers.map(({ count }) => count));
  const highest = towers.filter(({ count }) => count === most);
  const { month } = highest.at(-1) ?? last;
  return `Bar chart of the ${many} signed in each month from ${formatMonth(first.month)} to ${formatMonth(last.month)}. A document without a signing date is in the month it was published. ${most === 0 ? "There are none." : `${highest.length === 1 ? "The month with the most was" : "One of the months with the most was"} ${formatMonth(month)}, with ${formatCount(most)}.`}`;
}

const longNotes = 200;

/** The Federal Register's notes on a document, which it separates by line breaks. */
export function notesOf(
  notes: string | null,
): { lines: string[]; isLong: boolean } | null {
  const lines = (notes ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.length > 0
    ? { lines, isLong: lines.join(" ").length > longNotes }
    : null;
}

export interface BillOutcome {
  stage: StageFilter;
  label: string;
  detail: string;
  count: number;
  href: string;
}

/** How bills ended with the president. Each count is the total of the list at its `href`. */
export function billOutcomes(
  congress: number,
  counts: Pick<StageCount, "stage" | "count">[],
): BillOutcome[] {
  const outcome = (stage: StageFilter, label: string, detail: string) => ({
    stage,
    label,
    detail,
    count: counts
      .filter((counted) => stagesOf(stage).includes(counted.stage))
      .reduce((sum, { count }) => sum + count, 0),
    href: `${billsPath({ congress, stage })}#list`,
  });
  return [
    outcome(
      "became-law",
      "Became law",
      "With the president's signature, without it, or over a veto",
    ),
    outcome(
      "vetoed",
      stageLabel("vetoed"),
      "Rejected by the president, with no record that Congress overrode it",
    ),
    // The site does not explain the term yet, so it appears only when a bill needs it.
    outcome(
      "pocket-vetoed",
      stageLabel("pocket-vetoed"),
      "Recorded as such on Congress.gov",
    ),
  ].filter(({ stage, count }) => stage !== "pocket-vetoed" || count > 0);
}
