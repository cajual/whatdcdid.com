import { z } from "zod";
import {
  type NominationFilters,
  type NominationGaps,
  type NominationPost,
  type NominationState,
  type NominationsPage,
  nominationStates,
} from "../queries/nominations";
import { formatCount } from "./format";
import { pageParam } from "./page-param";
import { formatShare } from "./party-bills";

// The addresses and the words of the page of nominations. See docs/wiki/nominations-page.md.

/** What a row calls a state, what the filter calls it, and what it means. */
export const stateWords: Record<
  NominationState,
  { one: string; many: string; sentence: string }
> = {
  confirmed: {
    one: "Confirmed",
    many: "Confirmed",
    sentence:
      "The Senate approved the nomination. The record does not say whether the person took office.",
  },
  rejected: {
    one: "Rejected",
    many: "Rejected",
    sentence: "The Senate voted against the nomination.",
  },
  withdrawn: {
    one: "Withdrawn",
    many: "Withdrawn",
    sentence: "The president took the nomination back.",
  },
  returned: {
    one: "Returned",
    many: "Returned",
    sentence:
      "The Senate sent the nomination back to the president without confirming or rejecting it.",
  },
  "no-final-action": {
    one: "No final action recorded",
    many: "No final action recorded",
    sentence:
      "The record does not show that the nomination was confirmed, rejected, withdrawn, or returned.",
  },
  list: {
    one: "List of people",
    many: "Lists of people",
    sentence:
      "One nomination that names a list, such as members of the Foreign Service. This site does not work out what became of these.",
  },
  waiting: {
    one: "Waiting for an update",
    many: "Waiting for an update",
    sentence:
      "Congress.gov has news of these that this site has not loaded yet, so it does not say what became of them.",
  },
};

const nominationParams = z.object({
  // One that is missing, empty, or unknown is dropped, so the list shows every outcome.
  outcome: z.enum(nominationStates).optional().catch(undefined),
  organization: z
    .string()
    // Postgres text cannot hold a NUL.
    .regex(/^[^\0]{1,200}$/)
    .optional()
    .catch(undefined),
  page: pageParam,
});

export function parseNominationParams(params: URLSearchParams) {
  const { outcome, ...others } = nominationParams.parse({
    outcome: params.get("outcome"),
    organization: params.get("organization"),
    page: params.get("page"),
  });
  return { state: outcome, ...others };
}

/** The address of a page of the list. It leaves out the filters that are not in force. */
export function nominationsPath({
  congress,
  state,
  organization,
  page = 1,
}: NominationFilters & { page?: number }): string {
  const params = new URLSearchParams({ congress: String(congress) });
  if (state) params.set("outcome", state);
  if (organization) params.set("organization", organization);
  if (page > 1) params.set("page", String(page));
  return `/nominations?${params}`;
}

/** "1 civilian nomination" */
export function civilianHeading(count: number): string {
  return `${formatCount(count)} civilian ${count === 1 ? "nomination" : "nominations"}`;
}

/** "1 person", or nothing if the record does not count them. */
export function peopleOf(count: number | null): string | null {
  return count === null
    ? null
    : `${formatCount(count)} ${count === 1 ? "person" : "people"}`;
}

/** The titles of the posts, each once and in the order of the record. */
export function titlesOf(posts: NominationPost[]): string[] {
  return [
    ...new Set(posts.flatMap(({ positionTitle }) => positionTitle ?? [])),
  ];
}

const groupDays = 30;

export interface ConfirmationTimes {
  total: number;
  /** At least half took this many days or fewer. */
  median: number;
  longest: number;
  /** Groups of 30 days from zero to the longest, with those that have none. */
  groups: { from: number; to: number; count: number }[];
}

/** How long confirmations took, or null without any. `days` are in order, the fewest first. */
export function confirmationTimes(
  days: NominationsPage["confirmedDays"],
): ConfirmationTimes | null {
  const longest = days.at(-1)?.days;
  if (longest === undefined) return null;
  const sum = (some: typeof days) =>
    some.reduce((total, { count }) => total + count, 0);
  const total = sum(days);
  const median = days.find(
    (_, index) => 2 * sum(days.slice(0, index + 1)) >= total,
  );
  const groups = Array.from(
    { length: Math.floor(longest / groupDays) + 1 },
    (_, index) => {
      const from = index * groupDays;
      const to = from + groupDays - 1;
      const inGroup = days.filter((one) => one.days >= from && one.days <= to);
      return { from, to, count: sum(inGroup) };
    },
  );
  return { total, median: median?.days ?? longest, longest, groups };
}

/** A part of the bar below this width, in percent, would vanish on a phone. */
const thinnest = 1.2;

/**
 * Where each part of the proportional bar starts and how wide it is, in percent. A part that would
 * be too thin to see is widened, and the others share the rest. `thinPartsSentence` says which.
 */
export function barParts(stateCounts: NominationsPage["stateCounts"]) {
  const total = stateCounts.reduce((sum, { count }) => sum + count, 0);
  const isThin = (count: number) => (100 * count) / total < thinnest;
  const thin = stateCounts.filter(({ count }) => isThin(count));
  const inThin = thin.reduce((sum, { count }) => sum + count, 0);
  const rest = 100 - thinnest * thin.length;
  let x = 0;
  return stateCounts.map(({ state, count }) => {
    const isWidened = isThin(count);
    const width = isWidened ? thinnest : (rest * count) / (total - inThin);
    const part = { state, count, x, width, isWidened };
    x += width;
    return part;
  });
}

/** Which parts of the bar are wider than their share, or null if none is. */
export function thinPartsSentence(
  parts: ReturnType<typeof barParts>,
): string | null {
  const total = parts.reduce((sum, { count }) => sum + count, 0);
  const names = parts
    .filter(({ isWidened }) => isWidened)
    .map(
      ({ state, count }) =>
        `“${stateWords[state].many}” (${formatShare(count, total)})`,
    );
  if (names.length === 0) return null;
  const list = new Intl.ListFormat("en-US").format(names);
  const drawn =
    names.length === 1
      ? "is drawn wider than its share so that it"
      : "are drawn wider than their shares so that they";
  return `In the bar, ${list} ${drawn} can be seen, and the other parts are a little narrower.`;
}

/** Whole days from one date to another. */
export function daysBetween(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / 86_400_000;
}

/** "1 day" */
export function daysText(days: number): string {
  return `${formatCount(days)} ${days === 1 ? "day" : "days"}`;
}

/** Every way in which the numbers of outcomes beside these sentences may be off. */
export function nominationNotes(
  {
    stateCounts,
    unknownActions,
    withoutOrganization,
    gaps,
  }: Pick<
    NominationsPage,
    "stateCounts" | "unknownActions" | "withoutOrganization"
  > & { gaps: NominationGaps },
  organization: string | undefined,
): string[] {
  const notes: string[] = [];
  const names = gaps.unlistedIds.join(", ");
  const areAllNamed = gaps.unlistedIds.length === gaps.unlisted;
  const unlistedNames =
    names && ` (${areAllNamed ? "" : "among them "}${names})`;
  const say = (
    count: number,
    write: (figure: string, isOne: boolean) => string,
  ) => {
    if (count > 0) notes.push(write(formatCount(count), count === 1));
  };
  const waiting =
    stateCounts.find(({ state }) => state === "waiting")?.count ?? 0;
  say(
    waiting,
    (n, isOne) =>
      `${n} ${isOne ? "nomination waits" : "nominations wait"} for an update, so the number of any outcome, or of lists, may be up to ${n} too low.`,
  );
  say(
    waiting > 0 ? gaps.lagging : 0,
    (n, isOne) =>
      `For ${n} ${isOne ? "nomination" : "nominations"}, Congress.gov's details were behind its own list when this site last looked. A nomination waits until they have caught up.`,
  );
  say(
    unknownActions,
    (n, isOne) =>
      `${n} of those without a final action ${isOne ? "has" : "have"} an entry in the record of a kind this site does not know, so the number without a final action may be up to ${n} too high.`,
  );
  say(
    gaps.outcomeOnlyInText,
    (n) =>
      `The latest action of up to ${n} of those without a final action reads like an outcome that the record does not mark as one.`,
  );
  say(
    gaps.unknownAfterOutcome,
    (n, isOne) =>
      `Up to ${n} ${isOne ? "nomination" : "nominations"} with an outcome ${isOne ? "has" : "have"} a later entry in the record of a kind this site does not know, so that outcome may no longer hold.`,
  );
  say(
    gaps.rejected,
    (n, isOne) =>
      `${n} ${isOne ? "entry" : "entries"} in Congress.gov's list could not be read, so the numbers on this page may be up to ${n} too low.`,
  );
  say(
    gaps.unlisted,
    (n, isOne) =>
      `Congress.gov no longer lists ${n} ${isOne ? "nomination" : "nominations"} that this site still counts${unlistedNames}, so the numbers on this page may be up to ${n} too high.`,
  );
  if (organization !== undefined) {
    say(
      withoutOrganization,
      (n, isOne) =>
        `${n} civilian ${isOne ? "nomination has" : "nominations have"} no organization here and ${isOne ? "is" : "are"} in no organization's list.`,
    );
    say(
      gaps.malformedOrganizations,
      (n, isOne) =>
        `The organization of ${n} ${isOne ? "nomination" : "nominations"} could not be read, so the numbers for an organization may be off by up to ${n}.`,
    );
  }
  return notes;
}
