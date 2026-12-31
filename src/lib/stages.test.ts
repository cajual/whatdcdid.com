import { describe, expect, test } from "vitest";
import { isConstitutionalAmendment } from "../congress/bill-stage";
import { type BillType, billStages, billTypes } from "../db/schema";
import {
  type DisplayStage,
  displayStage,
  stageLabel,
  stageSteps,
  whatHappened,
} from "./stages";

const withoutStage = ["none", "not-loaded", "no-actions"] as const;
const displayStages: DisplayStage[] = [...billStages, ...withoutStage];

describe("displayStage", () => {
  const loaded = {
    stage: "in-committee",
    detailVersion: "v1",
    latestActionDate: "2025-01-03",
  } as const;

  test("is the stored stage of a loaded bill", () => {
    expect(displayStage(loaded)).toBe("in-committee");
  });

  test("is none when the actions settle nothing", () => {
    expect(displayStage({ ...loaded, stage: null })).toBe("none");
  });

  test("is no-actions for a reserved number, though it is stored as introduced", () => {
    expect(
      displayStage({ ...loaded, stage: "introduced", latestActionDate: null }),
    ).toBe("no-actions");
  });

  test.each(["2025-01-03", null])(
    "is not-loaded without the detail, with the latest action %s",
    (latestActionDate) => {
      expect(
        displayStage({ stage: null, detailVersion: null, latestActionDate }),
      ).toBe("not-loaded");
    },
  );
});

test("the constitutional amendment rule reads the type and the title", () => {
  const title =
    "Proposing an amendment to the Constitution of the United States.";
  expect(isConstitutionalAmendment("hjres", title)).toBe(true);
  expect(isConstitutionalAmendment("sjres", title)).toBe(true);
  expect(isConstitutionalAmendment("hres", title)).toBe(false);
  expect(isConstitutionalAmendment("hjres", "Making appropriations.")).toBe(
    false,
  );
});

const generalLabels: Record<DisplayStage, string> = {
  introduced: "Introduced",
  "in-committee": "In committee",
  "passed-house": "Passed the House",
  "passed-senate": "Passed the Senate",
  "failed-house": "Failed a House vote",
  "failed-senate": "Failed a Senate vote",
  "chambers-disagree": "House and Senate versions differ",
  "passed-both": "Passed the House and the Senate",
  "to-president": "Sent to the president",
  law: "Became law",
  vetoed: "Vetoed",
  "veto-overridden": "Became law over a veto",
  "pocket-vetoed": "Pocket vetoed",
  "sent-to-states": "Passed by Congress as a proposed amendment",
  "agreed-to": "Agreed to",
  died: "Unfinished when the Congress ended",
  none: "No stage determined",
  "not-loaded": "Waiting to be loaded",
  "no-actions": "No actions recorded",
};
const concurrentLabels = {
  ...generalLabels,
  "passed-house": "Agreed to by the House",
  "passed-senate": "Agreed to by the Senate",
};

describe("stageLabel", () => {
  test.each(displayStages)(
    "without a type gives the general label of %s",
    (stage) => {
      expect(stageLabel(stage)).toBe(generalLabels[stage]);
    },
  );

  test.each(billTypes)("gives the label of every stage for %s", (type) => {
    const isConcurrent = type === "hconres" || type === "sconres";
    const expected = isConcurrent ? concurrentLabels : generalLabels;
    for (const stage of displayStages) {
      expect(stageLabel(stage, type), stage).toBe(expected[stage]);
    }
  });

  test("gives no two stages the same label", () => {
    for (const type of [undefined, ...billTypes]) {
      const labels = displayStages.map((stage) => stageLabel(stage, type));
      expect(new Set(labels).size).toBe(displayStages.length);
    }
  });
});

/** The steps on one line: + done, > current, x ended, and nothing for one not reached. */
function steps(type: BillType, stage: DisplayStage, isAmendment = false) {
  const marks = { done: "+", current: ">", ended: "x", todo: "" };
  return stageSteps({ type, isAmendment }, stage)
    .map(({ label, state }) => marks[state] + label)
    .join(" ");
}

type Expected = Partial<Record<DisplayStage, string>>;

const houseBill: Expected = {
  introduced: ">Introduced Committee House Senate President Law",
  "in-committee": "+Introduced >Committee House Senate President Law",
  "passed-house": "+Introduced >House Senate President Law",
  "failed-house": "+Introduced xHouse Senate President Law",
  "failed-senate": "+Introduced +House xSenate President Law",
  "chambers-disagree": "+Introduced +House >Senate President Law",
  "passed-both": "+Introduced +House >Senate President Law",
  "to-president": "+Introduced +House +Senate >President Law",
  law: "+Introduced +House +Senate +President >Law",
  vetoed: "+Introduced +House +Senate xPresident Law",
  "veto-overridden": "+Introduced +House +Senate +President >Law",
  "pocket-vetoed": "+Introduced +House +Senate xPresident Law",
};
const houseConcurrent: Expected = {
  introduced: ">Introduced Committee House Senate",
  "in-committee": "+Introduced >Committee House Senate",
  "passed-house": "+Introduced >House Senate",
  "failed-house": "+Introduced xHouse Senate",
  "failed-senate": "+Introduced +House xSenate",
  "chambers-disagree": "+Introduced +House >Senate",
  "agreed-to": "+Introduced +House >Senate",
};
const houseSimple: Expected = {
  introduced: ">Introduced Committee House",
  "in-committee": "+Introduced >Committee House",
  "failed-house": "+Introduced xHouse",
  "agreed-to": "+Introduced >House",
};
const houseAmendment: Expected = {
  introduced: ">Introduced Committee House Senate States",
  "in-committee": "+Introduced >Committee House Senate States",
  "passed-house": "+Introduced >House Senate States",
  "failed-house": "+Introduced xHouse Senate States",
  "failed-senate": "+Introduced +House xSenate States",
  "chambers-disagree": "+Introduced +House >Senate States",
  "sent-to-states": "+Introduced +House >Senate States",
  // A law number outranks the title, as in deriveStage.
  law: "+Introduced +House +Senate +President >Law",
  "veto-overridden": "+Introduced +House +Senate +President >Law",
};

/** The same steps for a measure that starts in the Senate. */
function fromSenate(expected: Expected): Expected {
  const swap = (text: string) =>
    text.replace(/house|senate/gi, (chamber) => {
      const other = {
        house: "senate",
        senate: "house",
        House: "Senate",
        Senate: "House",
      };
      return other[chamber as keyof typeof other];
    });
  return Object.fromEntries(
    Object.entries(expected).map(([stage, line]) => [swap(stage), swap(line)]),
  );
}

const paths: Record<BillType, Expected> = {
  hr: houseBill,
  s: fromSenate(houseBill),
  hjres: houseBill,
  sjres: fromSenate(houseBill),
  hconres: houseConcurrent,
  sconres: fromSenate(houseConcurrent),
  hres: houseSimple,
  sres: fromSenate(houseSimple),
};

describe("stageSteps", () => {
  // A stage left out above is off the path, or is one that shows no tracker.
  test.each(billTypes)("follows the path of %s at every stage", (type) => {
    for (const stage of displayStages) {
      expect(steps(type, stage), stage).toBe(paths[type][stage] ?? "");
    }
  });

  test("follows the path of a constitutional amendment at every stage", () => {
    for (const stage of displayStages) {
      expect(steps("hjres", stage, true), stage).toBe(
        houseAmendment[stage] ?? "",
      );
      expect(steps("sjres", stage, true), stage).toBe(
        fromSenate(houseAmendment)[stage] ?? "",
      );
    }
  });
});

describe("whatHappened", () => {
  const sentences: Record<
    (typeof billStages)[number],
    [bill: string, concurrent: string]
  > = {
    introduced: [
      "H.R. 5 was introduced in the House.",
      "S.Con.Res. 5 was introduced in the Senate.",
    ],
    "in-committee": [
      "H.R. 5 is in committee in the House.",
      "S.Con.Res. 5 is in committee in the Senate.",
    ],
    "passed-house": [
      "The House passed H.R. 5.",
      "The House agreed to S.Con.Res. 5.",
    ],
    "passed-senate": [
      "The Senate passed H.R. 5.",
      "The Senate agreed to S.Con.Res. 5.",
    ],
    "failed-house": [
      "H.R. 5 failed a vote in the House.",
      "S.Con.Res. 5 failed a vote in the House.",
    ],
    "failed-senate": [
      "H.R. 5 failed a vote in the Senate.",
      "S.Con.Res. 5 failed a vote in the Senate.",
    ],
    "chambers-disagree": [
      "The House and the Senate passed different versions of H.R. 5.",
      "The House and the Senate agreed to different versions of S.Con.Res. 5.",
    ],
    "passed-both": [
      "The House and the Senate passed the same version of H.R. 5.",
      "The House and the Senate agreed to the same version of S.Con.Res. 5.",
    ],
    "to-president": [
      "Congress sent H.R. 5 to the president.",
      "Congress sent S.Con.Res. 5 to the president.",
    ],
    law: ["H.R. 5 became law.", "S.Con.Res. 5 became law."],
    vetoed: [
      "The president vetoed H.R. 5.",
      "The president vetoed S.Con.Res. 5.",
    ],
    "veto-overridden": [
      "H.R. 5 became law after the House and the Senate voted to override the president's veto.",
      "S.Con.Res. 5 became law after the House and the Senate voted to override the president's veto.",
    ],
    "pocket-vetoed": [
      "The president pocket vetoed H.R. 5.",
      "The president pocket vetoed S.Con.Res. 5.",
    ],
    "sent-to-states": [
      "The House and the Senate passed H.R. 5, which proposes an amendment to the Constitution.",
      "The House and the Senate agreed to S.Con.Res. 5, which proposes an amendment to the Constitution.",
    ],
    "agreed-to": [
      "The House and the Senate agreed to H.R. 5.",
      "The House and the Senate agreed to S.Con.Res. 5.",
    ],
    died: [
      "The Congress ended before H.R. 5 became law.",
      "The Congress ended before the House and the Senate agreed to the same version of S.Con.Res. 5.",
    ],
  };

  test.each(billStages)("has a sentence for %s", (stage) => {
    expect([
      whatHappened({ type: "hr", number: 5 }, stage),
      whatHappened({ type: "sconres", number: 5 }, stage),
    ]).toEqual(sentences[stage]);
  });

  test.each([
    ["hr", 1, "law", "H.R. 1 became law."],
    ["hres", 214, "agreed-to", "The House agreed to H.Res. 214."],
    ["sres", 29, "agreed-to", "The Senate agreed to S.Res. 29."],
    ["hjres", 93, "passed-house", "The House passed H.J.Res. 93."],
    [
      "hres",
      214,
      "died",
      "The Congress ended before the House agreed to H.Res. 214.",
    ],
    // It may propose an amendment to the Constitution, which never becomes a law.
    [
      "hjres",
      93,
      "died",
      "The Congress ended before the House and the Senate passed the same version of H.J.Res. 93.",
    ],
  ] as const)(
    "says what happened to %s %i at %s",
    (type, number, stage, sentence) => {
      expect(whatHappened({ type, number }, stage)).toBe(sentence);
    },
  );

  test.each(withoutStage)("has no sentence for %s", (stage) => {
    for (const type of billTypes) {
      expect(whatHappened({ type, number: 5 }, stage)).toBeNull();
    }
  });
});
