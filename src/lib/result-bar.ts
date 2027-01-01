import type { CastGroup } from "./votes";

/** Every value is a share of the bar's width, from 0 to 100. */
export interface ResultScale {
  yes: number;
  no: number;
  /** Where the line stands that yes had to pass or reach, if the record says. */
  needed: number | null;
}

// The requirements that the site has a sentence for, in `requirementLine`.
const shares: Record<string, { share: number; ofEveryone: boolean }> = {
  "1/2": { share: 1 / 2, ofEveryone: false },
  "2/3": { share: 2 / 3, ofEveryone: false },
  // Of all senators, so the bar has to stand for all of them too.
  "3/5": { share: 3 / 5, ofEveryone: true },
};

/** Null without a yes or a no, as when nobody voted on a side. */
export function resultScale(
  groups: Pick<CastGroup, "key" | "total">[],
  requirement: string | null,
): ResultScale | null {
  const totalOf = (key: string) =>
    groups.find((group) => group.key === key)?.total ?? 0;
  const yes = totalOf("yea");
  const no = totalOf("nay");
  if (yes + no === 0) return null;
  const needed = requirement === null ? undefined : shares[requirement];
  const whole = needed?.ofEveryone
    ? groups.reduce((sum, { total }) => sum + total, 0)
    : yes + no;
  return {
    yes: (100 * yes) / whole,
    no: (100 * no) / whole,
    needed: needed ? 100 * needed.share : null,
  };
}
