import { describe, expect, test } from "vitest";
import { isConstitutionalAmendment } from "../congress/bill-stage";
import {
  type BillStage,
  type BillType,
  billStages,
  billTypes,
} from "../db/schema";
import {
  type DisplayStage,
  displayStage,
  stageAsOf,
  stageAtLastLoad,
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

/** Empty for a stage off the path, and for one that shows no tracker. */
type Expected = Record<DisplayStage, string>;

const houseBill: Expected = {
  introduced: ">Introduced Committee House Senate President Law",
  "in-committee": "+Introduced >Committee House Senate President Law",
  "passed-house": "+Introduced >House Senate President Law",
  "passed-senate": "+Introduced House >Senate President Law",
  "failed-house": "+Introduced xHouse Senate President Law",
  "failed-senate": "+Introduced +House xSenate President Law",
  "chambers-disagree": "+Introduced +House >Senate President Law",
  "passed-both": "+Introduced +House >Senate President Law",
  "to-president": "+Introduced +House +Senate >President Law",
  law: "+Introduced +House +Senate +President >Law",
  vetoed: "+Introduced +House +Senate xPresident Law",
  "veto-overridden": "+Introduced +House +Senate +President >Law",
  "pocket-vetoed": "+Introduced +House +Senate xPresident Law",
  "sent-to-states": "",
  "agreed-to": "",
  died: "",
  none: "",
  "not-loaded": "",
  "no-actions": "",
};
const houseConcurrent: Expected = {
  introduced: ">Introduced Committee House Senate",
  "in-committee": "+Introduced >Committee House Senate",
  "passed-house": "+Introduced >House Senate",
  "passed-senate": "+Introduced House >Senate",
  "failed-house": "+Introduced xHouse Senate",
  "failed-senate": "+Introduced +House xSenate",
  "chambers-disagree": "+Introduced +House >Senate",
  "passed-both": "",
  "to-president": "",
  law: "",
  vetoed: "",
  "veto-overridden": "",
  "pocket-vetoed": "",
  "sent-to-states": "",
  "agreed-to": "+Introduced +House >Senate",
  died: "",
  none: "",
  "not-loaded": "",
  "no-actions": "",
};
const houseSimple: Expected = {
  introduced: ">Introduced Committee House",
  "in-committee": "+Introduced >Committee House",
  "passed-house": "",
  "passed-senate": "",
  "failed-house": "+Introduced xHouse",
  "failed-senate": "",
  "chambers-disagree": "",
  "passed-both": "",
  "to-president": "",
  law: "",
  vetoed: "",
  "veto-overridden": "",
  "pocket-vetoed": "",
  "sent-to-states": "",
  "agreed-to": "+Introduced >House",
  died: "",
  none: "",
  "not-loaded": "",
  "no-actions": "",
};
const houseAmendment: Expected = {
  introduced: ">Introduced Committee House Senate States",
  "in-committee": "+Introduced >Committee House Senate States",
  "passed-house": "+Introduced >House Senate States",
  "passed-senate": "+Introduced House >Senate States",
  "failed-house": "+Introduced xHouse Senate States",
  "failed-senate": "+Introduced +House xSenate States",
  "chambers-disagree": "+Introduced +House >Senate States",
  "passed-both": "",
  "to-president": "",
  // A law number outranks the title, as in deriveStage.
  law: "+Introduced +House +Senate +President >Law",
  vetoed: "",
  "veto-overridden": "+Introduced +House +Senate +President >Law",
  "pocket-vetoed": "",
  "sent-to-states": "+Introduced +House >Senate States",
  "agreed-to": "",
  died: "",
  none: "",
  "not-loaded": "",
  "no-actions": "",
};

const otherChamber: Record<string, string> = {
  house: "senate",
  senate: "house",
  House: "Senate",
  Senate: "House",
};

function swapChambers(text: string): string {
  return text.replace(/house|senate/gi, (word) => otherChamber[word] ?? word);
}

/** The same steps for a measure that starts in the Senate. */
function fromSenate(expected: Expected): Expected {
  return Object.fromEntries(
    Object.entries(expected).map(([stage, line]) => [
      swapChambers(stage),
      swapChambers(line),
    ]),
  ) as Expected;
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
  test.each(billTypes)("follows the path of %s at every stage", (type) => {
    for (const stage of displayStages) {
      expect(steps(type, stage), stage).toBe(paths[type][stage]);
    }
  });

  test("follows the path of a constitutional amendment at every stage", () => {
    for (const stage of displayStages) {
      expect(steps("hjres", stage, true), stage).toBe(houseAmendment[stage]);
      expect(steps("sjres", stage, true), stage).toBe(
        fromSenate(houseAmendment)[stage],
      );
    }
  });
});

describe("whatHappened", () => {
  /** Null where deriveStage never gives the stage to a measure of the type. */
  const sentences: Record<BillType, Record<BillStage, string | null>> = {
    hr: {
      introduced: "H.R. 5 was introduced in the House.",
      "in-committee": "H.R. 5 is in committee.",
      "passed-house": "The House passed H.R. 5.",
      "passed-senate": "The Senate passed H.R. 5.",
      "failed-house": "H.R. 5 failed a vote in the House.",
      "failed-senate": "H.R. 5 failed a vote in the Senate.",
      "chambers-disagree":
        "The House and the Senate passed different versions of H.R. 5.",
      "passed-both":
        "The House and the Senate passed the same version of H.R. 5.",
      "to-president": "Congress sent H.R. 5 to the president.",
      law: "H.R. 5 became law.",
      vetoed: "The president vetoed H.R. 5.",
      "veto-overridden":
        "H.R. 5 became law after the House and the Senate voted to override the president's veto.",
      "pocket-vetoed": "The president pocket vetoed H.R. 5.",
      "sent-to-states": null,
      "agreed-to": null,
      died: "The Congress ended without H.R. 5 becoming law.",
    },
    s: {
      introduced: "S. 5 was introduced in the Senate.",
      "in-committee": "S. 5 is in committee.",
      "passed-house": "The House passed S. 5.",
      "passed-senate": "The Senate passed S. 5.",
      "failed-house": "S. 5 failed a vote in the House.",
      "failed-senate": "S. 5 failed a vote in the Senate.",
      "chambers-disagree":
        "The House and the Senate passed different versions of S. 5.",
      "passed-both":
        "The House and the Senate passed the same version of S. 5.",
      "to-president": "Congress sent S. 5 to the president.",
      law: "S. 5 became law.",
      vetoed: "The president vetoed S. 5.",
      "veto-overridden":
        "S. 5 became law after the House and the Senate voted to override the president's veto.",
      "pocket-vetoed": "The president pocket vetoed S. 5.",
      "sent-to-states": null,
      "agreed-to": null,
      died: "The Congress ended without S. 5 becoming law.",
    },
    hjres: {
      introduced: "H.J.Res. 5 was introduced in the House.",
      "in-committee": "H.J.Res. 5 is in committee.",
      "passed-house": "The House passed H.J.Res. 5.",
      "passed-senate": "The Senate passed H.J.Res. 5.",
      "failed-house": "H.J.Res. 5 failed a vote in the House.",
      "failed-senate": "H.J.Res. 5 failed a vote in the Senate.",
      "chambers-disagree":
        "The House and the Senate passed different versions of H.J.Res. 5.",
      "passed-both":
        "The House and the Senate passed the same version of H.J.Res. 5.",
      "to-president": "Congress sent H.J.Res. 5 to the president.",
      law: "H.J.Res. 5 became law.",
      vetoed: "The president vetoed H.J.Res. 5.",
      "veto-overridden":
        "H.J.Res. 5 became law after the House and the Senate voted to override the president's veto.",
      "pocket-vetoed": "The president pocket vetoed H.J.Res. 5.",
      "sent-to-states":
        "The House and the Senate passed H.J.Res. 5, which proposes an amendment to the Constitution.",
      "agreed-to": null,
      died: "The Congress ended without the House and the Senate passing the same version of H.J.Res. 5.",
    },
    sjres: {
      introduced: "S.J.Res. 5 was introduced in the Senate.",
      "in-committee": "S.J.Res. 5 is in committee.",
      "passed-house": "The House passed S.J.Res. 5.",
      "passed-senate": "The Senate passed S.J.Res. 5.",
      "failed-house": "S.J.Res. 5 failed a vote in the House.",
      "failed-senate": "S.J.Res. 5 failed a vote in the Senate.",
      "chambers-disagree":
        "The House and the Senate passed different versions of S.J.Res. 5.",
      "passed-both":
        "The House and the Senate passed the same version of S.J.Res. 5.",
      "to-president": "Congress sent S.J.Res. 5 to the president.",
      law: "S.J.Res. 5 became law.",
      vetoed: "The president vetoed S.J.Res. 5.",
      "veto-overridden":
        "S.J.Res. 5 became law after the House and the Senate voted to override the president's veto.",
      "pocket-vetoed": "The president pocket vetoed S.J.Res. 5.",
      "sent-to-states":
        "The House and the Senate passed S.J.Res. 5, which proposes an amendment to the Constitution.",
      "agreed-to": null,
      died: "The Congress ended without the House and the Senate passing the same version of S.J.Res. 5.",
    },
    hconres: {
      introduced: "H.Con.Res. 5 was introduced in the House.",
      "in-committee": "H.Con.Res. 5 is in committee.",
      "passed-house": "The House agreed to H.Con.Res. 5.",
      "passed-senate": "The Senate agreed to H.Con.Res. 5.",
      "failed-house": "H.Con.Res. 5 failed a vote in the House.",
      "failed-senate": "H.Con.Res. 5 failed a vote in the Senate.",
      "chambers-disagree":
        "The House and the Senate agreed to different versions of H.Con.Res. 5.",
      "passed-both": null,
      "to-president": null,
      law: null,
      vetoed: null,
      "veto-overridden": null,
      "pocket-vetoed": null,
      "sent-to-states": null,
      "agreed-to": "The House and the Senate agreed to H.Con.Res. 5.",
      died: "The Congress ended without the House and the Senate agreeing to the same version of H.Con.Res. 5.",
    },
    sconres: {
      introduced: "S.Con.Res. 5 was introduced in the Senate.",
      "in-committee": "S.Con.Res. 5 is in committee.",
      "passed-house": "The House agreed to S.Con.Res. 5.",
      "passed-senate": "The Senate agreed to S.Con.Res. 5.",
      "failed-house": "S.Con.Res. 5 failed a vote in the House.",
      "failed-senate": "S.Con.Res. 5 failed a vote in the Senate.",
      "chambers-disagree":
        "The House and the Senate agreed to different versions of S.Con.Res. 5.",
      "passed-both": null,
      "to-president": null,
      law: null,
      vetoed: null,
      "veto-overridden": null,
      "pocket-vetoed": null,
      "sent-to-states": null,
      "agreed-to": "The House and the Senate agreed to S.Con.Res. 5.",
      died: "The Congress ended without the House and the Senate agreeing to the same version of S.Con.Res. 5.",
    },
    hres: {
      introduced: "H.Res. 5 was introduced in the House.",
      "in-committee": "H.Res. 5 is in committee.",
      "passed-house": null,
      "passed-senate": null,
      "failed-house": "H.Res. 5 failed a vote in the House.",
      "failed-senate": null,
      "chambers-disagree": null,
      "passed-both": null,
      "to-president": null,
      law: null,
      vetoed: null,
      "veto-overridden": null,
      "pocket-vetoed": null,
      "sent-to-states": null,
      "agreed-to": "The House agreed to H.Res. 5.",
      died: "The Congress ended without the House agreeing to H.Res. 5.",
    },
    sres: {
      introduced: "S.Res. 5 was introduced in the Senate.",
      "in-committee": "S.Res. 5 is in committee.",
      "passed-house": null,
      "passed-senate": null,
      "failed-house": null,
      "failed-senate": "S.Res. 5 failed a vote in the Senate.",
      "chambers-disagree": null,
      "passed-both": null,
      "to-president": null,
      law: null,
      vetoed: null,
      "veto-overridden": null,
      "pocket-vetoed": null,
      "sent-to-states": null,
      "agreed-to": "The Senate agreed to S.Res. 5.",
      died: "The Congress ended without the Senate agreeing to S.Res. 5.",
    },
  };

  for (const type of billTypes) {
    test.each(billStages)(
      `says what the record shows for ${type} at %s`,
      (stage) => {
        const sentence = whatHappened({ type, number: 5 }, stage);
        const expected = sentences[type][stage];
        // For a pair that cannot occur, it is enough that the call above did not throw.
        if (expected !== null) expect(sentence).toBe(expected);
      },
    );
  }

  test.each(withoutStage)("has no sentence for %s", (stage) => {
    for (const type of billTypes) {
      expect(whatHappened({ type, number: 5 }, stage)).toBeNull();
    }
  });
});

describe("stageAtLastLoad", () => {
  const reserved = {
    displayStage: "introduced",
    pending: true,
    actions: [],
  } as const;

  test("a reserved number that was used after its last load had no actions then", () => {
    expect(stageAtLastLoad(reserved)).toBe("no-actions");
  });

  test.each([
    ["with a stored action", { ...reserved, actions: [{}] }, "introduced"],
    ["with no update waiting", { ...reserved, pending: false }, "introduced"],
    [
      "that was never loaded",
      { ...reserved, displayStage: "not-loaded" },
      "not-loaded",
    ],
  ] as const)("a bill %s keeps its stage", (_name, bill, expected) => {
    expect(stageAtLastLoad(bill)).toBe(expected);
  });
});

test.each([
  ["in-committee", true, "as of the last full load"],
  ["no-actions", true, "as of the last full load"],
  ["in-committee", false, undefined],
  ["not-loaded", true, undefined],
] as const)(
  "the stage %s with pending %s is qualified: %s",
  (displayStage, pending, expected) => {
    expect(stageAsOf({ displayStage, pending })).toBe(expected);
  },
);
