/** The Congresses the site covers, oldest first. */
export const coveredCongresses = [119, 120] as const;

/** The year in which a Congress starts, on 3 January. The one before it ends that day. */
export function congressStartYear(congress: number): number {
  return 1789 + 2 * (congress - 1);
}

/** Noon in Washington on 3 January of the year a Congress starts, which is 17:00 UTC. */
function startOf(congress: number): number {
  return Date.UTC(congressStartYear(congress), 0, 3, 17);
}

/** A Congress runs from noon on 3 January of an odd year to noon on 3 January two years later. */
export function congressStarted(congress: number, now: Date): boolean {
  return now.getTime() >= startOf(congress);
}

export function congressEnded(congress: number, now: Date): boolean {
  return congressStarted(congress + 1, now);
}

/** The covered Congresses a reader can choose from, oldest first. */
export function startedCongresses(now: Date): number[] {
  return coveredCongresses.filter((congress) => congressStarted(congress, now));
}

/** The newest covered Congress that has started, which is the one a page shows by default. */
export function currentCongress(now: Date): number {
  return startedCongresses(now).at(-1) ?? coveredCongresses[0];
}
