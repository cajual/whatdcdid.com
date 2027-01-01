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
    one: "Details not loaded yet",
    many: "Details not loaded yet",
    sentence:
      "This site has these from Congress.gov's list, and still has to load what became of them.",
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

/** Every way in which the numbers of outcomes beside these sentences may be off. */
export function nominationNotes(
  {
    stateCounts,
    updatesWaiting,
    unknownActions,
    withoutOrganization,
    gaps,
  }: Pick<
    NominationsPage,
    "stateCounts" | "updatesWaiting" | "unknownActions" | "withoutOrganization"
  > & { gaps: NominationGaps },
  organization: string | undefined,
): string[] {
  const notes: string[] = [];
  const say = (
    count: number,
    write: (figure: string, isOne: boolean) => string,
  ) => {
    if (count > 0) notes.push(write(formatCount(count), count === 1));
  };
  say(
    stateCounts.find(({ state }) => state === "waiting")?.count ?? 0,
    (n, isOne) =>
      `${n} ${isOne ? "nomination still waits" : "nominations still wait"} for ${isOne ? "its" : "their"} details, so the number of any outcome, or of lists, may be up to ${n} too low.`,
  );
  say(
    updatesWaiting,
    (n, isOne) =>
      `${n} ${isOne ? "nomination has" : "nominations have"} an update on Congress.gov that is not loaded yet, so ${isOne ? "it" : "they"} may now have another outcome.`,
  );
  say(
    unknownActions,
    (n, isOne) =>
      `${n} of those without a final action ${isOne ? "has" : "have"} an entry in the record of a kind this site does not know, so the number without a final action may be up to ${n} too high.`,
  );
  say(
    gaps.rejected,
    (n, isOne) =>
      `${n} ${isOne ? "entry" : "entries"} in Congress.gov's list could not be read, so the numbers on this page may be up to ${n} too low.`,
  );
  say(
    gaps.unlisted,
    (n, isOne) =>
      `Congress.gov no longer lists ${n} ${isOne ? "nomination" : "nominations"} stored here, so the numbers on this page may be up to ${n} too high.`,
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
