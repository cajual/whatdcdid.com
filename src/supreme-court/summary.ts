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
  "argumentsUnlisted",
] as const;

export type TermCounts = Record<(typeof fields)[number], number>;

export const summarizeTerm = (term: number, counts: TermCounts) =>
  Object.fromEntries(fields.map((field) => [`${field}${term}`, counts[field]]));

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
