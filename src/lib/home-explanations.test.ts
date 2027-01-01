import { expect, test } from "vitest";
import { billTypes, voteKinds } from "../db/schema";
import {
  deficitSentence,
  jointResolutionSentence,
  thresholdSentence,
  voteExplanation,
} from "./home-explanations";

const bill = {
  congress: 119,
  type: "s",
  number: 1353,
  title: "A title",
} as const;
const vote = { question: "On the Motion", subject: null, bill };

test("a joint resolution that became law is explained, and no other type", () => {
  expect(jointResolutionSentence("hjres")).toBe(
    "H.J.Res. is short for House joint resolution. This one became law in the same way as a bill.",
  );
  expect(jointResolutionSentence("sjres")).toBe(
    "S.J.Res. is short for Senate joint resolution. This one became law in the same way as a bill.",
  );
  expect(
    billTypes
      .filter((type) => jointResolutionSentence(type) !== null)
      .toSorted(),
  ).toEqual(["hjres", "sjres"]);
});

test("a vote to end debate says what it is for, also on a nomination", () => {
  for (const subject of [
    "Motion to Invoke Cloture: Motion to Concur in the House Amendments to S. 4668",
    "Motion to Invoke Cloture: Pat Doe to be Ambassador to Ireland",
    null,
  ]) {
    expect(voteExplanation({ ...vote, kind: "cloture", subject })).toBe(
      "Debate has to end before the Senate can vote on the next step.",
    );
  }
});

test.each([
  [
    "Pat Doe, of Ohio, to be Ambassador of the United States of America to Ireland",
    "ambassadors",
  ],
  ["Pat Doe to be an Ambassador at Large", "ambassadors"],
  // The post is another one, and only its rank is that of an ambassador.
  [
    "Pat Doe to be Representative to the European Union with the rank of Ambassador",
    "people to this post",
  ],
  ["Pat Doe, of Ohio, to be Secretary of Labor", "people to this post"],
])("a vote on the nomination “%s” speaks of %s", (title, whom) => {
  const subject = `Confirmation: ${title}`;
  expect(
    voteExplanation({ ...vote, kind: "nomination", bill: null, subject }),
  ).toBe(`The president nominates ${whom}, and the Senate votes on them.`);
  // An ambassador in the title of another kind of vote changes nothing.
  expect(voteExplanation({ ...vote, kind: "procedural", subject })).toBeNull();
});

test.each([
  null,
  "Confirmation: En Bloc Nominations, Pat Doe to be Ambassador",
])(
  "a nomination titled %j does not say that it is one person for one post",
  (subject) => {
    expect(
      voteExplanation({ ...vote, kind: "nomination", bill: null, subject }),
    ).toBeNull();
  },
);

test("a vote on the other chamber's changes to a bill says why it is needed", () => {
  const sentence =
    "Both chambers have to agree on the same text before a bill can go to the president.";
  const subject = "Motion to Concur in the House Amendment to S. 1353";
  const house =
    "On Motion to Suspend the Rules and Concur in the Senate Amendment";
  const senate = { ...vote, kind: "other", subject } as const;
  expect(voteExplanation(senate)).toBe(sentence);
  expect(voteExplanation({ ...senate, question: house, subject: null })).toBe(
    sentence,
  );
  // A resolution need not go to the president, and without the measure nothing says what it is.
  for (const type of [
    "hjres",
    "sjres",
    "hconres",
    "sconres",
    "hres",
    "sres",
  ] as const) {
    expect(
      voteExplanation({ ...senate, bill: { ...bill, type } }),
      type,
    ).toBeNull();
  }
  expect(voteExplanation({ ...senate, bill: null })).toBeNull();
  // Setting the motion aside accepts nothing.
  expect(
    voteExplanation({
      ...senate,
      question: "On the Motion to Table",
      subject: "Motion to Table the Motion to Concur",
    }),
  ).toBeNull();
});

test("no other kind of vote has an explanation", () => {
  const explained = voteKinds.filter(
    (kind) => voteExplanation({ ...vote, kind, subject: "A title" }) !== null,
  );
  expect(explained.toSorted()).toEqual(["cloture", "nomination"]);
});

test("only a vote to end debate that failed with more yes than no votes says what it needed", () => {
  const failed = {
    kind: "cloture",
    requirement: "3/5",
    outcome: "failed",
    yeas: 56,
    nays: 42,
  } as const;
  expect(thresholdSentence(failed)).toBe(
    "This vote to end debate needed three fifths of all senators, so it failed with 56 yes votes.",
  );
  for (const change of [
    { requirement: "1/2" },
    { requirement: null },
    { outcome: "passed" },
    { outcome: null },
    { kind: "procedural" },
    // It would have failed by a majority too.
    { yeas: 45, nays: 50 },
    { yeas: 49, nays: 49 },
  ] as const) {
    expect(thresholdSentence({ ...failed, ...change })).toBeNull();
  }
});

test("a year without a deficit has no sentence on deficits", () => {
  expect(deficitSentence(1n)).toBe(
    "A deficit is what the government paid out beyond what it took in.",
  );
  expect(deficitSentence(0n)).toBeNull();
  expect(deficitSentence(-1n)).toBeNull();
});
