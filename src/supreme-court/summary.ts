// What a run of the `supreme-court` source says about each term it read. The names carry the
// term, because one run reads two and a page shows one.

const fields = [
  "opinionsListed",
  "opinionsRejected",
  "decrees",
  "summariesMalformed",
  "citationsMalformed",
  "revisionsMalformed",
  "argumentsListed",
  "argumentsRejected",
] as const;

export type TermCounts = Record<(typeof fields)[number], number>;

export const summarizeTerm = (term: number, counts: TermCounts) =>
  Object.fromEntries(fields.map((field) => [`${field}${term}`, counts[field]]));

export type CourtList = "opinions" | "arguments";

/** How the summary names a list that was not there, under `listsMissing`. */
export const nameList = (list: CourtList, term: number): string =>
  `${list} of ${term}`;

/** The lists of a term that the Court's site did not have in a run. */
export function missingLists(
  summary: Record<string, unknown> | null,
  term: number,
): CourtList[] {
  const missing = summary?.listsMissing;
  if (!Array.isArray(missing)) return [];
  return (["opinions", "arguments"] as const).filter((list) =>
    missing.includes(nameList(list, term)),
  );
}

/** The counts of a term in the summary of a run, or null if that run did not read the term. */
export function termCounts(
  summary: Record<string, unknown> | null,
  term: number,
): TermCounts | null {
  if (summary?.[`opinionsListed${term}`] === undefined) return null;
  return Object.fromEntries(
    fields.map((field) => [field, Number(summary[`${field}${term}`] ?? 0)]),
  ) as TermCounts;
}
