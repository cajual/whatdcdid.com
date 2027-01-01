import { expect, test } from "vitest";
import { readJudgment } from "../supreme-court/judgment";
import {
  lineup,
  lineupGap,
  otherCasesSentence,
  prevailing,
  resultCounts,
  resultGap,
  resultLine,
  resultWord,
  resultWords,
  splitCounts,
  splitSentence,
} from "./court-results";

const judgment = {
  result: "reversed" as const,
  isRemanded: true,
  prevailingParty: "petitioner" as const,
  majorityCount: 9,
  dissentCount: 0,
  entryText: "Judgment REVERSED and case REMANDED.",
  docketUrl: "https://www.supremecourt.gov/docket/a.html",
};
const opinion = {
  docketNumber: "25-459",
  caseName: "Salazar v. Paramount Global",
  authorCode: "NG",
  judgment,
  positions: [],
};
type Changes = Partial<typeof judgment> | Record<string, unknown>;
const judged = (changes: Changes) => ({
  ...opinion,
  judgment: { ...judgment, ...changes } as typeof judgment,
});

test.each([
  ["affirmed", false, "Affirmed"],
  ["reversed", true, "Reversed, and sent back to the court below"],
  ["vacated", true, "Vacated, and sent back to the court below"],
  ["dismissed", false, "Dismissed"],
  ["mixed", false, "Mixed result"],
  [
    "mixed",
    true,
    "Mixed result, with at least part sent back to the court below",
  ],
  ["affirmed", null, "Affirmed"],
] as const)("%s with remanded %j reads %j", (result, isRemanded, words) => {
  expect(resultLine(result, isRemanded)).toBe(words);
});

test("a side that the record favours is named, with what its word means", () => {
  expect(prevailing(opinion)).toEqual({
    name: "Salazar",
    sentence:
      "The Court ruled for the petitioner, the side that asked it to review the case.",
  });
  expect(
    prevailing(judged({ result: "affirmed", prevailingParty: "respondent" })),
  ).toEqual({
    name: "Paramount Global",
    sentence:
      "The Court ruled for the respondent, the side opposite the one that asked it to review the case.",
  });
  expect(prevailing(judged({ prevailingParty: "appellant" }))).toMatchObject({
    name: "Salazar",
    sentence:
      "The Court ruled for the appellant, the side that appealed to it.",
  });
  expect(prevailing(judged({ prevailingParty: "appellee" }))).toMatchObject({
    name: "Paramount Global",
    sentence:
      "The Court ruled for the appellee, the side opposite the one that appealed to it.",
  });
  // A name that does not have two sides is not taken apart.
  for (const caseName of ["In re Smith", "A v. B v. C"]) {
    expect(prevailing({ ...opinion, caseName })?.name).toBeNull();
  }
});

test.each([
  [
    "vacated",
    "This site names no winner, because setting a judgment aside does not by itself say which side is right.",
  ],
  [
    "mixed",
    "This site names no winner, because no single result covers everything the Court decided here.",
  ],
  [
    "dismissed",
    "The Court did not decide this for either side, because it ended its review without ruling on the judgment.",
  ],
  [
    "reversed",
    "This site names no winner here, because its rules cannot settle from the docket entry which side this result favors.",
  ],
])("a %s judgment without a side names no winner", (result, sentence) => {
  const shown = prevailing(judged({ result, prevailingParty: null }));
  expect(shown).toEqual({ name: null, sentence });
  expect(sentence).not.toMatch(/\bwon\b/);
});

test("without a result nothing is said about a winner, only why it is missing", () => {
  const none = { result: null, isRemanded: null, prevailingParty: null };
  const application = { ...judged(none), docketNumber: "26A560" };
  expect(prevailing(application)).toBeNull();
  expect(prevailing({ ...opinion, judgment: null })).toBeNull();
  expect(resultGap(opinion)).toBeNull();
  expect(resultGap(application)).toBe(
    "An application asks for an order and not for a judgment, so this opinion has no result such as “affirmed” or “reversed”.",
  );
  expect(resultGap(judged(none))).toBe(
    "This site could not read the result in the Court's docket entry.",
  );
  expect(resultGap({ ...opinion, judgment: null })).toBe(
    "This site has no reading of the Court's docket entry for this opinion yet, so it shows no result and no votes.",
  );
});

test("the first docket number says whether an opinion is on an application", () => {
  const both = {
    ...judged({ result: null, majorityCount: null, dissentCount: null }),
    docketNumber: "25-100 and 25A200",
  };
  expect(resultGap(both)).toBe(
    "This site could not read the result in the Court's docket entry.",
  );
  expect(lineupGap(both)).toBe(
    "This site could not read from the docket where every justice stood.",
  );
  expect(resultCounts([both])).toMatchObject({ applications: 0, unread: 1 });
});

test("a judgment reversed in part, with nothing else, is not said to have several results", () => {
  const docketNumber = "24-5774";
  const entryText =
    "Adjudged to be REVERSED IN PART and case REMANDED. Jackson, J., delivered the opinion of the Court with respect to Parts I, II, III, IV-A, and IV-B, and an opinion with respect to Part IV-C, in which Roberts, C. J., and Sotomayor and Kagan, JJ., joined. Gorsuch, J., filed an opinion concurring in part.";
  const { result, isRemanded, prevailingParty } = readJudgment(entryText, {
    docketNumber,
    decidedOn: "2026-01-14",
    authorCode: "KJ",
    filer: "petitioner",
  });
  expect(result).toBe("mixed");
  const barrett = {
    ...judged({ result, isRemanded, prevailingParty, entryText }),
    docketNumber,
  };
  expect(resultLine("mixed", isRemanded)).not.toMatch(/a case/);
  expect(resultWords.mixed.meaning).toMatch(/for only part of a judgment, or/);
  expect(prevailing(barrett)?.sentence).not.toMatch(/more than one/);
  expect(otherCasesSentence(barrett)).toBeNull();
});

test("the split names what it counts, and is missing if a count is", () => {
  expect(splitSentence(judgment)).toBe(
    "9 justices voted for the judgment and none against it.",
  );
  expect(
    splitSentence({ ...judgment, majorityCount: 6, dissentCount: 3 }),
  ).toBe("6 justices voted for the judgment and 3 against it.");
  expect(
    splitSentence({ ...judgment, majorityCount: null, dissentCount: null }),
  ).toBeNull();
});

test("the justices are grouped by position, the Chief Justice first and then by time served", () => {
  expect(
    lineup([
      { justiceCode: "KJ", position: "dissented" },
      { justiceCode: "NG", position: "majority" },
      { justiceCode: "T", position: "majority" },
      { justiceCode: "R", position: "majority" },
      { justiceCode: "A", position: "did-not-take-part" },
    ]),
  ).toEqual([
    { position: "majority", codes: ["R", "T", "NG"] },
    { position: "dissented", codes: ["KJ"] },
    { position: "did-not-take-part", codes: ["A"] },
  ]);
});

test("a missing line-up is explained only by what is stored", () => {
  expect(
    lineupGap({
      ...opinion,
      positions: [{ justiceCode: "NG", position: "majority" }],
    }),
  ).toBeNull();
  expect(lineupGap(opinion)).toBe(
    "This site could not read from the docket where every justice stood.",
  );
  expect(lineupGap({ ...opinion, docketNumber: "25A312" })).toBe(
    "This site does not show where the justices stood on an application.",
  );
  expect(lineupGap({ ...opinion, authorCode: "PC" })).toBe(
    "The docket does not say where every justice stood on an unsigned opinion.",
  );
  // The sentence on the result says it already.
  expect(lineupGap({ ...opinion, judgment: null })).toBeNull();
});

test("a result is given its docket number if the entry points to another case", () => {
  expect(otherCasesSentence(opinion)).toBeNull();
  const vided = judged({ entryText: "Judgment REVERSED. VIDED." });
  expect(otherCasesSentence(vided)).toBe(
    "This is from the docket of No. 25-459. The result of another case decided with it can be different.",
  );
  expect(resultWord(opinion)).toBe("Reversed");
  expect(resultWord(vided)).toBe("Reversed in No. 25-459");
  expect(resultWord({ ...opinion, judgment: null })).toBeNull();
  // The mix is then between the cases, so it is not the result of one of them.
  const mixed = {
    ...judged({
      result: "mixed",
      entryText:
        "Judgment REVERSED and case REMANDED. No. 25-567, adjudged to be affirmed. VIDED.",
    }),
    docketNumber: "25-406",
  };
  expect(otherCasesSentence(mixed)).toBe(
    "This is from the docket of No. 25-406, whose entry can cover several cases decided together.",
  );
  expect(resultWord(mixed)).toBe("Mixed result");
});

test("the term's results and splits add up to what each has read", () => {
  const split = (majorityCount: number | null, dissentCount: number | null) =>
    judged({ majorityCount, dissentCount });
  const opinions = [
    split(9, 0),
    split(6, 3),
    split(6, 3),
    split(8, 0),
    judged({ result: "vacated", majorityCount: null, dissentCount: null }),
    { ...judged({ result: null, isRemanded: null }), docketNumber: "26A1" },
    { ...opinion, judgment: null },
  ].map((each, index) =>
    index === 5
      ? {
          ...each,
          judgment: each.judgment && {
            ...each.judgment,
            majorityCount: null,
            dissentCount: null,
          },
        }
      : each,
  );
  const results = resultCounts(opinions);
  expect(results).toMatchObject({
    read: 5,
    sentBack: 5,
    applications: 1,
    unread: 1,
  });
  expect(results.rows.map(({ result, count }) => [result, count])).toEqual([
    ["affirmed", 0],
    ["reversed", 4],
    ["vacated", 1],
    ["dismissed", 0],
    ["mixed", 0],
  ]);
  expect(splitCounts(opinions)).toEqual({
    read: 4,
    rows: [
      { forJudgment: 9, against: 0, count: 1 },
      { forJudgment: 8, against: 0, count: 1 },
      { forJudgment: 6, against: 3, count: 2 },
    ],
  });
});
