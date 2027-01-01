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
  { one: string; many: string; sentence: string }
> = {
  "executive-order": {
    one: "Executive order",
    many: "Executive orders",
    sentence:
      "A numbered order in which the president directs how federal agencies work.",
  },
  proclamation: {
    one: "Proclamation",
    many: "Proclamations",
    sentence:
      "Marks a special day or event, or sets a policy, usually on foreign trade or federal land.",
  },
  memorandum: {
    one: "Memorandum",
    many: "Memorandums",
    sentence:
      "Usually an instruction to federal officials, without a number, which the president can choose not to publish.",
  },
  determination: {
    one: "Determination",
    many: "Determinations",
    sentence:
      "Records a decision that a law leaves to the president, such as how many refugees to admit in a year.",
  },
  notice: {
    one: "Notice",
    many: "Notices",
    sentence:
      "Usually says that a national emergency declared earlier continues for another year.",
  },
  "presidential-order": {
    one: "Presidential order",
    many: "Presidential orders",
    sentence:
      "An order that the Federal Register lists apart from the numbered executive orders.",
  },
  other: {
    one: "Other document",
    many: "Other documents",
    sentence:
      "What the Federal Register puts under no other kind, such as permits for pipelines and border crossings.",
  },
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

/** For a page with `numbers` of documents, when the last run left doubt about them. */
export function documentGapSentences(
  { rejected, malformedFields, unlisted }: DocumentGaps,
  numbers: string,
): string[] {
  return [
    rejected > 0 &&
      `${formatCount(rejected)} ${rejected === 1 ? "document" : "documents"} in the Federal Register's list could not be read, so ${numbers} may be up to ${formatCount(rejected)} too low.`,
    malformedFields > 0 &&
      `${formatCount(malformedFields)} ${malformedFields === 1 ? "detail" : "details"} of the documents, such as a signing date or a link, could not be read, so ${numbers} may be off by ${malformedFields === 1 ? "1" : `up to ${formatCount(malformedFields)}`}.`,
    unlisted > 0 &&
      `The Federal Register no longer lists ${formatCount(unlisted)} ${unlisted === 1 ? "document stored here, or lists it as a correction of another" : "documents stored here, or lists them as corrections of others"}, so ${numbers} may be up to ${formatCount(unlisted)} too high.`,
  ].filter((sentence) => sentence !== false);
}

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

/** Every month from the start of the term to that of `now`, in UTC. */
export function chartMonths(months: MonthCount[], now: Date): ChartMonth[] {
  const byMonth = Map.groupBy(months, ({ month }) => month);
  const start = new Date(TERM_START);
  const length =
    12 * (now.getUTCFullYear() - start.getUTCFullYear()) +
    now.getUTCMonth() -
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
const shortMonthFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** "December 2026" */
export function formatMonth(month: string): string {
  return monthFormat.format(new Date(`${month}-01`));
}

/** The months an axis names, few enough to fit on a phone. */
export function monthLabels(
  months: string[],
): { index: number; text: string }[] {
  const step = months.length > 30 ? 12 : 6;
  return months.flatMap((month, index) =>
    index % step === 0
      ? [{ index, text: shortMonthFormat.format(new Date(`${month}-01`)) }]
      : [],
  );
}

/** The chart in words. */
export function chartDescription(months: ChartMonth[]): string {
  const [first] = months;
  const last = months.at(-1);
  const highest = months.toSorted((a, b) => b.total - a.total)[0];
  if (!first || !last || !highest) throw new Error("the chart has no month");
  const [orders, proclamations, others] = highest.counts;
  return `Bar chart of the documents signed in each month from ${formatMonth(first.month)} to ${formatMonth(last.month)}. Each bar has a part for executive orders, one for proclamations, and one for all other kinds. The most in a month was ${highest.total}, in ${formatMonth(highest.month)}: executive orders ${orders}, proclamations ${proclamations}, all other kinds ${others}.`;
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
