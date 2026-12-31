/**
 * The time a page works with. Pages call this and never read the clock themselves, so the
 * browser tests can fix the time with E2E_NOW.
 */
export function now(): Date {
  const fixed = process.env.E2E_NOW;
  return fixed ? new Date(fixed) : new Date();
}
