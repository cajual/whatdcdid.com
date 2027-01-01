import { describe, expect, test } from "vitest";
import { explainerSchema, opinionKey } from "./explainers";

const valid = {
  inOneSentence: "The Court decided that the law covers this sale.",
  whatHappened: [
    "A buyer sued a shop.",
    "The question was what the law covers.",
  ],
  whatTheCourtDecided: ["The law covers the sale.", "The case goes back."],
  whatItMeans: ["A buyer like this one can sue under the law."],
  precedent: "Lower courts must read the law this way.",
  overruled: null,
  termsExplained: [{ term: "Remand", meaning: "To send a case back." }],
};
const sentences = (count: number) =>
  Array.from({ length: count }, (_, index) => `Sentence ${index}.`);
const accepts = (changes: object) =>
  explainerSchema.safeParse({ ...valid, ...changes }).success;

test("the key of an opinion is its term and number", () => {
  expect(opinionKey({ term: 2026, rNumber: 3 })).toBe("2026-3");
});

test("accepts a full explanation, and one of an opinion that sets no rule", () => {
  expect(accepts({})).toBe(true);
  expect(
    accepts({ whatItMeans: [], precedent: null, termsExplained: [] }),
  ).toBe(true);
  expect(accepts({ overruled: ["Roe v. Wade"] })).toBe(true);
});

describe("rejects", () => {
  test.each<[string, object]>([
    [
      "a first sentence over 240 characters",
      { inOneSentence: "a".repeat(241) },
    ],
    ["one sentence on what happened", { whatHappened: sentences(1) }],
    ["five sentences on the decision", { whatTheCourtDecided: sentences(5) }],
    ["five effects", { whatItMeans: sentences(5) }],
    ["six terms", { termsExplained: Array(6).fill(valid.termsExplained[0]) }],
    ["an empty text", { precedent: "" }],
    ["a text of spaces", { precedent: "  " }],
    ["an empty list of overruled decisions", { overruled: [] }],
    // Postgres cannot store these two.
    ["half a surrogate pair", { precedent: "A\ud800" }],
    ["a NUL", { precedent: "A\u0000B" }],
    ["a line break", { inOneSentence: "One.\nTwo." }],
    ["an address", { whatItMeans: ["Go to https://example.test/ now."] }],
    ["an address without a scheme", { precedent: "See WWW.example.test." }],
    ["a missing part", { overruled: undefined }],
  ])("%s", (_case, changes) => {
    expect(accepts(changes)).toBe(false);
  });
});
