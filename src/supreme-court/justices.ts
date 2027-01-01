export interface Justice {
  title: "Chief Justice" | "Justice";
  name: string;
  /** The day of the judicial oath. */
  since: string;
  /** The last day on the Court, for one who has left. */
  until?: string;
}

/**
 * The Court's codes for who wrote an opinion, from https://www.supremecourt.gov/opinions/definitions.aspx,
 * for the justices who have written in the terms the site loads. A run fails on a code that is
 * not here, so a new justice has to be added. The days are from
 * https://www.supremecourt.gov/about/members_text.aspx. A justice who leaves keeps their line and
 * gets an `until`.
 *
 * Any change here or to `ROSTER_CHECKED_THROUGH` needs a new `JUDGMENT_RULES_VERSION`, so that the
 * stored entries are read again. A test holds the two together.
 */
export const justices: ReadonlyMap<string, Justice> = new Map<string, Justice>([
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

/**
 * The last day for which `justices` was compared with the Court. "A unanimous Court" names nobody,
 * so a decision after this day places no justice by those words: one may have left. To confirm the
 * roster, compare it with the Court's page named above and move this day.
 *
 * It is the day of the newest decision in the recorded entries, 25-459.
 */
export const ROSTER_CHECKED_THROUGH = "2026-12-09";

/** The codes of the justices on the Court on a day, as 2026-12-09. */
export const sittingOn = (day: string, roster = justices): string[] =>
  [...roster]
    .filter(
      ([, { since, until }]) =>
        since <= day && (until === undefined || day <= until),
    )
    .map(([code]) => code);

/** The code of an opinion that no justice signed. */
export const PER_CURIAM = "PC";
/** The code of a decree in a case between states, which is not an opinion. */
export const DECREE = "D";
