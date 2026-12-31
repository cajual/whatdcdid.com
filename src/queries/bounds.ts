// Pages check their parameters before they call a query. These keep a query from failing on
// a value that was not checked, such as text with a NUL character, which Postgres rejects.

import { memberIdPattern } from "../congress/schemas";

/** The highest page of any list, far above a real one. */
export const MAX_PAGE = 10_000;

/** The page to show for the one asked for. What is not a finite number is page 1. */
export function clampPage(requested: number): number {
  if (!Number.isFinite(requested)) return 1;
  return Math.min(MAX_PAGE, Math.max(1, Math.trunc(requested)));
}

/** The largest value of a Postgres `integer`. */
const MAX_INTEGER = 2_147_483_647;

/**
 * Whether a stored Congress or bill number could be this one. Postgres rejects a query that
 * compares an `integer` column with a fraction or with a number too large for it.
 */
export function isStorable(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= MAX_INTEGER;
}

/** Whether a stored member could have this ID. Real ones have seven characters. */
export function isMemberId(value: string): boolean {
  return value.length <= 20 && memberIdPattern.test(value);
}

/** Whether a filter is absent or one of the values it can have. */
export function isFilter<Value extends string>(
  value: Value | undefined,
  known: readonly Value[],
): boolean {
  return value === undefined || known.includes(value);
}

/** Whether a value is a day that Postgres can compare with a `date`, as YYYY-MM-DD. */
export function isDate(value: string): boolean {
  // Postgres has no year 0. A day such as 30 February would be read as one in March.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "0001") return false;
  const time = Date.parse(value);
  return (
    !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value
  );
}
