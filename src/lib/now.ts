/**
 * The time a page works with. Pages call this and never read the clock themselves, so the
 * browser tests can fix the time with E2E_NOW.
 */
export function now(): Date {
  const fixed = process.env.E2E_NOW;
  if (!fixed) return new Date();
  const time = new Date(fixed);
  if (Number.isNaN(time.getTime())) {
    throw new Error(
      "E2E_NOW is not a valid time, such as 2026-12-15T12:00:00Z",
    );
  }
  return time;
}
