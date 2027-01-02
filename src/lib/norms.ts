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

/**
 * Whether one value is far enough from the median to say so: at least a quarter of the median. No
 * share of a median of zero says how far something is, so nothing is far from it.
 */
export function isFarFrom(median: number, value: number): boolean {
  return median > 0 && Math.abs(value - median) >= median / 4;
}

/** A count, or a share of one. `whole` is above zero. */
export interface Fraction {
  part: number;
  whole: number;
}

/**
 * The median of some fractions and how far each is from it. The distances are compared in whole
 * numbers, because 18 and 14 of 20 are equally far from 16 of 20, but 0.9 and 0.7 are not equally
 * far from 0.8 as floating-point numbers. Null without any.
 */
export function aroundMedian(fractions: Fraction[]): {
  median: number;
  isAway: (fraction: Fraction) => boolean;
  /** Sorts the furthest first, and gives 0 for two that are equally far. */
  compare: (a: Fraction, b: Fraction) => number;
} | null {
  const sorted = fractions.toSorted(
    (a, b) => a.part * b.whole - b.part * a.whole,
  );
  const low = sorted[Math.ceil(sorted.length / 2) - 1];
  const high = sorted[Math.floor(sorted.length / 2)];
  const median = medianOf(fractions.map(({ part, whole }) => part / whole));
  if (!low || !high || median === null) return null;
  // The median is `part / whole`.
  const part =
    BigInt(low.part) * BigInt(high.whole) +
    BigInt(high.part) * BigInt(low.whole);
  const whole = 2n * BigInt(low.whole) * BigInt(high.whole);
  // The distance times `whole` and the fraction's own `whole`.
  const scaled = (fraction: Fraction) => {
    const apart = BigInt(fraction.part) * whole - part * BigInt(fraction.whole);
    return apart < 0n ? -apart : apart;
  };
  return {
    median,
    isAway: (fraction) => scaled(fraction) > 0n,
    compare: (a, b) => {
      const ofA = scaled(a) * BigInt(b.whole);
      const ofB = scaled(b) * BigInt(a.whole);
      return ofA === ofB ? 0 : ofA > ofB ? -1 : 1;
    },
  };
}

const fractionFor: Record<
  NormMeasure,
  (member: MemberVoteTally) => Fraction | null
> = {
  missed: ({ notVoting }) => ({ part: notVoting, whole: 1 }),
  "with-party": ({ withParty }) => withParty,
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
      const fraction = fractionFor[measure](member);
      return fraction ? [{ member, fraction }] : [];
    });
  const norm = aroundMedian(measured.map(({ fraction }) => fraction));
  if (!norm) return null;
  const away = measured
    .filter(({ fraction }) => norm.isAway(fraction))
    .toSorted(
      (a, b) =>
        norm.compare(a.fraction, b.fraction) ||
        a.member.name.localeCompare(b.member.name, "en-US"),
    );
  const members = away.slice(0, limit);
  const last = members.at(-1);
  if (!last) return null;
  return {
    chamber,
    measure,
    held,
    median: norm.median,
    members: members.map(({ member, fraction: { part, whole } }) => ({
      member,
      value: part / whole,
    })),
    others: away
      .slice(limit)
      .filter(({ fraction }) => norm.compare(fraction, last.fraction) === 0)
      .length,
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
