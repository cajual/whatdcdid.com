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

/**
 * Who is furthest from the median on each measure, among the members listed in every vote of the
 * chamber. Someone who came late or left early had fewer votes to miss, and so had a Delegate. A
 * measure on which nobody differs from the median is left out.
 */
export function furthestFromNorm(
  chamber: Chamber,
  tallies: MemberVoteTally[],
  /** How many votes the chamber held. */
  held: number,
): Norm[] {
  const always = tallies.filter(({ votes }) => votes === held);
  return (["missed", "with-party"] as const).flatMap((measure) => {
    const measured = always.flatMap((member) => {
      const value = valueFor[measure](member);
      return value === null ? [] : { member, value };
    });
    const median = medianOf(measured.map(({ value }) => value));
    if (median === null) return [];
    const distance = Math.max(
      ...measured.map(({ value }) => Math.abs(value - median)),
    );
    if (distance === 0) return [];
    const [first, ...others] = measured
      .filter(({ value }) => Math.abs(value - median) === distance)
      .toSorted((a, b) => a.member.name.localeCompare(b.member.name, "en-US"));
    return first
      ? [{ chamber, measure, ...first, others: others.length, median }]
      : [];
  });
}
