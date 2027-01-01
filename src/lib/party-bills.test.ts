import { expect, test } from "vitest";
import {
  committeeSentence,
  crossPartySentence,
  formatShare,
  parsePartyBillsType,
  partyBillsPath,
  stepLabel,
  stepsFor,
  undatedStepSentence,
} from "./party-bills";

test("the address names the Congress, and the type if there is one", () => {
  expect(partyBillsPath({ congress: 119 })).toBe("/bills/parties?congress=119");
  expect(partyBillsPath({ congress: 119, type: "hr" })).toBe(
    "/bills/parties?congress=119&type=hr",
  );
});

test.each([
  ["type=hr", "hr"],
  ["type=", undefined],
  ["type=nonsense", undefined],
  ["type=hr%00", undefined],
  ["", undefined],
])("?%s is read as type %s", (query, type) => {
  expect(parsePartyBillsType(new URLSearchParams(query))).toBe(type);
});

test.each([
  [
    undefined,
    [
      "Introduced",
      "Passed at least one chamber",
      "Passed the House and the Senate",
      "Sent to the president",
      "Became law",
    ],
  ],
  [
    "sjres",
    [
      "Introduced",
      "Passed at least one chamber",
      "Passed the House and the Senate",
      "Sent to the president",
      "Became law",
    ],
  ],
  [
    "hconres",
    [
      "Introduced",
      "Agreed to by at least one chamber",
      "Agreed to by the House and the Senate",
    ],
  ],
  ["sres", ["Introduced", "Agreed to"]],
] as const)(
  "for type %s the steps are the ones it can reach",
  (type, labels) => {
    expect(stepsFor(type).map((step) => stepLabel(step, type))).toEqual(labels);
  },
);

test.each([
  [0, 10, "0%"],
  [10, 10, "100%"],
  [1, 3, "33.3%"],
  [1, 2, "50%"],
  // Rounding must not turn a few into none, or nearly all into all.
  [1, 5000, "under 0.1%"],
  [4999, 5000, "over 99.9%"],
])("%i of %i is %s", (count, total, share) => {
  expect(formatShare(count, total)).toBe(share);
});

test("the sentence on committees says most only where it holds for every party", () => {
  expect(
    committeeSentence([
      { loaded: 1000, inCommittee: 900 },
      { loaded: 3, inCommittee: 2 },
    ]),
  ).toBe(
    "Most of the bills of every party are in committee: 902 of the 1,003 counted here.",
  );
  expect(
    committeeSentence([
      { loaded: 1000, inCommittee: 900 },
      { loaded: 2, inCommittee: 1 },
    ]),
  ).toBe("901 of the 1,002 bills counted here are in committee.");
  expect(committeeSentence([{ loaded: 1, inCommittee: 1 }])).toBe(
    "The one bill counted here is in committee.",
  );
  expect(committeeSentence([{ loaded: 9, inCommittee: 1 }])).toBe(
    "1 of the 9 bills counted here is in committee.",
  );
  // After the end of a Congress no bill is at that stage.
  expect(committeeSentence([{ loaded: 9, inCommittee: 0 }])).toBeNull();
  expect(committeeSentence([])).toBeNull();
});

test.each([
  [1200, 2904, "1,200 of 2,904 bills have a cosponsor from another party"],
  [1, 9, "1 of 9 bills has a cosponsor from another party"],
  [0, 1, "0 of 1 bill has a cosponsor from another party"],
  [1, 1, "1 of 1 bill has a cosponsor from another party"],
])("%i of %i bills with a cosponsor from another party", (n, m, sentence) => {
  expect(crossPartySentence(n, m)).toBe(sentence);
});

test("the step that goes by dates says how many bills it may be missing", () => {
  expect(undatedStepSentence(0)).toBeNull();
  expect(undatedStepSentence(1)).toBe(
    "1 bill may be missing from “Passed at least one chamber”, because its dates are not loaded yet.",
  );
  expect(undatedStepSentence(1200, "hres")).toBe(
    "1,200 bills may be missing from “Agreed to”, because their dates are not loaded yet.",
  );
});
