import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import type { BillStage, BillType } from "../db/schema";
import { deriveStage, type StageInput } from "./bill-stage";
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
    // Both chambers passed it, so it may still reach the president and has not died.
    expect(stage("s", housePassage, { congressEnded: true })).toBeNull();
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
      "119 H.R. 1520",
      "Resolving differences -- Senate actions: Senate agreed to the House amendment to the Senate amendment to H.R. 1520 by Yea-Nay Vote. 82 - 14. Record Vote Number: 305.",
      "20500",
      "passed-both",
    ],
    [
      "117 H.R. 1917",
      "Resolving differences -- House actions: On motion that the House suspend the rules and Agreed to by voice vote.",
      "19500",
      null,
    ],
  ])("%s: %s", (_bill, text, actionCode, expected) => {
    const disagreed = recordedTo("119.hr.6504", "2026-12-14");
    expect(stage("hr", [action(text, { actionCode }), ...disagreed])).toBe(
      expected,
    );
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
});

describe("a constitutional amendment", () => {
  // None has passed both chambers since 1978, so this gives an amendment's title to the
  // actions of a bill the Senate passed unchanged.
  const passedBoth = recorded("119.hr.7432");

  test.each(["hjres", "sjres"] as const)(
    "is recognised by the title of a recorded %s",
    (type) => {
      const { title } = billDetail.parse(fixture(`bill.119.${type}.1.json`));
      expect(stage(type, passedBoth, { title })).toBe("sent-to-states");
    },
  );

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
