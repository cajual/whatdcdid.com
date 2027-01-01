import { expect, test } from "vitest";
import { missingLists, nameList, summarizeTerm, termCounts } from "./summary";

const counts = {
  opinionsListed: 1,
  opinionsRejected: 2,
  decrees: 3,
  summariesMalformed: 4,
  citationsMalformed: 5,
  revisionsMalformed: 6,
  argumentsListed: 7,
  argumentsRejected: 8,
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

test("the lists that were not there are read for their term only", () => {
  const summary = {
    listsMissing: [nameList("arguments", 2027), nameList("opinions", 2027)],
  };
  expect(summary.listsMissing).toContain("opinions of 2027");
  expect(missingLists(summary, 2027)).toEqual(["opinions", "arguments"]);
  expect(missingLists(summary, 2026)).toEqual([]);
  expect(missingLists({}, 2027)).toEqual([]);
  expect(missingLists(null, 2027)).toEqual([]);
});
