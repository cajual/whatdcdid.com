import { expect, test } from "vitest";
import { summarizeTerm, termCounts } from "./summary";

const counts = {
  opinionsListed: 1,
  opinionsRejected: 2,
  decrees: 3,
  summariesMalformed: 4,
  citationsMalformed: 5,
  revisionsMalformed: 6,
  argumentsListed: 7,
  argumentsRejected: 8,
  argumentsUnlisted: 9,
};

test("the counts of a term are read from a summary as they were written", () => {
  const summary = {
    ...summarizeTerm(2026, counts),
    ...summarizeTerm(2025, { ...counts, decrees: 0 }),
    requests: 4,
  };
  expect(summary).toMatchObject({ opinionsListed2026: 1, decrees2025: 0 });
  expect(termCounts(summary, 2026)).toEqual(counts);
  expect(termCounts(summary, 2025)).toEqual({ ...counts, decrees: 0 });
});

test("a term that the run did not read has no counts", () => {
  expect(termCounts(summarizeTerm(2026, counts), 2027)).toBeNull();
  expect(termCounts({}, 2026)).toBeNull();
  expect(termCounts(null, 2026)).toBeNull();
});
