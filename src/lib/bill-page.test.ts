import { describe, expect, test } from "vitest";
import { billTypes } from "../db/schema";
import type { ScaleCount } from "../queries/bills";
import {
  dotField,
  dotSentence,
  estimateDay,
  journeySteps,
  lawsFact,
  leadVote,
  noEstimateSentence,
  partyShares,
  scaleFacts,
  stageFact,
  titleWidths,
} from "./bill-page";
import { stageSteps } from "./stages";

const noDates = {
  passedHouseOn: null,
  passedSenateOn: null,
  failedHouseOn: null,
  failedSenateOn: null,
  becameLawOn: null,
  sentToPresidentOn: null,
  vetoedOn: null,
};

const at = (
  stage: ScaleCount["stage"],
  count: number,
  sameTopic = 0,
): ScaleCount => ({ stage, count, sameTopic, labeled: 0 });

const here = { congress: 119, type: "hr", stage: "passed-house" } as const;

describe("the title", () => {
  test("has a width that the stylesheet has a rule for, whatever the type and number", () => {
    for (const type of billTypes) {
      for (const number of [1, 99, 9999, 99_999]) {
        const widths = titleWidths({ type, number });
        for (const width of Object.values(widths)) {
          expect(Number(width) * 2).toBe(Math.round(Number(width) * 2));
        }
        expect(Number(widths["data-wide"])).toBeLessThanOrEqual(10);
        expect(Number(widths["data-phone"])).toBeLessThanOrEqual(6);
      }
    }
  });
});

describe("the steps", () => {
  test("have no date or words when the record takes the passage back", () => {
    const steps = journeySteps(
      stageSteps({ type: "hr", isAmendment: false }, "passed-senate"),
      {
        type: "hr",
        stage: "passed-senate",
        introducedDate: "2025-01-03",
        dates: { ...noDates, passedHouseOn: "2025-02-01" },
      },
    );
    expect(steps[1]).toMatchObject({ state: "todo", what: null, day: null });
  });

  test("say that a chamber agreed to a simple resolution", () => {
    const steps = journeySteps(
      stageSteps({ type: "hres", isAmendment: false }, "agreed-to"),
      {
        type: "hres",
        stage: "agreed-to",
        introducedDate: "2025-01-03",
        dates: { ...noDates, passedHouseOn: "2025-02-01" },
      },
    );
    expect(steps.at(-1)).toMatchObject({
      label: "House",
      what: "Agreed to",
      day: "2025-02-01",
    });
  });
});

describe("the largest vote", () => {
  const vote = (id: number, kind: "passage" | "procedural") => ({ id, kind });

  test("is the last one to pass the bill, and the others keep their order", () => {
    const votes = [
      vote(1, "passage"),
      vote(2, "procedural"),
      vote(3, "passage"),
      vote(4, "procedural"),
    ];
    const { lead, others } = leadVote(votes);
    expect(lead?.id).toBe(3);
    expect(others.map(({ id }) => id)).toEqual([1, 2, 4]);
  });

  test("is the last of all when none was to pass it, and there is none without votes", () => {
    expect(
      leadVote([vote(1, "procedural"), vote(2, "procedural")]).lead?.id,
    ).toBe(2);
    expect(leadVote([])).toEqual({ lead: null, others: [] });
  });
});

test("the parties of a share of all senators leave the gap that the bar leaves", () => {
  const shares = partyShares(
    [
      { party: "R", yeas: 40, nays: 0 },
      { party: "D", yeas: 10, nays: 40 },
    ],
    { yeas: 50, nays: 40 },
    { yes: 50, no: 40 },
  );
  expect(
    shares.map(({ letter, cast, x, width }) => [letter, cast, x, width]),
  ).toEqual([
    ["D", "yes", 0, 10],
    ["R", "yes", 10, 40],
    ["D", "no", 60, 40],
  ]);
});

describe("cost estimates", () => {
  test("are dated by the day in Washington", () => {
    expect(estimateDay(new Date("2025-07-02T01:45:00Z"))).toBe("July 1, 2025");
  });

  test("none is not said of a bill that nobody looked at", () => {
    expect(noEstimateSentence("H.R. 5", { isRead: true })).toBe(
      "Congress.gov lists no cost estimate for H.R. 5.",
    );
    expect(
      noEstimateSentence("H.R. 5", {
        isRead: true,
        asOf: "as of the last full load",
      }),
    ).toBe(
      "Congress.gov listed no cost estimate for H.R. 5 as of the last full load.",
    );
    expect(noEstimateSentence("H.R. 5", { isRead: false })).toBe(
      "This site has not yet loaded whether Congress.gov lists a cost estimate for H.R. 5.",
    );
  });
});

describe("for scale", () => {
  test("the stage is set against all bills, and most is said of more than half", () => {
    const counts = [at("in-committee", 1800), at("passed-house", 200)];
    expect(stageFact("H.R. 5", here, counts)).toEqual({
      figure: "200",
      text: "of the 2,000 bills and resolutions in the 119th Congress are at the stage “Passed the House”, and H.R. 5 is one of them. Most, 1,800, are at the stage “In committee”.",
    });
    expect(
      stageFact("H.R. 5", { ...here, stage: "in-committee" }, counts)?.text,
    ).toMatch(/one of them\. That is more than half\.$/);
  });

  test("most is not said while bills that wait to be loaded could change it", () => {
    const counts = [
      at("in-committee", 40),
      at("not-loaded", 60),
      at("passed-house", 1),
    ];
    expect(stageFact("H.R. 5", here, counts)?.text).toBe(
      "of the 101 bills and resolutions in the 119th Congress is at the stage “Passed the House”: H.R. 5.",
    );
  });

  test("a bill at no stage has no fact about its stage, and a law has the one on laws", () => {
    const counts = [at("none", 1), at("law", 1), at("in-committee", 8)];
    expect(stageFact("H.R. 5", { ...here, stage: "none" }, counts)).toBeNull();
    expect(stageFact("H.R. 5", { ...here, stage: "law" }, counts)).toBeNull();
    expect(lawsFact(119, "law", counts)).toEqual({
      figure: "1 of 10",
      text: "bills and resolutions in the 119th Congress has become law. Most, 8, are at the stage “In committee”.",
      share: 10,
    });
  });

  test("a bill that was unfinished when its Congress ended is not set against the others", () => {
    const counts = [at("died", 900), at("law", 20), at("passed-house", 80)];
    const died = { congress: 118, type: "hr", stage: "died" } as const;
    expect(stageFact("H.R. 5", died, counts)).toBeNull();
    expect(scaleFacts("H.R. 5", died, counts)).toBeNull();
  });

  test("most can be the bills that were unfinished when the Congress ended", () => {
    const counts = [at("died", 900), at("law", 20), at("passed-house", 80)];
    const most =
      " Most, 900, are at the stage “Unfinished when the Congress ended”.";
    const passed = scaleFacts("H.R. 5", { ...here, congress: 118 }, counts);
    expect(passed?.atStage?.text).toBe(
      `of the 1,000 bills and resolutions in the 118th Congress are at the stage “Passed the House”, and H.R. 5 is one of them.${most}`,
    );
    expect(passed?.laws?.figure).toBe("20 of 1,000");
    const law = { ...here, congress: 118, stage: "law" } as const;
    expect(scaleFacts("H.R. 5", law, counts)).toMatchObject({
      atStage: null,
      laws: {
        text: `bills and resolutions in the 118th Congress have become law.${most}`,
      },
    });
  });

  test("bills that became law over a veto are laws", () => {
    expect(
      lawsFact(119, "introduced", [at("law", 2), at("veto-overridden", 1)])
        ?.figure,
    ).toBe("3 of 3");
  });

  test("no law is not said while one may be waiting to be loaded", () => {
    expect(
      lawsFact(120, "introduced", [at("introduced", 5), at("not-loaded", 1)]),
    ).toBeNull();
    expect(lawsFact(120, "introduced", [at("introduced", 5)])?.figure).toBe(
      "0 of 5",
    );
  });
});

describe("the dots of a topic", () => {
  test("are one for each bill up to 400, in groups that hold each bill once", () => {
    const { each, total, groups } = dotField("passed-house", "hr", [
      at("in-committee", 0, 300),
      at("passed-house", 0, 7),
      at("law", 0, 3),
      at("veto-overridden", 0, 1),
      at("none", 0, 89),
    ]);
    expect([each, total]).toEqual([1, 400]);
    expect(groups.map(({ kind, label, dots }) => [kind, label, dots])).toEqual([
      ["here", "Passed the House", 7],
      ["committee", "In committee", 300],
      ["other", "At another stage or at none", 89],
      ["law", "Became law", 4],
    ]);
  });

  test("are one for each ten above 400, and no group that has a bill is without one", () => {
    const { each, groups } = dotField("law", "hr", [
      at("in-committee", 0, 2995),
      at("law", 0, 4),
    ]);
    expect(each).toBe(10);
    expect(groups.map(({ kind, count, dots }) => [kind, count, dots])).toEqual([
      ["here", 4, 1],
      ["committee", 2995, 300],
    ]);
    expect(dotSentence(10, "H.R. 5")).toContain("ten bills");
  });
});
