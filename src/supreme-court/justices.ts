/**
 * The Court's codes for who wrote an opinion, from https://www.supremecourt.gov/opinions/definitions.aspx,
 * for the justices who have written in the terms the site loads. A run fails on a code that is
 * not here, so a new justice has to be added. `since` is the day of the judicial oath, from
 * https://www.supremecourt.gov/about/members_text.aspx. Nobody here has left the Court. When a
 * justice does, add the last day here and to `sittingOn`, or every vote after it will count them.
 */
export const justices: ReadonlyMap<
  string,
  { title: "Chief Justice" | "Justice"; name: string; since: string }
> = new Map([
  ["R", { title: "Chief Justice", name: "Roberts", since: "2005-09-29" }],
  ["T", { title: "Justice", name: "Thomas", since: "1991-10-23" }],
  ["A", { title: "Justice", name: "Alito", since: "2006-01-31" }],
  ["SS", { title: "Justice", name: "Sotomayor", since: "2009-08-08" }],
  ["EK", { title: "Justice", name: "Kagan", since: "2010-08-07" }],
  ["NG", { title: "Justice", name: "Gorsuch", since: "2017-04-10" }],
  ["BK", { title: "Justice", name: "Kavanaugh", since: "2018-10-06" }],
  ["AB", { title: "Justice", name: "Barrett", since: "2020-10-27" }],
  ["KJ", { title: "Justice", name: "Jackson", since: "2022-06-30" }],
]);

/** The codes of the justices on the Court on a day, as 2026-12-09. */
export const sittingOn = (day: string): string[] =>
  [...justices].filter(([, { since }]) => since <= day).map(([code]) => code);

/** The code of an opinion that no justice signed. */
export const PER_CURIAM = "PC";
/** The code of a decree in a case between states, which is not an opinion. */
export const DECREE = "D";
