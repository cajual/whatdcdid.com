// When to ask again for a docket page that gave no entry. It is carried from run to run in the
// summary, as one line for each opinion. docs/wiki/integration-supreme-court.md gives the reasons.

const hour = 60 * 60 * 1000;
export const day = 24 * hour;
/**
 * After the first failure, the second, and so on. The last one holds for all that follow. After a
 * temporary failure it is the one before, so that there are two requests without a wait.
 */
const waits = [0, 3 * hour, day, 7 * day];
/** The most lines kept. Two terms have about 150 opinions. */
export const maxFailed = 200;

export interface Failed {
  /** The opinion, such as `2026-3`. */
  label: string;
  /** One of our own words or an HTTP status, never text of a page. */
  reason: string;
  /** How often in a row. A refusal is not counted, so this can be 0. */
  count: number;
  notBefore: Date;
}

/** One more failure to get or read the page. */
export function afterFailure(
  label: string,
  reason: string,
  before: Failed | undefined,
  now: Date,
  { isTemporary = false } = {},
): Failed {
  const count = (before?.count ?? 0) + 1;
  const step = isTemporary ? count - 1 : count;
  const wait = waits[Math.min(step, waits.length) - 1] ?? 0;
  return {
    label,
    reason,
    count,
    notBefore: new Date(now.getTime() + wait),
  };
}

export const formatFailed = ({ label, reason, count, notBefore }: Failed) =>
  `${label}: ${reason}; ${count}; ${notBefore.toISOString()}`;

/** Null for a line that is not one of ours, which is then as if it had not failed. */
export function parseFailed(line: string): Failed | null {
  const [, label, reason, count = "1", time] =
    /^(\d+-\d+): ([^;]+)(?:; (\d+); ([^;]+))?$/.exec(line) ?? [];
  // Runs before 2027-01-01 wrote no count and no time.
  const notBefore = new Date(time ?? 0);
  return label && reason && !Number.isNaN(notBefore.getTime())
    ? { label, reason, count: Number(count), notBefore }
    : null;
}

/**
 * At most `maxFailed`, in their order. Those with the earliest times are left out. The next run
 * asks for them as if they had not failed.
 */
export function keepFailed(all: Failed[]): Failed[] {
  const kept = new Set(
    all
      .toSorted((a, b) => b.notBefore.getTime() - a.notBefore.getTime())
      .slice(0, maxFailed),
  );
  return all.filter((failed) => kept.has(failed));
}
