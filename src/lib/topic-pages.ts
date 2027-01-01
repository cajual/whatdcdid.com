import type { StageFilter } from "../queries/bills";
import { stageFilterLabel } from "./bills-list";
import { formatCount, ordinal } from "./format";

import type { Topic } from "./topics";

// The addresses and the words of the pages about topics. See docs/wiki/topics.md.

export interface TopicList {
  congress: number;
  stage?: StageFilter | undefined;
}

/** The address of the page with every topic. */
export function topicsPath(congress: number): string {
  return `/topics?congress=${congress}`;
}

/** The address of a page of a topic's bills. */
export function topicPath(
  { slug }: Pick<Topic, "slug">,
  { congress, stage, page = 1 }: TopicList & { page?: number },
): string {
  const params = new URLSearchParams({ congress: String(congress) });
  if (stage) params.set("stage", stage);
  if (page > 1) params.set("page", String(page));
  return `/topics/${slug}?${params}`;
}

/** What a topic's list counts, or that there is nothing to list. */
export function topicCountSentence(
  { label }: Pick<Topic, "label">,
  { congress, stage }: TopicList,
  total: number,
): string {
  const listedAs = stage ? ` and listed as “${stageFilterLabel(stage)}”` : "";
  const where = `in the ${ordinal(congress)} Congress labeled “${label}”${listedAs}.`;
  if (total === 0) return `This site has no bills or resolutions ${where}`;
  const counted = total === 1 ? "bill or resolution" : "bills and resolutions";
  return `${formatCount(total)} ${counted} ${where}`;
}

export interface LabelCounts {
  /** Every bill of the Congress. */
  total: number;
  /** With a policy area that has a topic. */
  labeled: number;
  /** Never loaded in full, and so without a policy area. */
  waiting: number;
}

/** How many of a Congress's bills no topic counts, or null when each has one. */
export function unlabeledSentence(
  congress: number,
  { total, labeled, waiting }: LabelCounts,
): string | null {
  const without = total - labeled;
  if (without === 0) return null;
  const one = without === 1;
  const reason =
    waiting === without
      ? `, because ${one ? "it is" : "they are"} waiting to be loaded`
      : waiting > 0
        ? `, and ${formatCount(waiting)} of those ${waiting === 1 ? "is" : "are"} waiting to be loaded`
        : "";
  return `${formatCount(without)} of the ${formatCount(total)} bills and resolutions in the ${ordinal(congress)} Congress ${one ? "has" : "have"} no topic on this site yet${reason}. ${one ? "It is" : "They are"} not counted here, even if ${one ? "it" : "they"} became law.`;
}
