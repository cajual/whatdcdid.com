import { z } from "zod";
import { congressStartYear, coveredCongresses } from "../congress/congresses";
import { type Chamber, chambers } from "../db/schema";
import type { LoadCounts } from "../queries/bills";
import type { MemberRow } from "../queries/members";
import {
  chamberNames,
  formatCount,
  ordinal,
  placeName,
  places,
} from "./format";

// The addresses and the words of the members' pages. See docs/wiki/members-pages.md.

export interface MembersList {
  congress: number;
  chamber?: Chamber | undefined;
  state?: string | undefined;
}

// A value that is missing, empty, or unknown is dropped, so the list shows without it.
const membersParams = z.object({
  chamber: z.enum(chambers).optional().catch(undefined),
  state: z
    .string()
    .toUpperCase()
    .refine((code) => places.some((place) => place.code === code))
    .optional()
    .catch(undefined),
});

export function parseMembersParams(params: URLSearchParams) {
  return membersParams.parse({
    chamber: params.get("chamber"),
    state: params.get("state"),
  });
}

/** The address of the list. It leaves out the filters that are not in force. */
export function membersPath({ congress, chamber, state }: MembersList): string {
  const params = new URLSearchParams({ congress: String(congress) });
  if (chamber) params.set("chamber", chamber);
  if (state) params.set("state", state);
  return `/members?${params}`;
}

/** " of the House in the 119th Congress representing Texas." */
function scope({ congress, chamber, state }: MembersList): string {
  const body = `${ordinal(congress)} Congress`;
  const of = chamber
    ? ` of the ${chamberNames[chamber]} in the ${body}`
    : ` of the ${body}`;
  return `${of}${state ? ` representing ${placeName(state)}` : ""}.`;
}

const members = (count: number) =>
  `${formatCount(count)} ${count === 1 ? "member" : "members"}`;

/** What the list counts, such as "2 members of the 119th Congress representing Ohio." */
export function memberCountSentence(list: MembersList, total: number): string {
  return `${members(total)}${scope(list)}`;
}

/** For a Congress that has members, when none matches the filters. */
export function noMembersSentence(list: MembersList): string {
  return `This site has no members${scope(list)}`;
}

/** Explains the mark on the rows of members who left the seat shown, or null without any. */
export function noLongerServingSentence(count: number): string | null {
  if (count === 0) return null;
  return count === 1
    ? "1 member listed here no longer holds the seat shown and is marked “No longer serving”."
    : `${formatCount(count)} members listed here no longer hold the seat shown and are marked “No longer serving”.`;
}

/**
 * The members of a chamber by party, with what the count covers. In a Congress that has not
 * ended it counts those who serve now. `serving` says nothing about one that has ended, so
 * the count is then of everyone who served.
 */
export function chamberFigure(
  chamber: Chamber,
  congress: number,
  rows: Pick<MemberRow, "title" | "party" | "serving">[],
  ended: boolean,
) {
  const name = chamberNames[chamber];
  const counted = ended ? rows : rows.filter(({ serving }) => serving === true);
  const parties = Map.groupBy(counted, ({ party }) => party?.name ?? null);
  const notes = [
    ended
      ? `Everyone who served in the ${name} during the ${ordinal(congress)} Congress, which can be more people than the ${name} has seats.`
      : `People serving in the ${name} now, according to Congress.gov.`,
  ];
  const others = Map.groupBy(
    counted.flatMap(({ title }) =>
      title && title !== "Representative" && title !== "Senator" ? title : [],
    ),
    (title) => title,
  );
  if (others.size > 0) {
    const listed = [...others]
      .toSorted(([a], [b]) => a.localeCompare(b, "en-US"))
      .map(
        ([title, { length }]) => `${length} ${title}${length === 1 ? "" : "s"}`,
      );
    const several = [...others.values()].flat().length > 1;
    notes.push(
      `The count includes ${listed.join(" and ")}, who ${several ? "represent places that are not states" : "represents a place that is not a state"}.`,
    );
  }
  const unclear = ended
    ? 0
    : rows.filter(({ serving }) => serving === null).length;
  if (unclear > 0) {
    notes.push(
      `The count leaves out ${members(unclear)} whose current seat the records do not settle.`,
    );
  }
  return {
    total: counted.length,
    count: members(counted.length),
    parties: [...parties].map(([party, { length }]) => ({
      party,
      count: length,
    })),
    notes,
    /** What to show when nobody is counted. */
    empty: ended
      ? `This site has no record of anyone who served in the ${name} during the ${ordinal(congress)} Congress.`
      : `This site has no record of anyone serving in the ${name} now.`,
  };
}

/** The years of a term. One without an end year is open. */
export function termYears(startYear: number, endYear: number | null): string {
  if (endYear === null) return `From ${startYear}`;
  return startYear === endYear
    ? String(startYear)
    : `${startYear} to ${endYear}`;
}

/** What a member's counts of bills cover. */
export function countsStartSentence(): string {
  const [first] = coveredCongresses;
  return `Both counts start with the ${ordinal(first)} Congress, which began on January 3, ${congressStartYear(first)}.`;
}

/**
 * What a member's counts of bills miss, or null when nothing is waiting. A bill has no sponsor
 * or cosponsors until it is loaded, and an update that is waiting can change them.
 */
export function countsLoadedSentence({
  total,
  notLoaded,
  awaitingUpdate,
}: LoadCounts): string | null {
  const sentences = [];
  if (notLoaded > 0) {
    sentences.push(
      `This site has not yet loaded the details of ${formatCount(notLoaded)} of ${formatCount(total)} bills and resolutions, so the counts leave ${notLoaded === 1 ? "it" : "them"} out.`,
    );
  }
  if (awaitingUpdate > 0) {
    const one = awaitingUpdate === 1;
    const subject =
      notLoaded > 0
        ? `${formatCount(awaitingUpdate)} ${one ? "other" : "others"}`
        : `${formatCount(awaitingUpdate)} of ${formatCount(total)} bills and resolutions`;
    sentences.push(
      one
        ? `${subject} has an update waiting and is counted as of its last full load.`
        : `${subject} have an update waiting and are counted as of their last full load.`,
    );
  }
  return sentences.length > 0 ? sentences.join(" ") : null;
}
