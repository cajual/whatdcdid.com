import type { Chamber } from "../db/schema";
import type { MemberRow } from "../queries/members";
import { formatCount, ordinal, placeName } from "./format";
import type { Fact } from "./home-facts";

// What the members list shows besides its figures and its rows. The rules are in
// docs/wiki/members-pages.md.

/** How many of these members no longer hold the seat shown. Nobody does after the Congress. */
export function leftCount(
  members: Pick<MemberRow, "serving">[],
  ended: boolean,
): number {
  return ended ? 0 : members.filter(({ serving }) => serving === false).length;
}

/** The line under the large number of the title, or null if all of them hold the seat shown. */
export function leftSentence(total: number, left: number): string | null {
  // With one member, "of them" has nothing to count. The row has the mark.
  if (left === 0 || total === 1) return null;
  return `${formatCount(left)} of them no longer ${left === 1 ? "holds" : "hold"} the seat shown.`;
}

/**
 * The members by the first letter of the last name, in the order of the list. The letter is null
 * for those without a last name. An accent does not make a letter of its own.
 */
export function byLetter<Row extends Pick<MemberRow, "lastName">>(
  members: Row[],
): [letter: string | null, members: Row[]][] {
  return [
    ...Map.groupBy(
      members,
      ({ lastName }) =>
        lastName?.normalize("NFD").charAt(0).toUpperCase() || null,
    ),
  ];
}

/**
 * The state with the most members of the House, of those that the House's figure counts. Null on a
 * tie, and when a member whose seat is not known could change the answer.
 */
export function largestStateFact(
  congress: number,
  house: Pick<MemberRow, "stateCode" | "serving">[],
  ended: boolean,
): Fact | null {
  const counted = ended ? house : house.filter(({ serving }) => serving);
  if (
    counted.some(({ stateCode }) => stateCode === null) ||
    (!ended && house.some(({ serving }) => serving === null))
  ) {
    return null;
  }
  const [first, second] = [
    ...Map.groupBy(counted, ({ stateCode }) => stateCode),
  ].toSorted(([, a], [, b]) => b.length - a.length);
  if (!first?.[0] || first[1].length < 2) return null;
  if (first[1].length === second?.[1].length) return null;
  const [code, { length }] = first;
  return {
    figure: formatCount(length),
    text: ended
      ? `of the ${formatCount(counted.length)} people who served in the House during the ${ordinal(congress)} Congress represented ${placeName(code)}. No other state or territory had as many.`
      : `of the ${formatCount(counted.length)} members now in the House represent ${placeName(code)}. No other state or territory has as many.`,
  };
}

/** Who has a term in each chamber in the same Congress, or null if nobody has. */
export function bothChambersFact(
  congress: number,
  byChamber: Record<Chamber, Pick<MemberRow, "bioguideId" | "name">[]>,
  ended: boolean,
): Fact | null {
  const senators = new Set(
    byChamber.senate.map(({ bioguideId }) => bioguideId),
  );
  const both = byChamber.house.filter(({ bioguideId }) =>
    senators.has(bioguideId),
  );
  const [first] = both;
  if (!first) return null;
  const one = both.length === 1;
  const served = ended ? "served" : `${one ? "has" : "have"} served`;
  return {
    figure: formatCount(both.length),
    text: `${one ? "member" : "members"} ${served} in both the House and the Senate during the ${ordinal(congress)} Congress${one ? `: ${first.name}` : ""}.`,
  };
}
