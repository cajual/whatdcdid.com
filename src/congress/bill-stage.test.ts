import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import type { BillStage, BillType } from "../db/schema";
import {
  billMilestones,
  deriveStage,
  presidentDates,
  type StageInput,
} from "./bill-stage";
import { type BillActionItem, billActionsPage, billDetail } from "./schemas";

function fixture(name: string) {
  const file = new URL(`../../test/fixtures/congress/${name}`, import.meta.url);
  return JSON.parse(readFileSync(file, "utf8"));
}

/** The recorded actions of a bill, such as "119.hr.1", newest first as the API sends them. */
function recorded(bill: string): BillActionItem[] {
  return billActionsPage.parse(fixture(`bill.${bill}.actions.json`)).items;
}

/** The recorded actions up to and including a day. */
function recordedTo(bill: string, day: string): BillActionItem[] {
  return recorded(bill).filter(({ actionDate }) => actionDate <= day);
}

function without(actions: BillActionItem[], ...codes: string[]) {
  const kept = actions.filter(
    ({ actionCode }) => !codes.includes(actionCode ?? ""),
  );
  expect(kept.length).toBeLessThan(actions.length);
  return kept;
}

/** The stage of a bill in a sitting Congress that is not a law, unless `input` says otherwise. */
function stage(
  type: BillType,
  actions: StageInput["actions"],
  input: Partial<StageInput> = {},
) {
  return deriveStage({
    type,
    title: "A bill",
    actions,
    laws: [],
    congressEnded: false,
    ...input,
  });
}

const publicLaw = (number: string) => [{ type: "Public Law", number }];

function action(
  text: string,
  fields: Partial<StageInput["actions"][number]> = {},
) {
  return {
    actionDate: "2026-01-05",
    text,
    type: "Floor",
    actionCode: null,
    sourceSystemCode: null,
    ...fields,
  };
}

const amendmentTitle = billDetail.parse(fixture("bill.119.hjres.1.json")).title;

describe("recorded bills", () => {
  test.each<[string, BillType, BillStage | null, string]>([
    ["119.s.982", "s", "in-committee", "referred to a Senate committee"],
    [
      "119.hr.4121",
      "hr",
      null,
      "reported by its committee and waiting on the calendar",
    ],
    [
      "119.hr.1147",
      "hr",
      "passed-house",
      "passed the House and is in a Senate committee",
    ],
    [
      "119.s.1077",
      "s",
      "passed-senate",
      "passed the Senate and is held at the desk in the House",
    ],
    [
      "119.hr.11158",
      "hr",
      "failed-house",
      "failed under suspension of the rules",
    ],
    ["119.sjres.10", "sjres", "failed-senate", "failed in the Senate"],
    [
      "119.hr.3937",
      "hr",
      "chambers-disagree",
      "passed the Senate with amendments",
    ],
    [
      "119.hr.6504",
      "hr",
      "chambers-disagree",
      "the House then voted down the Senate amendments",
    ],
    ["119.hr.7432", "hr", "passed-both", "passed the Senate without amendment"],
    [
      "119.s.4668",
      "s",
      "passed-both",
      "the Senate agreed to the House amendments",
    ],
    ["119.hr.9489", "hr", "law", "signed, with no law number yet"],
    ["119.hr.131", "hr", "vetoed", "vetoed, and the House did not override"],
    [
      "106.hr.2415",
      "hr",
      "pocket-vetoed",
      "the 116th to 119th have no pocket veto",
    ],
    ["119.hres.4", "hres", "agreed-to", "a simple resolution"],
    [
      "119.hconres.11",
      "hconres",
      "agreed-to",
      "a concurrent resolution the Senate did not change",
    ],
    [
      "119.hconres.14",
      "hconres",
      "agreed-to",
      "a concurrent resolution the Senate changed and the House accepted",
    ],
    [
      "119.sconres.1",
      "sconres",
      "agreed-to",
      "a concurrent resolution that started in the Senate",
    ],
  ])("%s (%s) is %s: %s", (bill, type, expected) => {
    expect(stage(type, recorded(bill))).toBe(expected);
  });

  test("H.R. 1, signed into law", () => {
    expect(
      stage("hr", recorded("119.hr.1"), { laws: publicLaw("119-21") }),
    ).toBe("law");
    expect(stage("hr", recorded("119.hr.1"))).toBe("law");
  });

  test("S. 629, which became law without a signature", () => {
    expect(
      stage("s", recorded("119.s.629"), { laws: publicLaw("119-102") }),
    ).toBe("law");
    expect(stage("s", without(recorded("119.s.629"), "36000", "E40000"))).toBe(
      "law",
    );
  });

  test("H.R. 185, which became law over a veto", () => {
    const actions = recorded("119.hr.185");
    expect(stage("hr", actions, { laws: publicLaw("119-164") })).toBe(
      "veto-overridden",
    );
    expect(stage("hr", recordedTo("119.hr.185", "2026-12-16"))).toBe("vetoed");
    // An override needs both chambers. Here only the House has voted for it.
    const senateOverride = actions.findIndex(
      ({ actionCode }) => actionCode === "34000",
    );
    expect(stage("hr", actions.slice(senateOverride + 1))).toBe("vetoed");
  });

  test("a bill moves through its stages as its actions arrive", () => {
    expect(stage("hr", recordedTo("119.hr.7432", "2026-02-09"))).toBe(
      "in-committee",
    );
    expect(stage("hr", recordedTo("119.hr.7432", "2026-04-29"))).toBe(
      "in-committee",
    );
    expect(stage("hr", recordedTo("119.hr.7432", "2026-05-11"))).toBeNull();
    expect(stage("hr", recordedTo("119.hr.7432", "2026-05-20"))).toBe(
      "passed-house",
    );
    expect(stage("hr", recordedTo("119.hr.9489", "2026-12-18"))).toBe(
      "to-president",
    );
  });

  test("a passage the Senate took back does not count", () => {
    expect(stage("s", recordedTo("116.s.94", "2019-04-10"))).toBe(
      "passed-senate",
    );
    expect(stage("s", recorded("116.s.94"))).toBeNull();
  });
});

describe("an action taken back", () => {
  /** The recorded actions up to and including the newest one whose text matches. */
  function recordedThrough(bill: string, text: RegExp) {
    const actions = recorded(bill);
    const newest = actions.findIndex((item) => text.test(item.text ?? ""));
    expect(newest).toBeGreaterThanOrEqual(0);
    return actions.slice(newest);
  }

  test("a passage the House vacated does not count", () => {
    // The House passed H.J. Res. 28 by voice vote, vacated that, and voted again.
    const vacated = recordedThrough("116.hjres.28", /^VITIATION OF EARLIER/);
    expect(stage("hjres", vacated)).toBeNull();
    const [vacating] = vacated;
    if (!vacating) throw new Error("no action");
    expect(
      stage("hr", [vacating, ...recordedTo("119.hr.1147", "2025-05-19")]),
    ).toBeNull();
    expect(stage("hjres", recordedTo("116.hjres.28", "2019-01-24"))).toBe(
      "passed-house",
    );
  });

  test("a passage the House vacated leaves the Senate's standing", () => {
    // Made up from the wording of H.J. Res. 28, where the Senate had not yet voted.
    const vacated = recordedThrough("116.hjres.28", /^VITIATION OF EARLIER/);
    const [vacating, ...before] = vacated;
    if (!vacating) throw new Error("no action");
    const senatePassed = action(
      "Passed Senate with an amendment by Voice Vote.",
    );
    const actions = [vacating, senatePassed, ...before];
    expect(stage("hjres", actions)).toBe("passed-senate");
    expect(stage("hconres", actions)).toBe("passed-senate");
  });

  test("vacating the proceedings on a motion does not undo the passage", () => {
    // From H.R. 397 of the 117th. The House vacated the demand for a recorded vote and
    // passed the bill with others on the same day.
    const text =
      "Pursuant to the provisions of H. Res. 330, proceedings on H.R. 397 are considered vacated.";
    const passed = recordedTo("119.hr.1147", "2025-05-19");
    expect(
      stage("hr", [action(text, { actionCode: "H1B000" }), ...passed]),
    ).toBe("passed-house");
  });

  test("an acceptance the Senate took back leaves the versions unknown", () => {
    // From S. 3084 of the 116th, where it followed "Senate agreed to the House amendment".
    const text =
      "Senate vitiated previous action of 06/04/2020 by Unanimous Consent. (CR S2745)";
    expect(stage("s", [action(text), ...recorded("119.s.4668")])).toBeNull();
  });

  test("a failed vote the Senate agreed to reconsider no longer counts", () => {
    const failed = recordedTo("119.s.2882", "2025-09-29");
    expect(stage("s", failed)).toBe("failed-senate");
    const reconsidered = recordedThrough(
      "119.s.2882",
      /^Motion by Senator Schumer to reconsider the vote by which S\. 2882 failed/,
    );
    expect(stage("s", reconsidered)).toBeNull();
    expect(stage("s", recorded("119.s.2882"))).toBe("failed-senate");
  });

  test("a failed vote the House agreed to reconsider no longer counts", () => {
    expect(stage("hres", recordedTo("119.hres.580", "2025-07-15"))).toBe(
      "failed-house",
    );
    const reconsidered = recordedThrough("119.hres.580", /^On motion to recon/);
    expect(stage("hres", reconsidered)).toBeNull();
    expect(stage("hres", recorded("119.hres.580"))).toBe("agreed-to");
  });

  test("reconsidering some other vote in the House changes nothing", () => {
    // From H.R. 3161 of the 110th, where the vote was on a motion to recommit.
    const reconsider = action(
      "On motion to reconsider the vote Agreed to by the Yeas and Nays: 238 - 12, 55 Present (Roll no. 815).",
      { actionCode: "H36610" },
    );
    expect(stage("s", [reconsider, ...recorded("119.s.982")])).toBe(
      "in-committee",
    );
    const passed = recordedTo("119.hr.1147", "2025-05-19");
    expect(stage("hr", [reconsider, ...passed])).toBe("passed-house");
    const failedInSenate = recorded("119.sjres.10");
    expect(stage("sjres", [reconsider, ...failedInSenate])).toBe(
      "failed-senate",
    );
  });

  test.each([
    "Motion by Senator Thune to reconsider the vote by which S.J. Res. 49 failed of passage (Record Vote No. 225) made in Senate.",
    "Motion to table the motion to reconsider the vote by which S.J. Res. 49 failed of passage (Record Vote No. 225) agreed to in Senate by Yea-Nay Vote. 50 - 49. Record Vote Number: 226.",
  ])("a failed vote stands after: %s", (text) => {
    // From S.J. Res. 49 of the 119th.
    const failed = recorded("119.sjres.10");
    expect(stage("sjres", [action(text), ...failed])).toBe("failed-senate");
  });

  test("a mention of an earlier failed vote is not a failed vote", () => {
    const text =
      "Motion by Senator Thune to reconsider the vote by which the bill failed of passage in Senate by Yea-Nay Vote. 47 - 52. entered in Senate.";
    expect(stage("s", [action(text), ...recorded("119.s.1077")])).toBe(
      "passed-senate",
    );
  });
});

describe("one event recorded twice", () => {
  const passedHouse = recordedTo("119.hr.1", "2025-05-22");

  test("counts once, whichever record is present", () => {
    expect(stage("hr", passedHouse)).toBe("passed-house");
    expect(stage("hr", without(passedHouse, "H37100"))).toBe("passed-house");
    expect(stage("hr", without(passedHouse, "8000"))).toBe("passed-house");
  });

  test("holds for a passage in the Senate, whose own record has no code", () => {
    const actions = recordedTo("119.hr.1", "2025-07-01");
    expect(stage("hr", actions)).toBe("chambers-disagree");
    expect(stage("hr", without(actions, "17000"))).toBe("chambers-disagree");
    expect(
      stage(
        "hr",
        actions.filter(({ text }) => !text?.startsWith("Passed Senate")),
      ),
    ).toBe("chambers-disagree");
  });

  test("holds for a bill the Senate passed on the day it arrived", () => {
    // H.J. Res. 35 of the 119th, whose Senate record starts with its arrival.
    const passed =
      "Received in the Senate, read twice, considered, read the third time, and passed without amendment by Yea-Nay Vote. 52 - 47. Record Vote Number: 97. (consideration: CR S1419)";
    expect(stage("hr", [action(passed), ...passedHouse])).toBe("passed-both");
  });

  test("holds for a failed vote, which the House records under the code of a passage", () => {
    expect(stage("hr", without(recorded("119.hr.11158"), "9000"))).toBe(
      "failed-house",
    );
    expect(stage("sjres", without(recorded("119.sjres.10"), "18000"))).toBe(
      "failed-senate",
    );
    // S. 2882 of the 119th, which needed 60 votes.
    const failed =
      "Under the order of 9/18/2025, not having achieved 60 votes in the affirmative, failed of passage in Senate by Yea-Nay Vote. 47 - 45. Record Vote Number: 527.";
    expect(stage("s", [action(failed), ...recorded("119.s.982")])).toBe(
      "failed-senate",
    );
  });

  test("holds for agreeing to the other chamber's changes", () => {
    const actions = recorded("119.s.4668");
    expect(stage("s", without(actions, "20500"))).toBe("passed-both");
    expect(stage("hconres", without(recorded("119.hconres.14"), "19500"))).toBe(
      "agreed-to",
    );
  });

  test("holds for what the president did", () => {
    expect(stage("hr", without(recorded("119.hr.9489"), "36000"))).toBe("law");
    expect(
      stage("hr", without(recordedTo("119.hr.9489", "2026-12-18"), "28000")),
    ).toBe("to-president");
    expect(stage("hr", without(recorded("119.hr.131"), "31000"))).toBe(
      "vetoed",
    );
    expect(stage("hr", without(recorded("106.hr.2415"), "30000"))).toBe(
      "pocket-vetoed",
    );
  });
});

describe("whether both chambers passed the same text", () => {
  // "On passage Passed" does not say whether the House changed the Senate's bill. For
  // S. 4668 the next day's message to the Senate says that it did.
  const housePassage = recordedTo("119.s.4668", "2026-12-15");

  test("is not determined when the record does not say", () => {
    expect(stage("s", housePassage)).toBeNull();
    // The third exception in the design to "died when the Congress ended": both chambers
    // passed it, so it may still reach the president.
    expect(stage("s", housePassage, { congressEnded: true })).toBeNull();
  });

  test.each<[string, string, BillStage]>([
    [
      "On motion to suspend the rules and pass the bill, as amended Agreed to by voice vote.",
      "Passed Senate without amendment by Unanimous Consent.",
      "passed-both",
    ],
    [
      "On motion to suspend the rules and pass the bill Agreed to by voice vote.",
      "Passed Senate with an amendment by Unanimous Consent.",
      "chambers-disagree",
    ],
  ])(
    "depends on the second chamber, whichever passage is listed first: %s %s",
    (houseText, senateText, expected) => {
      const house = [
        action(houseText, { actionCode: "H37300" }),
        action(`Passed/agreed to in House: ${houseText}`, {
          actionCode: "8000",
        }),
      ];
      const senate = action(senateText);
      expect(stage("hr", [senate, ...house])).toBe(expected);
      expect(stage("hr", [...house, senate])).toBe(expected);
    },
  );

  test("is not determined when the first chamber passes the bill again later", () => {
    // From H.R. 5641 of the 117th, which the House passed, the Senate amended, and the
    // House took up again in one motion that covered many bills.
    const again = action(
      "Passed/agreed to in House: Pursuant to section 10 of H. Res. 1396, and the motion offered by Mr. Hoyer, the following bills passed under suspension of the rules: H.R. 1638",
      { actionDate: "2026-12-20", actionCode: "8000" },
    );
    expect(stage("hr", [again, ...recorded("119.hr.3937")])).toBeNull();
  });

  test("is settled by the message on the House's action", () => {
    expect(stage("s", recordedTo("119.s.4668", "2026-12-16"))).toBe(
      "chambers-disagree",
    );
  });

  // Each text is from the bill named, in the public bill status files.
  test.each<[string, string, "19500" | "20500", BillStage | null]>([
    [
      "119 H.R. 7147",
      "Resolving differences -- House actions: House agreed to Senate amendment with amendment pursuant to H. Res. 1142",
      "19500",
      "chambers-disagree",
    ],
    [
      "118 H.R. 5009",
      "Resolving differences -- House actions: On motion that the House agree with an amendment to the Senate amendment Agreed to by the Yeas and Nays: 281 - 140 (Roll no. 500).",
      "19500",
      "chambers-disagree",
    ],
    [
      "119 H.R. 3944",
      "Resolving differences -- House actions: On motion that the House disagree to the Senate amendment, and request a conference Agreed to by voice vote.",
      "19500",
      "chambers-disagree",
    ],
    [
      "119 H.R. 3944",
      "Resolving differences -- House actions: On motion that the House instruct conferees Failed by the Yeas and Nays: 211 - 213 (Roll no. 263).",
      "19500",
      "chambers-disagree",
    ],
    [
      "119 H.R. 6644",
      "Resolving differences -- Senate actions: Senate concurred in the House amendment to the Senate amendment with an amendment (SA 5823) by Yea-Nay Vote. 85 - 5. Record Vote Number: 182.",
      "20500",
      "chambers-disagree",
    ],
    [
      "119 H.R. 7147",
      "Resolving differences -- House actions: On motion that the House suspend the rules and recede from the House amendment to the Senate amendment to H.R. 7147, and concur in the Senate amendment Agreed to by voice vote.",
      "19500",
      "passed-both",
    ],
    [
      "119 H.R. 7147, with the result changed to a failure",
      "Resolving differences -- House actions: On motion that the House suspend the rules and recede from the House amendment to the Senate amendment to H.R. 7147, and concur in the Senate amendment Failed by the Yeas and Nays: (2/3 required): 216 - 208 (Roll no. 373).",
      "19500",
      "chambers-disagree",
    ],
    [
      "119 H.R. 1520",
      "Resolving differences -- Senate actions: Senate agreed to the House amendment to the Senate amendment to H.R. 1520 by Yea-Nay Vote. 82 - 14. Record Vote Number: 305.",
      "20500",
      "passed-both",
    ],
    [
      "117 H.R. 1917",
      "Resolving differences -- House actions: On motion that the House suspend the rules and Agreed to by the Yeas and Nays (2/3 required): (Roll No. Agreed to by the Yeas and Nays: (2/3 required): 393 - 19 (Roll no. 536).",
      "19500",
      null,
    ],
    [
      "116 H.R. 133",
      "Resolving differences -- House actions: On motion to agree in Senate amendment with portion of amendment comprising divisions B, C, E and F Agreed to by the Yeas and Nays: 327 - 85 (Roll no. 250).",
      "19500",
      "chambers-disagree",
    ],
    [
      "118 H.R. 2670",
      "Resolving differences -- House actions: On motion to close portions of the conference Agreed to by the Yeas and Nays: 401 - 19 (Roll no. 396).",
      "19500",
      "chambers-disagree",
    ],
    [
      "119 H.R. 2290, where the Senate had made more than one amendment",
      "Resolving differences -- Senate actions: Senate agreed to the House amendments to Senate amendments 1 and 3 to H.R. 2290 by Voice Vote.",
      "20500",
      null,
    ],
  ])("%s: %s", (_bill, text, actionCode, expected) => {
    const disagreed = recordedTo("119.hr.6504", "2026-12-14");
    expect(stage("hr", [action(text, { actionCode }), ...disagreed])).toBe(
      expected,
    );
  });

  // The Senate wrote "concurred" for accepting the House's version until the 113th Congress.
  test.each([
    [
      "110 S. 2371",
      "Senate concurred in House amendment by Unanimous Consent.",
    ],
    [
      "110 S. 597",
      "Senate concurred in House amendments (text and title) by Unanimous Consent.",
    ],
    [
      "111 S. 3397",
      "Senate concurred in House Amendment to Senate bill by Unanimous Consent.",
    ],
    [
      "113 H.R. 3547",
      "Senate concurred in the House amendment to the Senate amendment Yea-Nay Vote. 72 - 26. Record Vote Number: 13.",
    ],
    [
      "the review of this rule, joining recorded parts",
      "Senate concurred in the House amendment to S. 3021 by Yea-Nay Vote. 99 - 0. Record Vote Number: 1.",
    ],
  ])("is the same after the Senate concurred, as in %s", (_bill, text) => {
    const disagreed = recordedTo("119.s.4668", "2026-12-16");
    expect(stage("s", [action(text), ...disagreed])).toBe("passed-both");
    const coded = action(`Resolving differences -- Senate actions: ${text}`, {
      actionCode: "20500",
    });
    expect(stage("s", [coded, ...disagreed])).toBe("passed-both");
  });

  test("is not settled when the Senate accepts a change to the title alone", () => {
    // From S. 386 of the 111th.
    const text =
      "Senate concurred in the House amendment to the title by Unanimous Consent.";
    const disagreed = recordedTo("119.s.4668", "2026-12-16");
    expect(stage("s", [action(text), ...disagreed])).toBeNull();
  });

  test("differs when the Senate disagreed to the House's changes", () => {
    // From S. 1932 of the 109th and S. 2845 of the 108th.
    const coded = action(
      "Resolving differences -- Senate actions: Senate disagreed to the amendment of the House, and requests a conference by Unanimous Consent.",
      { actionCode: "20500" },
    );
    expect(stage("s", [coded, ...housePassage])).toBe("chambers-disagree");
    const uncoded = action(
      "Senate disagreed to House amendment, agreed to request for conference, and appointed conferees.",
    );
    expect(stage("s", [uncoded, ...housePassage])).toBe("chambers-disagree");
  });

  // Made-up wordings that mention an amendment and an agreement without accepting the
  // other chamber's version in full.
  test.each<[string, string | null]>([
    [
      "Senate concurred in the House amendment to the Senate amendment with a further amendment by Unanimous Consent.",
      "20500",
    ],
    [
      "On motion that the House agree to the Senate amendments numbered 1 and 3 Agreed to by voice vote.",
      "19500",
    ],
    [
      "On motion to table the motion that the House agree to the Senate amendment Agreed to by voice vote.",
      "H41610",
    ],
    [
      "Senate agreed to the motion to proceed to consideration of the House amendments by Unanimous Consent.",
      null,
    ],
  ])("is not determined by the unfamiliar wording %s", (text, actionCode) => {
    const disagreed = recordedTo("119.s.4668", "2026-12-16");
    expect(stage("s", disagreed)).toBe("chambers-disagree");
    expect(stage("s", [action(text, { actionCode }), ...disagreed])).toBeNull();
  });

  test("stays settled when the Senate insists on its version", () => {
    // From H.J. Res. 31 and S. 1790 of the 116th.
    const disagreed = recordedTo("119.hr.6504", "2026-12-14");
    for (const text of [
      "Senate insists on its amendment, asks for a conference, appoints conferees Shelby; Capito; Hoeven; Blunt; Leahy; Durbin; Tester.",
      "Senate disagrees to the amendment of the House to the Senate bill, agrees to request for conference, and authorizes the Presiding Officer to appoint conferees.",
    ]) {
      expect(stage("hr", [action(text), ...disagreed])).toBe(
        "chambers-disagree",
      );
    }
    const insisted =
      "On motion that the House insist upon its amendment, and request a conference Agreed to without objection.";
    expect(
      stage("hr", [action(insisted, { actionCode: "H41610" }), ...disagreed]),
    ).toBe("chambers-disagree");
  });

  test("a conference report settles it once both chambers agree to it", () => {
    const actions = recorded("106.hr.2415");
    const senateAgreed = actions.findIndex(
      ({ actionCode }) => actionCode === "23000",
    );
    expect(stage("hr", actions.slice(senateAgreed))).toBe("passed-both");
    expect(stage("hr", actions.slice(senateAgreed + 1))).toBe(
      "chambers-disagree",
    );
  });

  describe("when only the House has agreed to a conference report", () => {
    const actions = recorded("106.hr.2415");
    const senateAgreed = actions.findIndex(
      ({ actionCode }) => actionCode === "23000",
    );
    const houseAgreed = actions.slice(senateAgreed + 1);
    const senateAgrees = action(
      "Senate agreed to conference report by Unanimous Consent.",
      { type: "ResolvingDifferences" },
    );

    // Both filings are from H.R. 3010 of the 109th, whose first report the House rejected.
    test.each([
      [
        "20900",
        "Conference report filed: Conference report H. Rept. 109-337 filed.(text of conference report: CR H11348-11441)",
      ],
      [
        "H25200",
        "Conference report H. Rept. 109-337 filed. (text of conference report: CR H11348-11441)",
      ],
    ])("a second report filed (%s) starts again", (actionCode, text) => {
      const refiled = [action(text, { actionCode }), ...houseAgreed];
      expect(stage("hr", [senateAgrees, ...houseAgreed])).toBe("passed-both");
      expect(stage("hr", [senateAgrees, ...refiled])).toBe("chambers-disagree");
      const houseAgrees = action(
        "Conference report agreed to in House: On agreeing to the conference report Agreed to by the Yeas and Nays: 215 - 213 (Roll no. 628).",
        { actionCode: "21000" },
      );
      expect(stage("hr", [senateAgrees, houseAgrees, ...refiled])).toBe(
        "passed-both",
      );
    });

    test("a further change by the Senate starts again", () => {
      // S. 1932 of the 109th went this way. The wording is from H.R. 6644 of the 119th.
      const changed = action(
        "Resolving differences -- Senate actions: Senate concurred in the House amendment to the Senate amendment with an amendment by Yea-Nay Vote. 85 - 5. Record Vote Number: 182.",
        { actionCode: "20500" },
      );
      expect(stage("hr", [senateAgrees, changed, ...houseAgreed])).toBe(
        "chambers-disagree",
      );
    });

    test("an agreement the Senate took back does not count", () => {
      // From H.R. 889 of the 109th.
      const undone = action(
        "Senate vitiated previous adoption of the conference report.",
      );
      expect(stage("hr", [undone, senateAgrees, ...houseAgreed])).toBeNull();
      // The House's agreement stands, so the Senate agreeing again settles it.
      expect(
        stage("hr", [senateAgrees, undone, senateAgrees, ...houseAgreed]),
      ).toBe("passed-both");
    });
  });
});

describe("a constitutional amendment", () => {
  // None has passed both chambers since 1978, so this gives an amendment's title to the
  // actions of a bill that the second chamber passed unchanged.
  const passedBoth = recorded("119.hr.7432");

  test.each<["hjres" | "sjres", BillActionItem[]]>([
    ["hjres", passedBoth],
    ["sjres", recordedTo("119.s.629", "2026-06-23")],
  ])("is recognised by the title of a recorded %s", (type, actions) => {
    const { title } = billDetail.parse(fixture(`bill.119.${type}.1.json`));
    expect(stage(type, actions, { title })).toBe("sent-to-states");
  });

  test.each([
    "Proposing a balanced budget amendment to the Constitution of the United States.",
    "A joint resolution proposing amendments to the Constitution of the United States relative to the line item veto",
  ])("is recognised by the title %s", (title) => {
    expect(stage("hjres", passedBoth, { title })).toBe("sent-to-states");
  });

  test("is told apart from other joint resolutions and from bills", () => {
    expect(stage("hjres", passedBoth)).toBe("passed-both");
    expect(stage("hr", passedBoth, { title: amendmentTitle })).toBe(
      "passed-both",
    );
  });

  test("never goes to the president", () => {
    expect(
      stage("hjres", recordedTo("119.hr.9489", "2026-12-18"), {
        title: amendmentTitle,
      }),
    ).toBe("sent-to-states");
  });

  test("is not assumed from the title of a measure that became law", () => {
    const title =
      "A joint resolution marking the anniversary of Congress proposing the 19th amendment to the Constitution.";
    const actions = recorded("119.s.1077");
    const laws = publicLaw("119-1");
    expect(stage("sjres", actions, { title, laws })).toBe("law");
    expect(stage("sjres", actions, { title, laws, congressEnded: true })).toBe(
      "law",
    );
  });

  test("H.J. Res. 1 failed in the House and S.J. Res. 1 is in committee", () => {
    expect(
      stage("hjres", recorded("119.hjres.1"), { title: amendmentTitle }),
    ).toBe("failed-house");
    const { title } = billDetail.parse(fixture("bill.119.sjres.1.json"));
    expect(stage("sjres", recorded("119.sjres.1"), { title })).toBe(
      "in-committee",
    );
  });
});

describe("when the Congress has ended", () => {
  const congressEnded = true;

  test.each<[string, BillType, StageInput["actions"]]>([
    ["in committee", "s", recorded("119.s.982")],
    ["on the calendar", "hr", recorded("119.hr.4121")],
    ["passed by one chamber", "hr", recorded("119.hr.1147")],
    ["passed by both in different versions", "hr", recorded("119.hr.3937")],
    ["with no actions", "hr", []],
  ])("a bill %s has died", (_where, type, actions) => {
    expect(stage(type, actions, { congressEnded })).toBe("died");
  });

  test("a bill both chambers passed can still go to the president", () => {
    expect(stage("hr", recorded("119.hr.7432"), { congressEnded })).toBe(
      "passed-both",
    );
  });

  test("a bill sent to the president can still be signed", () => {
    expect(
      stage("hr", recordedTo("119.hr.9489", "2026-12-18"), { congressEnded }),
    ).toBe("to-president");
  });

  test("a finished bill keeps its stage", () => {
    expect(stage("hr", recorded("119.hr.11158"), { congressEnded })).toBe(
      "failed-house",
    );
    expect(stage("hr", recorded("119.hr.131"), { congressEnded })).toBe(
      "vetoed",
    );
    expect(stage("hres", recorded("119.hres.4"), { congressEnded })).toBe(
      "agreed-to",
    );
  });
});

test("a bill with no actions is introduced", () => {
  expect(stage("hr", recorded("119.hr.16.reserved"))).toBe("introduced");
});

test("actions that fit no rule are not determined until the Congress ends", () => {
  const actions = [action("An action we have never seen.")];
  expect(stage("hr", actions)).toBeNull();
  expect(stage("hr", actions, { congressEnded: true })).toBe("died");
});

test("a later passage replaces a failed vote", () => {
  // As H.R. 9495 of the 118th did in November 2024.
  const actions = [
    action(
      "Passed/agreed to in House: On passage Passed by the Yeas and Nays: 219 - 184 (Roll no. 477).",
      { actionCode: "8000", sourceSystemCode: 9 },
    ),
    ...recorded("119.hr.11158"),
  ];
  expect(stage("hr", actions)).toBe("passed-house");
});

test("a resolution whose introduction has no text is read from its other actions", () => {
  expect(
    deriveStage({
      type: "hres",
      title: "A resolution",
      actions: recorded("119.hres.214"),
      laws: [],
      congressEnded: false,
    }),
  ).toBe("agreed-to");
});

describe("the dates of a bill's milestones", () => {
  const none: ReturnType<typeof billMilestones> = {
    passedHouseOn: null,
    passedSenateOn: null,
    becameLawOn: null,
    failedHouseOn: null,
    failedSenateOn: null,
  };
  /** The dates of a bill that is not a law, unless `input` says otherwise. */
  const milestones = (
    actions: StageInput["actions"],
    input: Partial<StageInput> = {},
  ) =>
    billMilestones({
      type: "hr",
      title: "A bill",
      actions,
      laws: [],
      ...input,
    });
  const passedHouse = (actionDate: string) =>
    action("On passage Passed by voice vote.", {
      actionDate,
      actionCode: "H37100",
    });
  const failedHouse = (actionDate: string) =>
    action("Failed of passage in House.", { actionDate, actionCode: "9000" });
  const passedSenate = (actionDate: string) =>
    action("Passed Senate without amendment by Voice Vote.", { actionDate });
  const failedSenate = (actionDate: string) =>
    action("Failed of passage in Senate by Yea-Nay Vote. 47 - 52.", {
      actionDate,
    });

  test.each<
    [string, BillActionItem[], Partial<ReturnType<typeof billMilestones>>]
  >([
    ["no actions", [], {}],
    ["a bill in committee", recorded("119.s.982"), {}],
    [
      "a bill one chamber passed",
      recordedTo("119.hr.1", "2025-05-22"),
      { passedHouseOn: "2025-05-22" },
    ],
    [
      "a bill both chambers passed",
      recordedTo("119.hr.1", "2025-07-01"),
      { passedHouseOn: "2025-05-22", passedSenateOn: "2025-07-01" },
    ],
    [
      "a bill the president signed",
      recorded("119.hr.9489"),
      {
        passedHouseOn: "2026-12-08",
        passedSenateOn: "2026-12-11",
        becameLawOn: "2026-12-30",
      },
    ],
    [
      "a law without a signature",
      recorded("119.s.629"),
      {
        passedHouseOn: "2026-06-23",
        passedSenateOn: "2026-03-24",
        becameLawOn: "2026-07-12",
      },
    ],
    [
      "a law over a veto",
      recorded("119.hr.185"),
      {
        passedHouseOn: "2026-12-01",
        passedSenateOn: "2026-12-02",
        becameLawOn: "2026-12-17",
      },
    ],
    [
      "a vetoed bill",
      recordedTo("119.hr.185", "2026-12-16"),
      { passedHouseOn: "2026-12-01", passedSenateOn: "2026-12-02" },
    ],
    ["a passage the Senate took back", recorded("116.s.94"), {}],
  ])("%s", (_what, actions, expected) => {
    expect(milestones(actions)).toEqual({ ...none, ...expected });
  });

  test("a simple resolution's date goes in its own chamber's column", () => {
    const { passedHouseOn, ...others } = milestones(recorded("119.hres.4"), {
      type: "hres",
    });
    expect(passedHouseOn).toBe("2025-01-03");
    expect(others).toEqual({
      passedSenateOn: null,
      becameLawOn: null,
      failedHouseOn: null,
      failedSenateOn: null,
    });
    const agreed = action(
      "Submitted in the Senate, considered, and agreed to without amendment by Unanimous Consent.",
    );
    expect(milestones([agreed], { type: "sres" })).toEqual({
      ...none,
      passedSenateOn: "2026-01-05",
    });
  });

  test("a later passage in the same chamber replaces an earlier one", () => {
    expect(
      milestones([passedHouse("2026-03-01"), passedHouse("2026-02-01")]),
    ).toEqual({ ...none, passedHouseOn: "2026-03-01" });
  });

  test("only a passage in the same chamber replaces a failed vote", () => {
    const failed = [failedHouse("2026-02-02"), failedHouse("2026-02-01")];
    expect(milestones(failed)).toEqual({
      ...none,
      failedHouseOn: "2026-02-02",
    });
    expect(milestones([passedHouse("2026-03-01"), ...failed])).toEqual({
      ...none,
      passedHouseOn: "2026-03-01",
    });
    expect(milestones([passedSenate("2026-03-01"), ...failed])).toEqual({
      ...none,
      passedSenateOn: "2026-03-01",
      failedHouseOn: "2026-02-02",
    });
  });

  test("a bill can have a passage in one chamber and a failed vote in the other", () => {
    expect(
      milestones([failedSenate("2026-03-01"), passedHouse("2026-02-01")]),
    ).toEqual({
      ...none,
      passedHouseOn: "2026-02-01",
      failedSenateOn: "2026-03-01",
    });
  });

  test("a failed vote the chamber agreed to reconsider has no date", () => {
    const actions = recorded("119.s.2882");
    const reconsidered = actions.findIndex(({ text }) =>
      text?.startsWith(
        "Motion by Senator Schumer to reconsider the vote by which S. 2882 failed",
      ),
    );
    expect(reconsidered).toBeGreaterThan(0);
    expect(milestones(actions.slice(reconsidered))).toEqual(none);
    // The Senate voted again and the bill failed again.
    expect(milestones(actions).failedSenateOn).not.toBeNull();
  });

  test("a law over a veto dates from the second chamber's vote", () => {
    const override = (actionCode: string, actionDate: string) =>
      action("Passed over veto.", { actionCode, actionDate });
    const law = action("Became Public Law No: 119-1.", {
      actionCode: "36000",
      actionDate: "2026-04-03",
    });
    const actions = [
      law,
      override("34000", "2026-04-02"),
      override("32000", "2026-04-01"),
    ];
    expect(milestones(actions).becameLawOn).toBe("2026-04-02");
  });

  test("a passage after one the House vacated has the later date", () => {
    const actions = recorded("116.hjres.28");
    const vacating = actions.findIndex(({ text }) =>
      text?.startsWith("VITIATION OF EARLIER"),
    );
    expect(vacating).toBeGreaterThan(0);
    // The voice vote of that day has a code the rules do not read, so add one they do.
    const voiceVote = passedHouse("2019-01-17");
    const before = actions.slice(vacating + 1);
    const vacated = [...actions.slice(vacating, vacating + 1), voiceVote];
    const type = "hjres";
    expect(milestones([voiceVote, ...before], { type }).passedHouseOn).toBe(
      "2019-01-17",
    );
    expect(milestones([...vacated, ...before], { type })).toEqual(none);
    expect(
      milestones([...actions.slice(0, vacating), ...vacated, ...before], {
        type,
      }).passedHouseOn,
    ).toBe("2019-01-23");
  });

  test("a presentment listed after the signing does not hide the law's date", () => {
    const actions = [
      action("Presented to President.", { actionCode: "28000" }),
      action("Signed by President.", { actionCode: "E30000" }),
      action("Became Public Law No: 119-1.", { actionCode: "36000" }),
    ];
    const laws = publicLaw("119-1");
    expect(stage("hr", actions, { laws })).toBe("law");
    expect(milestones(actions, { laws }).becameLawOn).toBe("2026-01-05");
    // Without the law's number the stage goes by the latest action, and so does the date.
    expect(stage("hr", actions)).toBe("to-president");
    expect(milestones(actions).becameLawOn).toBeNull();
  });

  test("a signing counts for the date only if it counts for the stage", () => {
    const signed = [action("Signed by President.", { actionCode: "E30000" })];
    const input = { title: amendmentTitle };
    expect(stage("hjres", signed, input)).toBe("introduced");
    expect(milestones(signed, { type: "hjres", ...input })).toEqual(none);
    const laws = publicLaw("119-1");
    expect(stage("hjres", signed, { ...input, laws })).toBe("law");
    expect(
      milestones(signed, { type: "hjres", ...input, laws }).becameLawOn,
    ).toBe("2026-01-05");
  });

  test("a law known only from the list of laws has no date", () => {
    const actions = recorded("119.s.1077");
    const input = { type: "s" as const, laws: publicLaw("119-1") };
    expect(stage("s", actions, input)).toBe("law");
    expect(milestones(actions, input).becameLawOn).toBeNull();
  });

  // Every recorded bill, as it stood after each of its actions.
  const directory = new URL("../../test/fixtures/congress/", import.meta.url);
  const bills = readdirSync(directory).flatMap((name) => {
    const match = /^bill\.(\d+\.([a-z]+)\..+)\.actions\.json$/.exec(name);
    if (match === null) return [];
    const bill = match[1] as string;
    return [{ bill, type: match[2] as BillType, all: recorded(bill) }];
  });
  const signedBill = recorded("119.hr.9489");
  bills.push({
    bill: "119.hr.9489, with its presentment listed last",
    type: "hr",
    all: [
      ...signedBill.filter(({ actionCode }) => actionCode === "28000"),
      ...signedBill.filter(({ actionCode }) => actionCode !== "28000"),
    ],
  });

  // Each bill as it is, and as a joint resolution that proposes an amendment to the
  // Constitution, with and without a law's number, in a sitting Congress and an ended one.
  const variants = [false, true].flatMap((isAmendment) =>
    [[], publicLaw("119-1")].flatMap((laws) =>
      [false, true].map((congressEnded) => ({
        isAmendment,
        laws,
        congressEnded,
      })),
    ),
  );

  function* statesOf({ type, all }: (typeof bills)[number]) {
    for (const { isAmendment, laws, congressEnded } of variants) {
      const joint = type.startsWith("h") ? "hjres" : "sjres";
      const kind: Pick<StageInput, "type" | "title"> = isAmendment
        ? { type: joint, title: amendmentTitle }
        : { type, title: "A bill" };
      for (let start = 0; start <= all.length; start++) {
        const input = { ...kind, laws, actions: all.slice(start) };
        yield {
          at: `${JSON.stringify({ isAmendment, laws, congressEnded })} from action ${start}`,
          input,
          current: deriveStage({ ...input, congressEnded }),
        };
      }
    }
  }

  /** Whether an action, and so a date, says that the bill became law. */
  function hasLawAction(actions: StageInput["actions"]) {
    const has = (...codes: string[]) =>
      actions.some(({ actionCode }) => codes.includes(actionCode ?? ""));
    return (
      has("36000", "41000", "E40000") ||
      (has("32000") && has("34000")) ||
      actions.some(
        ({ actionCode, text }) =>
          actionCode === "E30000" && /^Signed by|unsigned/.test(text ?? ""),
      )
    );
  }

  test.each(bills)("agree with the stage of $bill throughout", (bill) => {
    for (const { at, input, current } of statesOf(bill)) {
      const dates = billMilestones(input);
      const isLaw = current === "law" || current === "veto-overridden";
      expect(dates.becameLawOn !== null, at).toBe(
        isLaw && hasLawAction(input.actions),
      );
      if (isLaw && input.laws.length === 0) {
        expect(dates.becameLawOn, at).not.toBeNull();
      }
      if (current === "introduced" || current === "in-committee") {
        expect(dates, at).toEqual(none);
      }
      if (current === "passed-house") {
        expect(dates.passedHouseOn, at).not.toBeNull();
        expect(dates.passedSenateOn, at).toBeNull();
        expect(dates.failedHouseOn, at).toBeNull();
      }
      if (current === "passed-senate") {
        expect(dates.passedSenateOn, at).not.toBeNull();
        expect(dates.passedHouseOn, at).toBeNull();
        expect(dates.failedSenateOn, at).toBeNull();
      }
      if (current === "failed-house") {
        expect(dates.failedHouseOn, at).not.toBeNull();
      }
      if (current === "failed-senate") {
        expect(dates.failedSenateOn, at).not.toBeNull();
      }
      if (current === "agreed-to") {
        expect(dates.passedHouseOn ?? dates.passedSenateOn, at).not.toBeNull();
      }
      if (
        current === "passed-both" ||
        current === "chambers-disagree" ||
        current === "sent-to-states"
      ) {
        expect(dates.passedHouseOn, at).not.toBeNull();
        expect(dates.passedSenateOn, at).not.toBeNull();
      }
    }
  });

  test("the recorded bills reach every stage the agreement is checked for", () => {
    const states = bills.flatMap((bill) => [...statesOf(bill)]);
    const reached = new Set(states.map(({ current }) => current));
    for (const expected of [
      "passed-house",
      "passed-senate",
      "failed-house",
      "failed-senate",
      "chambers-disagree",
      "passed-both",
      "law",
      "veto-overridden",
      "sent-to-states",
      "agreed-to",
      "died",
    ] as const) {
      expect(reached).toContain(expected);
    }
    // A law known only from the list of laws.
    expect(
      states.some(
        ({ current, input }) =>
          current === "law" && !hasLawAction(input.actions),
      ),
    ).toBe(true);
  });
});

describe("presidentDates", () => {
  test("gives the day a bill was sent to the president, and no veto for a law", () => {
    expect(presidentDates(recorded("119.hr.1"))).toEqual({
      sentOn: "2025-07-03",
      vetoedOn: null,
    });
  });

  test("gives the day of a veto", () => {
    const { sentOn, vetoedOn } = presidentDates(recorded("106.hr.2415"));
    expect(sentOn).not.toBeNull();
    expect(vetoedOn).not.toBeNull();
  });

  test("gives neither for a bill that never went to the president", () => {
    expect(presidentDates(recorded("119.hconres.14"))).toEqual({
      sentOn: null,
      vetoedOn: null,
    });
  });
});
