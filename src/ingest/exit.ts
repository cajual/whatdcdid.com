import type { RunResult } from "./types";

// A service can be down for an hour or two, and the next run then catches up. Runs start every
// 30 minutes, so a source without a success for this long has failed about 12 times.
const recentSuccessMs = 6 * 60 * 60 * 1000;

/**
 * Decides whether the command ends with exit code 0. A failure does not count if an outside
 * service was unavailable and its source has succeeded lately; docs/wiki/architecture.md says
 * why. `notes` has a sentence for the log on each such failure, by source.
 */
export function judgeResults(
  results: RunResult[],
  successes: { source: string; finishedAt: Date | null }[],
  now: Date,
): { isOk: boolean; notes: Map<string, string> } {
  const notes = new Map<string, string>();
  let isOk = true;
  for (const { source, status, isTransient } of results) {
    if (status !== "failed") continue;
    const last = successes.find((row) => row.source === source)?.finishedAt;
    if (
      isTransient &&
      last &&
      now.getTime() - last.getTime() <= recentSuccessMs
    ) {
      const time = last.toISOString().replace(/\.\d+Z$/, "Z");
      notes.set(
        source,
        `the outside service was unavailable, and ${source} last succeeded at ${time}, so this failure does not set the exit code`,
      );
    } else {
      isOk = false;
    }
  }
  return { isOk, notes };
}
