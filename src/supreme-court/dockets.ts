/** The docket numbers in one as printed, which can name several cases. The first one leads. */
export const docketsOf = (printed: string): string[] =>
  printed.split(/[\s,;&]+|\band\b/).filter(Boolean);

/** Whether two as printed have a docket number in common. The "Orig." in "141, Orig." is none. */
export function shareDocket(a: string, b: string): boolean {
  const others = docketsOf(b);
  return docketsOf(a).some(
    (docket) => /\d/.test(docket) && others.includes(docket),
  );
}
