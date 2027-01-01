import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { Filer } from "./docket";
import {
  type JudgedCase,
  judgmentVotes,
  namesOtherCases,
  type Position,
  ROSTER_NOT_CHECKED,
  readJudgment,
} from "./judgment";
import { ROSTER_CHECKED_THROUGH } from "./justices";

interface Recorded {
  term: number;
  rNumber: number;
  docketNumber: string;
  decidedOn: string;
  authorCode: string;
  filer: Filer | null;
  entry: string;
}

/** The entry of each of the 76 opinions of the terms 2025 and 2026. */
const entries: Recorded[] = JSON.parse(
  readFileSync(
    new URL(
      "../../test/fixtures/supreme-court/docket-entries.json",
      import.meta.url,
    ),
    "utf8",
  ),
);

const letters: Record<Position, string> = {
  majority: "M",
  "concurred-in-judgment": "C",
  "in-part": "P",
  dissented: "D",
  "did-not-take-part": "N",
};

/** The positions as "M: NG R | D: T", with the author first, or why there are none. */
function describe(entry: string, judged: JudgedCase): string {
  const { positions, refusal } = readJudgment(entry, judged);
  if (!positions) return `none: ${refusal}`;
  return Object.entries(letters)
    .map(([position, letter]) => {
      const codes = positions
        .filter((justice) => justice.position === position)
        .sort((a, b) => Number(b.isAuthor) - Number(a.isAuthor))
        .map(({ justiceCode }) => justiceCode);
      return codes.length > 0 ? `${letter}: ${codes.join(" ")}` : "";
    })
    .filter(Boolean)
    .join(" | ");
}

/** The same with the codes of each side in one order, or the reason as it is. */
const sortCodes = (line: string) =>
  line.startsWith("none")
    ? line
    : line
        .split(" | ")
        .map((side) => side.split(" ").sort().join(" "))
        .join(" | ");

const judged: JudgedCase = {
  docketNumber: "25-1",
  decidedOn: "2026-06-29",
  authorCode: "R",
  filer: "petitioner",
};
const reversed = "Judgment REVERSED and case REMANDED. ";
const conservative = "Thomas, Alito, Gorsuch, Kavanaugh, and Barrett, JJ.,";
const sixToThree = `Roberts, C. J., delivered the opinion of the Court, in which ${conservative} joined. Kagan, J., filed a dissenting opinion, in which Sotomayor and Jackson, JJ., joined.`;

const unanimous = (author: string) =>
  `M: ${[author, ..."R T A SS EK NG BK AB KJ".split(" ").filter((code) => code !== author)].join(" ")}`;

// These lines were written after the rules had been run on the entries, so they are not an
// independent reading. Each was then compared with the words of its entry, and a second reader
// confirmed the 49 that place the justices.
const expected: Record<string, string> = {
  "25-459": unanimous("NG"),
  "24-43": "M: BK R T A NG AB | P: SS EK KJ",
  "24-621": "M: BK R T A NG AB | D: EK SS KJ",
  "25-365": "M: R SS EK AB KJ | P: BK | D: T NG A",
  "24-1260": "none: no place for Kavanaugh",
  "25-112": "none: no place for Thomas",
  "25A312": "none: an application",
  "25-332": "M: R A NG BK AB | P: T | D: SS EK KJ",
  "24-1068": "M: BK R T A SS EK AB | D: KJ NG",
  "25-5": "M: A R T NG BK AB | D: SS EK KJ",
  "24-1046": "M: A R T NG BK AB | D: EK KJ SS",
  "24-856": "M: AB R T A NG BK | P: KJ EK | D: SS",
  "24-699": "M: BK R T A NG AB | D: EK SS KJ",
  "23-1197": "M: NG R T A BK AB | D: KJ SS EK",
  "25-95": "none: Gorsuch placed twice",
  "25-429": "M: T R A NG BK AB | D: KJ SS EK",
  "24-1234": "M: NG R T SS BK AB KJ | C: A EK",
  "24-1063": "M: EK R A SS NG BK AB KJ | D: T",
  "25-197": "M: SS T A BK KJ | D: AB R EK NG",
  "25-6": unanimous("KJ"),
  "24-345": "M: AB R T A NG BK | D: EK KJ SS",
  "25-5146": unanimous("EK"),
  "24-889": unanimous("KJ"),
  "25-466": unanimous("NG"),
  "25-406": "M: R A SS EK NG BK AB KJ | D: T",
  "24-820": "M: AB R T A NG BK | D: SS EK KJ",
  "24-556": "M: AB R T A NG BK | C: SS EK | D: KJ",
  "24-7351": "M: BK R SS EK KJ | D: NG T A AB",
  "24-935": unanimous("NG"),
  "23-1209": unanimous("KJ"),
  "24-983": "M: T R A SS NG BK AB KJ | D: EK",
  "24-1238": unanimous("AB"),
  "25-83": unanimous("SS"),
  "24-781": unanimous("NG"),
  "24-109": "M: A R T NG BK AB | D: EK SS KJ",
  "24-783": unanimous("SS"),
  "24-924": "M: T SS EK NG AB KJ | D: A R BK",
  "24-813": "M: T R SS EK NG BK AB | C: KJ | N: A",
  "24-539": "M: NG R T A SS EK BK AB | D: KJ",
  "24-1056": "M: NG R T SS EK BK AB KJ | D: A",
  "24-171": "M: T R A EK NG BK AB | C: SS KJ",
  "24-993": unanimous("EK"),
  "24-777": unanimous("KJ"),
  "24-1021": unanimous("SS"),
  "24-557": "M: KJ R A SS EK BK AB | C: T NG",
  "24-758": "M: EK R SS NG BK AB KJ | C: A | P: T",
  "24-724": unanimous("SS"),
  "24-351": "M: T R A BK AB | D: SS EK NG KJ",
  "24-440": "M: AB R T A SS EK NG BK | C: KJ",
  "24-482": unanimous("BK"),
  "24-808": "M: A R T EK NG BK AB KJ | C: SS",
  "24-624": unanimous("EK"),
  "24-568": "M: R T A NG BK | C: AB EK | D: KJ SS",
  "24-5438": "none: no place for Barrett",
};

test("each recorded entry places the justices as its words say, or nobody", () => {
  const read = Object.fromEntries(
    entries.map(({ entry, ...judged }) => [
      judged.docketNumber,
      sortCodes(describe(entry, judged)),
    ]),
  );
  const refused = ["25-1083", "24-1287", "24-5774"];
  for (const { docketNumber, authorCode } of entries) {
    const line = read[docketNumber];
    if (authorCode === "PC") expect(line).toMatch(/^none: /);
    else if (refused.includes(docketNumber)) {
      expect(line).toMatch(/^none: (?:names|clause|sentence) "/);
    } else {
      expect({ [docketNumber]: line }).toEqual({
        [docketNumber]: sortCodes(expected[docketNumber] ?? "missing"),
      });
    }
  }
  expect(Object.values(read)).toHaveLength(76);
});

test("each recorded entry has its result, or none if it is on an application", () => {
  const results = (docket: string) => {
    const recorded = entries.find((entry) => entry.docketNumber === docket);
    if (!recorded) throw new Error(`no entry of ${docket}`);
    const { result, isRemanded, prevailingParty } = readJudgment(
      recorded.entry,
      recorded,
    );
    return [result, isRemanded, prevailingParty];
  };
  expect(results("25-459")).toEqual(["reversed", true, "petitioner"]);
  expect(results("25-297")).toEqual(["reversed", false, "petitioner"]);
  // The question goes back to the court below, so nobody has won yet.
  expect(results("25-112")).toEqual(["vacated", true, null]);
  expect(results("25-365")).toEqual(["affirmed", false, "respondent"]);
  expect(results("24-758")).toEqual(["affirmed", true, "respondent"]);
  // An appeal, so the docket names an appellee.
  expect(results("24-109")).toEqual(["affirmed", true, "appellee"]);
  expect(results("24-872")).toEqual(["dismissed", false, null]);
  // Two cases with different results, and one reversed only in part.
  expect(results("25-406")).toEqual(["mixed", true, null]);
  expect(results("24-1021")).toEqual(["mixed", true, null]);
  expect(results("24-1287")).toEqual(["mixed", true, null]);
  expect(results("24-5774")).toEqual(["mixed", true, null]);
  for (const recorded of entries) {
    const { result, prevailingParty } = readJudgment(recorded.entry, recorded);
    const isApplication = recorded.docketNumber.includes("A");
    expect(result === null).toBe(isApplication);
    if (isApplication) expect(prevailingParty).toBeNull();
  }
});

test("Trump v. Cook, which a looser parser got wrong, places nobody and has no winner", () => {
  const cook = entries.find(({ docketNumber }) => docketNumber === "25A312");
  expect(cook?.entry).toContain("Application (25A312) denied by the Court.");
  expect(readJudgment(cook?.entry ?? "", cook ?? judged)).toEqual({
    result: null,
    isRemanded: null,
    prevailingParty: null,
    positions: null,
    refusal: "an application",
    refusalCode: "application",
    majorityCount: null,
    dissentCount: null,
  });
});

test("the counts have those who concurred in the judgment in the majority, and not who took no part", () => {
  const counts = (docket: string) => {
    const recorded = entries.find((entry) => entry.docketNumber === docket);
    const { majorityCount, dissentCount } = readJudgment(
      recorded?.entry ?? "",
      recorded ?? judged,
    );
    return [majorityCount, dissentCount];
  };
  expect(counts("25-459")).toEqual([9, 0]);
  expect(counts("24-621")).toEqual([6, 3]);
  expect(counts("24-568")).toEqual([7, 2]);
  expect(counts("24-813")).toEqual([8, 0]);
  // A justice who agreed in part is on neither side.
  expect(counts("25-332")).toEqual([null, null]);
  // Nobody is placed.
  expect(counts("24-1260")).toEqual([null, null]);
});

test("several cases with one result have that result, and no winner", () => {
  const read = (judgment: string) =>
    readJudgment(`${judgment} ${sixToThree}`, judged);
  expect(
    read("Judgment in No. 25-1 is REVERSED; judgment in No. 25-2 is REVERSED."),
  ).toMatchObject({
    result: "reversed",
    isRemanded: false,
    prevailingParty: null,
  });
  // Only one of them is sent back, so "reversed, and sent back" would not hold for both.
  expect(
    read(
      "Judgment in No. 25-1 is REVERSED; judgment in No. 25-2 is REVERSED and case REMANDED.",
    ),
  ).toMatchObject({ result: "mixed", prevailingParty: null });
  expect(
    read("Judgment in No. 25-1 is REVERSED; judgment in No. 25-2 is AFFIRMED."),
  ).toMatchObject({ result: "mixed", prevailingParty: null });
});

test.each([
  ["Judgment AFFIRMED in part, REVERSED in part, and case REMANDED.", true],
  ["Judgment AFFIRMED in part and VACATED in part.", false],
])("%s is a mixed result for neither side", (judgment, isRemanded) => {
  expect(readJudgment(`${judgment} ${sixToThree}`, judged)).toMatchObject({
    result: "mixed",
    isRemanded,
    prevailingParty: null,
    majorityCount: 6,
  });
});

test("a case that goes back only to be dismissed has a result and no winner", () => {
  const entry = `Judgment REVERSED and case REMANDED with instructions to dismiss for lack of jurisdiction. ${sixToThree}`;
  expect(readJudgment(entry, judged)).toMatchObject({
    result: "reversed",
    prevailingParty: null,
  });
});

test("a result for a side that the docket names otherwise has no winner", () => {
  const entry = reversed + sixToThree;
  expect(readJudgment(entry, { ...judged, filer: null })).toMatchObject({
    result: "reversed",
    prevailingParty: null,
  });
  expect(
    readJudgment(entry, { ...judged, docketNumber: "26A1" }),
  ).toMatchObject({ result: null, prevailingParty: null, positions: null });
});

test.each([
  "Judgment REVERSED as to Count 1. ",
  "Judgment REVERSED and case REMANDED with instructions to enter judgment. ",
  "Judgment REVERSED. Judgment in No. 25-2 is modified. ",
  "Judgment REVERSED. The judgment in No. 25-2 is also AFFIRMED. ",
  "Judgment REVERSED by an equally divided Court. ",
  "Appeal DISMISSED for want of jurisdiction. ",
  "Motion GRANTED. Judgment REVERSED. ",
  "Judgment  REVERSED. ",
  "",
])("%j is not read", (judgment) => {
  expect(readJudgment(judgment + sixToThree, judged)).toMatchObject({
    result: null,
    isRemanded: null,
    prevailingParty: null,
    positions: null,
    majorityCount: null,
  });
});

test.each([
  ["Judgment in No. 25-1 is REVERSED. ", "25-1", "reversed"],
  ["Judgment in No. 25-1 is REVERSED. ", "25-1, 25-2", "reversed"],
  ["Judgment in No. 25-2 is AFFIRMED. ", "25-1", null],
  ["Judgment in No. 25-2 is AFFIRMED. ", "25-1, 25-2", null],
  ["Judgment in No. 25-10 is AFFIRMED. ", "25-1", null],
  ["No. 25-2, adjudged to be AFFIRMED. ", "25-1", null],
  [
    "Judgment in No. 25-2 is AFFIRMED. Judgment in No. 25-3 is REVERSED. ",
    "25-1",
    null,
  ],
  [
    "Judgment in No. 25-2 is AFFIRMED. Judgment in No. 25-1 is REVERSED. ",
    "25-1",
    "mixed",
  ],
])(
  "%jfor the case %s gives the result %s",
  (judgment, docketNumber, result) => {
    const read = readJudgment(judgment + sixToThree, {
      ...judged,
      docketNumber,
    });
    expect(read.result).toBe(result);
    expect(read.prevailingParty).toBe(
      result === "reversed" ? "petitioner" : null,
    );
  },
);

test("a result named again after the opinion is not read", () => {
  const entry = `${reversed}${sixToThree} Judgment in No. 25-2 AFFIRMED.`;
  expect(readJudgment(entry, judged)).toMatchObject({
    result: null,
    positions: null,
  });
});

const court = `Roberts, C. J., delivered the opinion of the Court, in which`;
test.each([
  [
    "an unknown name",
    `${court} Thomas, Alito, Gorsuch, Kavanaugh, and Garland, JJ., joined. Kagan, J., filed a dissenting opinion, in which Sotomayor and Jackson, JJ., joined.`,
    /^names /,
  ],
  [
    "a justice who is not named",
    `${court} Thomas, Alito, Gorsuch, and Barrett, JJ., joined. Kagan, J., filed a dissenting opinion, in which Sotomayor and Jackson, JJ., joined.`,
    /^no place for Kavanaugh$/,
  ],
  [
    "a justice on both sides",
    `${court} ${conservative} joined. Kagan, J., filed a dissenting opinion, in which Sotomayor, Barrett, and Jackson, JJ., joined.`,
    /^Barrett placed twice$/,
  ],
  [
    "a concurring opinion by a justice who dissented",
    `${sixToThree} Jackson, J., filed a concurring opinion.`,
    /^Jackson placed twice$/,
  ],
  [
    "part of a dissent joined by a justice of the majority",
    `${court} ${conservative} joined. Kagan, J., filed a dissenting opinion, in which Sotomayor and Jackson, JJ., joined, and in which Barrett, J., joined as to Part I.`,
    /^Barrett placed twice$/,
  ],
  [
    "an opinion concurring in the judgment from a unanimous Court",
    "Roberts, C. J., delivered the opinion for a unanimous Court. Thomas, J., filed an opinion concurring in the judgment.",
    /^Thomas placed twice$/,
  ],
  [
    "another wording for who joined",
    `${court} all other Members joined.`,
    /^clause /,
  ],
  [
    "another wording for a part",
    `${court} ${conservative} joined as to the result. Kagan, J., filed a dissenting opinion, in which Sotomayor and Jackson, JJ., joined.`,
    /^clause /,
  ],
  [
    "a sentence that is not known",
    `${sixToThree} Thomas, J., filed a statement.`,
    /^sentence /,
  ],
  [
    "two dissents joined in one sentence",
    `${court} ${conservative} joined. Kagan, J., and Sotomayor, J., filed dissenting opinions, in which Jackson, J., joined.`,
    /^sentence /,
  ],
  [
    "two opinions of the Court",
    `${sixToThree} Roberts, C. J., delivered the opinion of the Court.`,
    /^more than one author$/,
  ],
  [
    "another author than the list has",
    sixToThree
      .replace("Roberts, C. J.,", "Thomas, J.,")
      .replace("Thomas, Alito", "Roberts, C. J., and Alito"),
    /^another author than the list$/,
  ],
  ["an entry without its end", sixToThree.slice(0, -1), /does not end$/],
])("%s places nobody, and the result stays", (_, opinion, refusal) => {
  const judgment = readJudgment(reversed + opinion, judged);
  expect(judgment).toMatchObject({
    result: "reversed",
    positions: null,
    majorityCount: null,
    dissentCount: null,
  });
  expect(judgment.refusal).toMatch(refusal);
});

test("dissenters who are not outnumbered place nobody", () => {
  const entry = `${reversed}${court} Thomas, Alito, and Gorsuch, JJ., joined. Kagan, J., filed a dissenting opinion, in which Sotomayor, Kavanaugh, Barrett, and Jackson, JJ., joined.`;
  expect(describe(entry, judged)).toBe("none: the dissenters are not fewer");
  const tie = `${reversed}${court} Thomas, Alito, and Gorsuch, JJ., joined. Kagan, J., filed a dissenting opinion, in which Sotomayor, Kavanaugh, and Jackson, JJ., joined. Barrett, J., took no part in the decision of the case.`;
  expect(describe(tie, judged)).toBe("none: the dissenters are not fewer");
  const inPart = `${reversed}${court} Thomas, Alito, and Gorsuch, JJ., joined, and in which Barrett, J., joined as to Part I. Kagan, J., filed a dissenting opinion, in which Sotomayor, Kavanaugh, and Jackson, JJ., joined.`;
  expect(describe(inPart, judged)).toBe("M: R T A NG | P: AB | D: EK SS BK KJ");
});

test("after the day the roster was checked, a unanimous Court places nobody and named justices still do", () => {
  const unanimousCourt = `${reversed}Roberts, C. J., delivered the opinion for a unanimous Court.`;
  const on = (decidedOn: string) => ({ ...judged, decidedOn });
  expect(describe(unanimousCourt, on(ROSTER_CHECKED_THROUGH))).toBe(
    unanimous("R"),
  );
  expect(readJudgment(unanimousCourt, on("2026-12-10"))).toMatchObject({
    result: "reversed",
    prevailingParty: "petitioner",
    positions: null,
    refusal: ROSTER_NOT_CHECKED,
    majorityCount: null,
    dissentCount: null,
  });
  expect(describe(reversed + sixToThree, on("2026-12-10"))).toBe(
    "M: R T A NG BK AB | D: EK SS KJ",
  );
});

test("the votes are named as for and against the judgment", () => {
  expect(judgmentVotes({ majorityCount: 7, dissentCount: 2 })).toEqual({
    forJudgment: 7,
    against: 2,
  });
  expect(judgmentVotes({ majorityCount: null, dissentCount: null })).toBeNull();
});

test("an entry says whether it names other cases", () => {
  const naming = entries
    .filter(({ entry }) => namesOtherCases(entry))
    .map(({ docketNumber }) => docketNumber);
  expect(naming).toEqual([
    "26A124",
    "24-43",
    "25-1083",
    "25-406",
    "24-820",
    "24-109",
    "24-1021",
    "24-1287",
  ]);
});

test("a per curiam opinion with one noted dissent places nobody", () => {
  const entry =
    "Petition GRANTED. Judgment REVERSED and case REMANDED for further proceedings consistent with the opinion of the Court. Opinion per curiam. (Detached Opinion) Justice Jackson, dissenting. (Detached Opinion)";
  expect(readJudgment(entry, { ...judged, authorCode: "PC" })).toMatchObject({
    result: "reversed",
    prevailingParty: "petitioner",
    positions: null,
    refusal: "unsigned",
  });
});

test("a unanimous Court leaves out who took no part", () => {
  const entry = `${reversed}Roberts, C. J., delivered the opinion for a unanimous Court. Alito, J., took no part in the consideration or decision of the case.`;
  expect(describe(entry, judged)).toBe("M: R T SS EK NG BK AB KJ | N: A");
  expect(readJudgment(entry, judged)).toMatchObject({
    majorityCount: 8,
    dissentCount: 0,
  });
});

test("a justice who was not yet on the Court is not placed", () => {
  const entry = `${reversed}Roberts, C. J., delivered the opinion for a unanimous Court.`;
  const before = { ...judged, decidedOn: "2022-06-29" };
  expect(describe(entry, before)).toBe("M: R T A SS EK NG BK AB");
  expect(describe(reversed + sixToThree, before)).toBe(
    "none: a justice not sitting",
  );
});

test("a long entry is read or refused in linear time", {
  timeout: 60_000,
}, () => {
  // Far more than readDocket lets through. Each takes milliseconds.
  const count = 900_000;
  for (const piece of [
    "in part, and affirmed ",
    "a, and in which ",
    "J. ",
    "Thomas, ",
  ]) {
    const before = process.cpuUsage();
    readJudgment(
      `Judgment AFFIRMED in part, REVERSED ${piece.repeat(count / piece.length)}`,
      judged,
    );
    readJudgment(reversed + court + piece.repeat(count / piece.length), judged);
    const { user, system } = process.cpuUsage(before);
    expect((user + system) / 1_000_000).toBeLessThan(10);
  }
});
