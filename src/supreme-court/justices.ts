/**
 * The Court's codes for who wrote an opinion, from https://www.supremecourt.gov/opinions/definitions.aspx,
 * for the justices who have written in the terms the site loads. A run fails on a code that is
 * not here, so a new justice has to be added.
 */
export const justices: ReadonlyMap<
  string,
  { title: "Chief Justice" | "Justice"; name: string }
> = new Map([
  ["R", { title: "Chief Justice", name: "Roberts" }],
  ["T", { title: "Justice", name: "Thomas" }],
  ["A", { title: "Justice", name: "Alito" }],
  ["SS", { title: "Justice", name: "Sotomayor" }],
  ["EK", { title: "Justice", name: "Kagan" }],
  ["NG", { title: "Justice", name: "Gorsuch" }],
  ["BK", { title: "Justice", name: "Kavanaugh" }],
  ["AB", { title: "Justice", name: "Barrett" }],
  ["KJ", { title: "Justice", name: "Jackson" }],
]);

/** The code of an opinion that no justice signed. */
export const PER_CURIAM = "PC";
/** The code of a decree in a case between states, which is not an opinion. */
export const DECREE = "D";
