import type { Chamber } from "../db/schema";
import type { MemberVoteTally } from "../queries/member-votes";

// "Far from the norm": the member furthest from the median of their chamber. It is arithmetic on
// the table of how each member voted, and its definitions are in docs/wiki/party-votes.md.

export type NormMeasure = "missed" | "with-party";

export interface Norm {
  chamber: Chamber;
  measure: NormMeasure;
  /** The first by name of those who are equally far. */
  member: MemberVoteTally;
  /** How many others are as far from the median. */
  others: number;
  /** Votes missed, or a share from 0 to 1. */
  value: number;
  median: number;
}

/** The middle value, or the mean of the two in the middle. Null without any. */
export function medianOf(values: number[]): number | null {
  const sorted = values.toSorted((a, b) => a - b);
  const [low, high] = [
    sorted[Math.ceil(sorted.length / 2) - 1],
    sorted[Math.floor(sorted.length / 2)],
  ];
  return low === undefined || high === undefined ? null : (low + high) / 2;
}

const valueFor: Record<
  NormMeasure,
  (member: MemberVoteTally) => number | null
> = {
  missed: ({ notVoting }) => notVoting,
  "with-party": ({ withParty }) =>
    withParty && withParty.part / withParty.whole,
};

/** The members of one chamber who are furthest from its median on one measure. */
export interface NormGroup {
  chamber: Chamber;
  measure: NormMeasure;
  /** How many votes the chamber held. Everyone compared was listed in all of them. */
  held: number;
  median: number;
  /** The furthest first, and by name where they are equally far. Never empty. */
  members: { member: MemberVoteTally; value: number }[];
  /** How many more are as far from the median as the last of these. */
  others: number;
}

/**
 * Up to `limit` members who are furthest from the median, among those listed in every vote of the
 * chamber. Someone who came late or left early had fewer votes to miss, and so had a Delegate. It
 * is null when nobody differs from the median.
 */
export function furthestGroup(
  chamber: Chamber,
  measure: NormMeasure,
  tallies: MemberVoteTally[],
  held: number,
  limit: number,
): NormGroup | null {
  const measured = tallies
    .filter(({ votes }) => votes === held)
    .flatMap((member) => {
      const value = valueFor[measure](member);
      return value === null ? [] : { member, value };
    });
  const median = medianOf(measured.map(({ value }) => value));
  if (median === null) return null;
  const distance = ({ value }: { value: number }) => Math.abs(value - median);
  const away = measured
    .filter((each) => distance(each) > 0)
    .toSorted(
      (a, b) =>
        distance(b) - distance(a) ||
        a.member.name.localeCompare(b.member.name, "en-US"),
    );
  const members = away.slice(0, limit);
  const last = members.at(-1);
  if (!last) return null;
  return {
    chamber,
    measure,
    held,
    median,
    members,
    others: away
      .slice(limit)
      .filter((each) => distance(each) === distance(last)).length,
  };
}

/** The one member furthest from the median on each measure that has one. */
export function furthestFromNorm(
  chamber: Chamber,
  tallies: MemberVoteTally[],
  /** How many votes the chamber held. */
  held: number,
): Norm[] {
  return (["missed", "with-party"] as const).flatMap((measure) => {
    const group = furthestGroup(chamber, measure, tallies, held, 1);
    const [first] = group?.members ?? [];
    return group && first
      ? [
          {
            chamber,
            measure,
            ...first,
            others: group.others,
            median: group.median,
          },
        ]
      : [];
  });
}
