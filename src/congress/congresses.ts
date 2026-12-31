/** The Congresses the site covers. */
export const coveredCongresses = [119, 120] as const;

/** Noon in Washington on 3 January of the year a Congress starts, which is 17:00 UTC. */
function startOf(congress: number): number {
  return Date.UTC(1789 + 2 * (congress - 1), 0, 3, 17);
}

/** A Congress runs from noon on 3 January of an odd year to noon on 3 January two years later. */
export function congressStarted(congress: number, now: Date): boolean {
  return now.getTime() >= startOf(congress);
}

export function congressEnded(congress: number, now: Date): boolean {
  return congressStarted(congress + 1, now);
}
