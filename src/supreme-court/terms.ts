// The Supreme Court's year is its October Term. It is named for the year it begins in, and runs
// from the first Monday of October to the day before the next one.

/** The day a term begins, as 2026-10-05. */
export function termStart(term: number): string {
  const weekday = new Date(Date.UTC(term, 9, 1)).getUTCDay();
  const day = 1 + ((8 - weekday) % 7);
  return `${term}-10-${String(day).padStart(2, "0")}`;
}

/** The last day of a term, which is the day before the next begins. */
export function termEnd(term: number): string {
  const next = new Date(termStart(term + 1));
  next.setUTCDate(next.getUTCDate() - 1);
  return next.toISOString().slice(0, 10);
}

/** Whether a day, as 2026-12-09, is in the term. */
export function isInTerm(day: string, term: number): boolean {
  return day >= termStart(term) && day < termStart(term + 1);
}

// This locale writes a day as 2026-10-05.
const courtDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The day it is in Washington at a time, as 2026-10-05. */
export const dayInWashington = (now: Date): string => courtDay.format(now);

/** The term in progress at a time, by the day it is in Washington. */
export function currentTerm(now: Date): number {
  const day = dayInWashington(now);
  const year = Number(day.slice(0, 4));
  return isInTerm(day, year) ? year : year - 1;
}
