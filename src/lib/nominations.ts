import { z } from "zod";
import {
  type NominationFilters,
  type NominationPost,
  type NominationState,
  type NominationsPage,
  nominationStates,
} from "../queries/nominations";
import { formatCount, formatDate } from "./format";
import type { Fact } from "./home-facts";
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
      "This site has not loaded the current details of these, so it does not say what became of them.",
  },
  unlisted: {
    one: "No longer listed",
    many: "No longer listed",
    sentence:
      "No longer in Congress.gov's list. This site shows what it last loaded.",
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
// With fewer, a middle would say little.
const fewestForMedian = 5;

export interface ConfirmationTimes {
  total: number;
  /** At least half took this many days or fewer. Null for fewer than five. */
  median: number | null;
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
  const middle = days.find(
    (_, index) => 2 * sum(days.slice(0, index + 1)) >= total,
  );
  const median = total < fewestForMedian ? null : (middle?.days ?? longest);
  const groups = Array.from(
    { length: Math.floor(longest / groupDays) + 1 },
    (_, index) => {
      const from = index * groupDays;
      const to = from + groupDays - 1;
      const inGroup = days.filter((one) => one.days >= from && one.days <= to);
      return { from, to, count: sum(inGroup) };
    },
  );
  return { total, median, longest, groups };
}

/** The longest time a confirmation took beside the middle one, or null if they are the same. */
export function longestFact(times: ConfirmationTimes | null): Fact | null {
  if (!times || times.median === null || times.longest === times.median) {
    return null;
  }
  return {
    figure: daysText(times.longest),
    text: `is the longest that a confirmation recorded here took. Half took ${daysText(times.median)} or less.`,
  };
}

/** The Senate vote that confirmed the most nominations. */
export function largestVoteFact(
  vote: NominationsPage["largestVote"],
): Fact | null {
  return (
    vote && {
      figure: formatCount(vote.count),
      text: `civilian nominations are recorded here as confirmed in one Senate vote, number ${vote.number} on ${formatDate(vote.votedOn)}. No other vote here has as many.`,
    }
  );
}

/** "2 waiting for an update", "1 no longer listed", without those that are none. */
function behindWords(waiting: number, unlisted: number): string[] {
  return [
    ...(waiting > 0 ? [`${formatCount(waiting)} waiting for an update`] : []),
    ...(unlisted > 0 ? [`${formatCount(unlisted)} no longer listed`] : []),
  ];
}

/** What the bar leaves out, as in "1 list of people and 2 waiting for an update", or null. */
export function outsideBar(
  stateCounts: NominationsPage["stateCounts"],
): string | null {
  const countOf = (state: NominationState) =>
    stateCounts.find((counted) => counted.state === state)?.count ?? 0;
  const lists = countOf("list");
  const names = [
    ...(lists > 0
      ? [`${formatCount(lists)} ${lists === 1 ? "list" : "lists"} of people`]
      : []),
    ...behindWords(countOf("waiting"), countOf("unlisted")),
  ];
  return names.length > 0 ? new Intl.ListFormat("en-US").format(names) : null;
}

/** Whose days are counted, and who is left out. All are of one organization if it is given. */
export function confirmedSentence({
  timed,
  confirmed,
  waiting,
  unlisted,
  organization,
}: {
  /** The confirmed ones whose dates are in order. */
  timed: number;
  confirmed: number;
  waiting: number;
  unlisted: number;
  organization?: string | undefined;
}): string {
  if (timed === 0) {
    return `Counts none of the ${civilianHeading(confirmed)}${organization ? ` under ${organization}` : ""} that this site has recorded as confirmed, because the dates are in the wrong order in the record.`;
  }
  const wrong = confirmed - timed;
  const who = `${wrong > 0 ? `${formatCount(timed)} of ` : ""}the ${civilianHeading(confirmed)}${organization ? ` under ${organization}` : ""}`;
  const others = behindWords(waiting, unlisted);
  const alsoOut =
    others.length > 0
      ? `, nor ${waiting + unlisted === 1 ? "is" : "are"} ${others.join(" and ")}`
      : "";
  const undated =
    wrong > 0
      ? ` The dates of the other ${formatCount(wrong)} are in the wrong order in the record.`
      : "";
  return `Counts ${who} that this site has recorded as confirmed; lists of people are not in it${alsoOut}.${undated}`;
}

/** Whether one of them says "vice" before a name, which most readers do not know. */
export function saysVice(rows: { description: string | null }[]): boolean {
  return rows.some(({ description }) => /, vice [A-Z]/.test(description ?? ""));
}

const unread: NominationState[] = ["list", "waiting", "unlisted"];

/** The states that say what became of a nomination, which the shares and the bar are of. */
export function readCounts(stateCounts: NominationsPage["stateCounts"]) {
  const parts = stateCounts.filter(
    ({ state, count }) => count > 0 && !unread.includes(state),
  );
  return { total: parts.reduce((sum, { count }) => sum + count, 0), parts };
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

type Doubts = Pick<
  NominationsPage,
  | "stateCounts"
  | "civilian"
  | "military"
  | "unknownActions"
  | "withoutOrganization"
  | "gaps"
>;

/** Collects a sentence for each count above zero. */
function notesOf(
  doubts: [count: number, write: (figure: string, isOne: boolean) => string][],
): string[] {
  return doubts.flatMap(([count, write]) =>
    count > 0 ? write(formatCount(count), count === 1) : [],
  );
}

/**
 * Every way in which the numbers of outcomes beside these sentences may be off. The gaps are of
 * every Congress the run read, so each is limited to what the page has that it can be about.
 */
export function nominationNotes({
  stateCounts,
  civilian,
  military,
  unknownActions,
  gaps,
}: Doubts): string[] {
  const countOf = (...states: NominationState[]) =>
    stateCounts
      .filter(({ state }) => states.includes(state))
      .reduce((sum, { count }) => sum + count, 0);
  const waiting = countOf("waiting");
  const names = gaps.unlistedIds.join(", ");
  const unlisted = Math.min(gaps.unlisted, civilian + military);
  const areAllNamed = gaps.unlistedIds.length === gaps.unlisted;
  const unlistedNames =
    names && ` (${areAllNamed ? "" : "among them "}${names})`;
  return notesOf([
    [
      waiting,
      (n, isOne) =>
        `${n} ${isOne ? "nomination waits" : "nominations wait"} for an update, so the number of any outcome, or of lists, may be up to ${n} too low.`,
    ],
    [
      Math.min(gaps.unnamed, waiting),
      (n, isOne) =>
        `Up to ${n} of these ${isOne ? "is" : "are"} no longer listed and will not be updated.`,
    ],
    [
      Math.min(gaps.lagging, waiting),
      (n) =>
        `For up to ${n} of those, Congress.gov's details were behind its own list when this site last looked. A nomination waits until they have caught up.`,
    ],
    [
      unknownActions,
      (n, isOne) =>
        `${n} of those without a final action ${isOne ? "has" : "have"} an entry in the record of a kind this site does not know, so the number without a final action may be up to ${n} too high.`,
    ],
    [
      Math.min(gaps.outcomeOnlyInText, countOf("no-final-action")),
      (n) =>
        `The latest action of up to ${n} of those without a final action reads like an outcome that the record does not mark as one.`,
    ],
    [
      Math.min(
        gaps.unknownAfterOutcome,
        countOf("confirmed", "rejected", "withdrawn", "returned"),
      ),
      (n, isOne) =>
        `Up to ${n} ${isOne ? "nomination" : "nominations"} with an outcome ${isOne ? "has" : "have"} a later entry in the record of a kind this site does not know, so that outcome may no longer hold.`,
    ],
    [
      // These are not on the page, so nothing on it limits them.
      gaps.rejected,
      (n, isOne) =>
        `Up to ${n} ${isOne ? "entry" : "entries"} in Congress.gov's list could not be read, counted over every Congress on this site, so the numbers on this page may be up to ${n} too low.`,
    ],
    [
      unlisted,
      (n, isOne) =>
        `Congress.gov no longer lists up to ${n} ${isOne ? "nomination" : "nominations"} that this site still counts${unlistedNames}, so the numbers on this page may be up to ${n} too high.`,
    ],
  ]);
}

/** The ways in which the numbers of organizations may be off. */
export function organizationNotes({
  civilian,
  withoutOrganization,
  gaps,
}: Doubts): string[] {
  return notesOf([
    [
      withoutOrganization,
      (n, isOne) =>
        `${n} civilian ${isOne ? "nomination has" : "nominations have"} no organization here and ${isOne ? "is" : "are"} in no organization's list.`,
    ],
    [
      Math.min(gaps.malformedOrganizations, civilian),
      (n, isOne) =>
        `The organization of up to ${n} ${isOne ? "nomination" : "nominations"} could not be read, so the numbers for an organization may be off by up to ${n}.`,
    ],
  ]);
}
