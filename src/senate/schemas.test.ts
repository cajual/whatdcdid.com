import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { VoteError, voteKind, voteOutcome } from "../congress/vote-rules";
import { countCasts } from "../congress/votes";
import { createSenateClient } from "./client";
import {
  memberDataUrl,
  menuUrl,
  senateMembers,
  senateMenu,
  senateVote,
  senateVoteFile,
  voteFileUrl,
} from "./schemas";

function fixture(name: string): string {
  const file = new URL(`../../test/fixtures/votes/${name}`, import.meta.url);
  return readFileSync(file, "utf8");
}

const recordedVotes = [1, 299, 302, 316, 317, 331, 332, 338, 339, 340];
const recordedVote = (number: number, session = 2) =>
  fixture(`senate-vote.119.${session}.${number}.xml`);
const recordedMenu = fixture("senate-menu.119.2.xml");

/** Reads the text the way a run does. */
function clientFor(text: string) {
  return createSenateClient({
    fetch: async () => new Response(text),
    delay: async () => {},
  });
}
const readMenu = (text = recordedMenu) =>
  clientFor(text).get(menuUrl(119, 2), senateMenu);
const readMembers = (text = fixture("senate-members.xml")) =>
  clientFor(text).get(memberDataUrl, senateMembers);
const readFile = (text: string) =>
  clientFor(text).get(voteFileUrl(119, 2, 1), senateVoteFile);

/** The stored form of a vote file, with the menu's entry for its number. */
async function build(number: number, text = recordedVote(number), session = 2) {
  const { items } = await readMenu(fixture(`senate-menu.119.${session}.xml`));
  const item = items.find((entry) => entry?.number === number);
  if (!item) throw new Error(`the menu has no vote ${number}`);
  const members = await readMembers();
  return senateVote(
    item,
    await readFile(text),
    ({ lis_member_id }) => members.get(lis_member_id) ?? null,
  );
}

const kindOf = ({
  question,
  subject,
  amendment,
}: Awaited<ReturnType<typeof build>>) =>
  voteKind({
    chamber: "senate",
    question,
    subject,
    voteType: null,
    hasAmendment: amendment !== null,
    subjectIsNomination: /\bnomination\b/i.test(question),
  });

/** The text with one part replaced, which has to be there. */
function edit(text: string, from: string | RegExp, to: string): string {
  const found =
    typeof from === "string" ? text.includes(from) : from.test(text);
  if (!found) throw new Error(`${from} is not in the text`);
  return text.replace(from, to);
}

test("the addresses are the Senate's, with five digits in a vote file's", () => {
  expect(menuUrl(119, 2)).toBe(
    "https://www.senate.gov/legislative/LIS/roll_call_lists/vote_menu_119_2.xml",
  );
  expect(voteFileUrl(119, 2, 7)).toBe(
    "https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00007.xml",
  );
  expect(memberDataUrl).toBe(
    "https://www.senate.gov/legislative/LIS_MEMBER/cvc_member_data.xml",
  );
});

test("the menu gives each vote's number and a stamp of its fields", async () => {
  const menu = await readMenu();
  expect(menu).toMatchObject({ congress: 119, session: 2 });
  expect(menu.items).toHaveLength(30);
  expect(menu.items).not.toContain(null);
  expect(menu.items[0]).toEqual({
    congress: 119,
    session: 2,
    number: 340,
    listStamp:
      "340|20-Dec|S. 4784|On Cloture on the Motion to Proceed|Rejected|56|42",
  });
  // The question of a vote on an amendment names it in an element of its own.
  expect(menu.items.find((item) => item?.number === 267)?.listStamp).toMatch(
    /^267\|.*\|On the Amendment S\.Amdt\. \d+\|/,
  );
});

test("an entry for several nominations at once has their fields in its stamp", async () => {
  const find = async (text?: string) =>
    (await readMenu(text)).items.find((item) => item?.number === 331);
  const item = await find();
  expect(item).toMatchObject({
    listStamp:
      "331|20-Dec||||50|47|PN1479-14|On the Nomination|Confirmed|PN1430-8|On the Nomination|Confirmed",
  });
  const corrected = await find(
    edit(
      recordedMenu,
      /(PN1430-8<\/issue>\s*<question>On the Nomination<\/question>\s*<result>)Confirmed/,
      "$1Rejected",
    ),
  );
  expect(corrected?.listStamp).not.toBe(item?.listStamp);
});

test("a menu without votes is empty, and a malformed entry is null", async () => {
  const menu = (votes: string) =>
    readMenu(
      `<vote_summary><congress>119</congress><session>2</session>${votes}</vote_summary>`,
    );
  expect((await menu("<votes>\n</votes>")).items).toEqual([]);
  const { items } = await menu(
    "<votes><vote><vote_number>x</vote_number></vote></votes>",
  );
  expect(items).toEqual([null]);
  await expect(menu("")).rejects.toThrow("does not match");
});

test("the member data links the Senate's IDs to Bioguide IDs", async () => {
  const members = await readMembers();
  expect(members.size).toBe(27);
  expect(members.get("S428")).toBe("A000382");
});

test("a senator without a Bioguide ID is left out, and data with none at all is refused", async () => {
  const senator = (id: string) =>
    `<senator lis_member_id="S1"><bioguideId>${id}</bioguideId></senator>`;
  const other =
    '<senator lis_member_id="S2"><bioguideId>B000002</bioguideId></senator>';
  expect([
    ...(await readMembers(`<senators>${senator("")}${other}</senators>`)),
  ]).toEqual([["S2", "B000002"]]);
  await expect(
    readMembers(`<senators>${senator("")}</senators>`),
  ).rejects.toThrow("does not match");
});

test("a nomination is stored with its title as the subject and no bill", async () => {
  const vote = await build(1);
  expect(vote).toEqual({
    congress: 119,
    chamber: "senate",
    session: 2,
    number: 1,
    votedOn: "2026-01-05",
    votedAt: null,
    question: "On the Nomination",
    voteType: null,
    resultText: "Nomination Confirmed",
    requirement: "1/2",
    bill: null,
    amendment: null,
    subject:
      "Confirmation: Keith Bass, of Texas, to be an Assistant Secretary of Defense",
    tieBreaker: null,
    sourceUrl:
      "https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00001.htm",
    listStamp: expect.stringMatching(/^1\|/),
    positions: expect.any(Array),
  });
  expect(vote.positions[0]).toEqual({
    bioguideId: "A000382",
    name: "Angela Alsobrooks",
    party: "D",
    state: "MD",
    cast: "nay",
    castText: "Nay",
  });
  expect(countCasts(vote.positions)).toEqual({
    yeas: 5,
    nays: 4,
    present: 0,
    notVoting: 4,
  });
});

test("every recorded vote gives its day, its bill, and wording the rules know", async () => {
  const rows = [];
  for (const number of recordedVotes) {
    const vote = await build(number);
    const { bill } = vote;
    rows.push([
      number,
      vote.votedOn,
      bill && `${bill.congress} ${bill.type} ${bill.number}`,
      kindOf(vote),
      voteOutcome(vote.resultText),
      vote.requirement,
    ]);
  }
  expect(rows).toEqual([
    [1, "2026-01-05", null, "nomination", "passed", "1/2"],
    [299, "2026-12-09", "119 sconres 40", "procedural", "failed", "1/2"],
    [302, "2026-12-10", "119 sres 932", "procedural", "failed", "1/2"],
    [316, "2026-12-17", "119 hr 185", "veto-override", "passed", "2/3"],
    [317, "2026-12-18", "119 hr 11270", "passage", "passed", "1/2"],
    [331, "2026-12-20", null, "nomination", "passed", "1/2"],
    [332, "2026-12-20", "119 s 4668", "cloture", "passed", "3/5"],
    [338, "2026-12-20", null, "nomination", "passed", "1/2"],
    // Agreeing to the House's changes is none of the named kinds.
    [339, "2026-12-20", "119 s 1353", "other", "passed", "3/5"],
    [340, "2026-12-20", "119 s 4784", "cloture", "failed", "3/5"],
  ]);
});

test.each([
  ["S.", "s"],
  ["H.R.", "hr"],
  ["S.J.Res.", "sjres"],
  ["H.J.Res.", "hjres"],
  ["S.Con.Res.", "sconres"],
  ["H.Con.Res.", "hconres"],
  ["S.Res.", "sres"],
  ["H.Res.", "hres"],
])("the document type %s is %s", async (documentType, type) => {
  const text = edit(
    recordedVote(317),
    "<document_type>H.R.<",
    `<document_type>${documentType}<`,
  );
  expect((await build(317, text)).bill).toEqual({
    congress: 119,
    type,
    number: 11270,
  });
});

test("a vote on neither a bill nor a nomination has its title as the subject", async () => {
  const text = edit(
    recordedVote(317),
    /<document>.*<\/document>/s,
    "<document/>",
  );
  expect(await build(317, text)).toMatchObject({
    bill: null,
    subject: "H.R. 11270",
  });
  const missing = edit(text, "<document/>", "");
  expect(await build(317, missing)).toMatchObject({ bill: null });
});

test("a vote on many nominations is one vote, named by its title and not by one nominee", async () => {
  const vote = await build(331);
  expect(vote).toMatchObject({
    question: "On the Nomination",
    bill: null,
    amendment: null,
    subject:
      "Confirmation: En Bloc Nominations Provided for Under the Provisions of S. Res. 979",
  });
  expect(kindOf(vote)).toBe("nomination");
});

test("a decision of the chair about nominations confirms nobody", async () => {
  const vote = await build(524, recordedVote(524, 1), 1);
  expect(vote).toMatchObject({
    session: 1,
    votedOn: "2025-09-17",
    question: "On the Decision of the Chair",
    resultText: "Decision of Chair Not Sustained",
    bill: null,
    subject:
      "Shall the Decision of the Chair stand as the Judgment of the Senate?",
  });
  expect(kindOf(vote)).toBe("procedural");
  expect(voteOutcome(vote.resultText)).toBe("failed");
});

test("the vice president's vote on a tie is kept apart from the senators'", async () => {
  const vote = await build(372, recordedVote(372, 1), 1);
  expect(vote).toMatchObject({
    question: "On Passage of the Bill",
    bill: { congress: 119, type: "hr", number: 1 },
    tieBreaker: { by: "Vice President of the United States", cast: "Yea" },
  });
  const { yeas, nays, notVoting } = countCasts(vote.positions);
  expect(yeas).toBe(nays);
  expect(vote.positions).toHaveLength(yeas + nays + notVoting);
  expect(vote.positions.map(({ name }) => name).join()).not.toMatch(/vice/i);
  expect(kindOf(vote)).toBe("passage");
  expect(voteOutcome(vote.resultText)).toBe("passed");
});

test("a file without a tie breaker has none, and one without its vote is rejected", async () => {
  const text = recordedVote(372, 1);
  const element = /<tie_breaker>.*<\/tie_breaker>/s;
  for (const empty of ["", "<tie_breaker/>"]) {
    const vote = await build(372, edit(text, element, empty), 1);
    expect(vote.tieBreaker).toBeNull();
  }
  const noCast = edit(
    text,
    "<tie_breaker_vote>Yea</tie_breaker_vote>",
    "<tie_breaker_vote/>",
  );
  await expect(build(372, noCast, 1)).rejects.toThrow(VoteError);
});

test("a vote on an amendment keeps the bill that the amendment is to", async () => {
  const vote = await build(616, recordedVote(616, 1), 1);
  expect(vote).toMatchObject({
    question: "On the Amendment",
    amendment: "S.Amdt. 3937",
    bill: { congress: 119, type: "hr", number: 5371 },
    subject: "Collins Amdt. No. 3937",
  });
  expect(kindOf(vote)).toBe("amendment");
  expect(voteOutcome(vote.resultText)).toBe("passed");
});

test.each([
  ["S. 2", { congress: 119, type: "s", number: 2 }],
  ["S.Con.Res. 33", { congress: 119, type: "sconres", number: 33 }],
  ["Treaty Doc. 118-1", null],
  ["PN12-1", null],
  ["", null],
])("an amendment to %j is on the bill %o", async (name, bill) => {
  const text = edit(recordedVote(616, 1), ">H.R. 5371<", `>${name}<`);
  expect((await build(616, text, 1)).bill).toEqual(bill);
});

test("the subject falls back to the document's title, and then to nothing", async () => {
  const untitled = edit(
    recordedVote(1),
    /<vote_title>.*<\/vote_title>/,
    "<vote_title/>",
  );
  expect((await build(1, untitled)).subject).toBe(
    "Keith Bass, of Texas, to be an Assistant Secretary of Defense",
  );
  const nameless = edit(
    untitled,
    /<document_title>.*<\/document_title>/,
    "<document_title/>",
  );
  expect((await build(1, nameless)).subject).toBeNull();
});

test("an amendment is named, and an empty requirement is null", async () => {
  const named = edit(
    recordedVote(340),
    "<amendment_number/>",
    "<amendment_number>S.Amdt. 4272</amendment_number>",
  );
  const text = edit(
    named,
    "<majority_requirement>3/5</majority_requirement>",
    "<majority_requirement/>",
  );
  expect(await build(340, text)).toMatchObject({
    amendment: "S.Amdt. 4272",
    requirement: null,
  });
});

test.each([
  [
    "of 50 characters",
    `S.${" ".repeat(47)}2`,
    { congress: 119, type: "s", number: 2 },
  ],
  ["of 51 characters", `S.${" ".repeat(48)}2`, null],
  ["of 200,000 characters", `S.${" ".repeat(199_997)}2`, null],
  ["of 200,000 digits and a letter", `${"1".repeat(199_999)}x`, null],
])(
  "the amended document's number %s gives the bill %#",
  async (_name, number, bill) => {
    const file = await readFile(recordedVote(616, 1));
    const [amendment] = file.amendment;
    if (!amendment) throw new Error("the file has no amendment");
    amendment.amendment_to_document_number = number;
    const item = { congress: 119, session: 1, number: 616, listStamp: "616" };
    expect(senateVote(item, file, () => null).bill).toEqual(bill);
  },
);

test("the question falls back to the long one", async () => {
  const text = edit(
    recordedVote(1),
    "<question>On the Nomination</question>",
    "<question/>",
  );
  expect((await build(1, text)).question).toBe("On the Nomination PN12-1");
});

test("a senator who is not in the mapping has no Bioguide ID", async () => {
  const vote = await build(
    1,
    edit(recordedVote(1), "<lis_member_id>S428<", "<lis_member_id>S999<"),
  );
  expect(vote.positions[0]).toMatchObject({
    bioguideId: null,
    name: "Angela Alsobrooks",
  });
});

test("Guilty and Not Guilty count as yea and nay", async () => {
  const text = recordedVote(1)
    .replaceAll("<vote_cast>Yea<", "<vote_cast>Guilty<")
    .replaceAll("<vote_cast>Nay<", "<vote_cast>Not Guilty<");
  expect(countCasts((await build(1, text)).positions)).toMatchObject({
    yeas: 5,
    nays: 4,
  });
});

test("a senator who gives a live pair is present, whatever attributes the cast has", async () => {
  const file = await readFile(fixture("senate-vote.115.2.223.xml"));
  const item = { congress: 115, session: 2, number: 223, listStamp: "223" };
  const vote = senateVote(item, file, () => null);
  expect(countCasts(vote.positions)).toEqual({
    yeas: 3,
    nays: 4,
    present: 1,
    notVoting: 1,
  });
  expect(vote.positions.find(({ cast }) => cast === "present")).toMatchObject({
    name: "Lisa Murkowski",
    castText: "Present, Giving Live Pair",
  });
});

test("only a cast may have attributes, and it must have a word", async () => {
  for (const [from, to] of [
    ["<party>D<", '<party a="1">D<'],
    ["<vote_cast>Nay</vote_cast>", '<vote_cast pair="S1"/>'],
  ] as const) {
    await expect(readFile(edit(recordedVote(1), from, to))).rejects.toThrow(
      "does not match",
    );
  }
});

test.each<[string, string | RegExp, string]>([
  ["a cast we do not know", "<vote_cast>Nay<", "<vote_cast>Maybe<"],
  ["a blank cast", "<vote_cast>Nay</vote_cast>", "<vote_cast/>"],
  ["one member too few", /<member>.*?<\/member>/s, ""],
  ["a member counted elsewhere", "<vote_cast>Nay<", "<vote_cast>Yea<"],
  ["a present count that no member has", "<present/>", "<present>1</present>"],
  ["no members", /<members>.*<\/members>/s, "<members/>"],
  ["a date in another form", "January 5, 2026", "5 January 2026"],
  ["a month that does not exist", "January 5, 2026", "Januar 5, 2026"],
  ["a day that does not exist", "January 5, 2026", "February 30, 2026"],
  ["no result", /<vote_result>.*<\/vote_result>/, "<vote_result/>"],
])("a vote with %s is rejected", async (_name, from, to) => {
  await expect(build(1, edit(recordedVote(1), from, to))).rejects.toThrow(
    VoteError,
  );
});

test("a vote without members is rejected even if its counts are empty too", async () => {
  const text = recordedVote(1)
    .replace(/<members>.*<\/members>/s, "<members/>")
    .replace(/<count>.*<\/count>/s, () =>
      ["<count>", "<yeas/><nays/><present/><absent/>", "</count>"].join(""),
    );
  await expect(build(1, text)).rejects.toThrow("no member's vote");
});

test("a vote without any question is rejected", async () => {
  const text = recordedVote(1)
    .replace(/<vote_question_text>.*<\/vote_question_text>/, "")
    .replace(/<question>.*<\/question>/, "<question/>");
  await expect(build(1, text)).rejects.toThrow(VoteError);
});

test("the page for a vote that does not exist is not a vote file", async () => {
  await expect(
    readFile(fixture("senate-vote-missing.txt")),
  ).rejects.toMatchObject({ status: 200, isMissing: true });
});

// Every question and result of the two full menus recorded on 2026-12-31.
test.each([
  ["On the Cloture Motion", "cloture"],
  ["On the Cloture Motion S.Amdt. 1", "cloture"],
  ["On Cloture on the Motion to Proceed", "cloture"],
  ["On the Nomination", "nomination"],
  ["On the Motion", "procedural"],
  ["On the Motion S.Amdt. 1", "procedural"],
  ["On the Motion to Proceed", "procedural"],
  ["On the Motion to Discharge", "procedural"],
  ["On the Motion to Table", "procedural"],
  ["On the Motion to Table S.Amdt. 1", "procedural"],
  ["On the Point of Order", "procedural"],
  ["On the Decision of the Chair", "procedural"],
  ["On the Decision of the Chair S.Amdt. 1", "procedural"],
  ["On the Motion to Reconsider", "procedural"],
  ["On the Motion to Recommit", "procedural"],
  ["On the Motion to Adjourn", "procedural"],
  ["On the Amendment S.Amdt. 1", "amendment"],
  ["On Passage of the Bill", "passage"],
  ["On the Joint Resolution", "passage"],
  ["On the Concurrent Resolution", "passage"],
  ["On the Resolution", "passage"],
  ["On Overriding the Veto", "veto-override"],
])("the menu's question %s is %s", (question, kind) => {
  expect(
    voteKind({
      chamber: "senate",
      question,
      subject: null,
      voteType: null,
      hasAmendment: question.includes("S.Amdt."),
      subjectIsNomination: question.includes("Nomination"),
    }),
  ).toBe(kind);
});

test.each([
  ["Agreed to", "passed"],
  ["Rejected", "failed"],
  ["Confirmed", "passed"],
  ["Passed", "passed"],
  ["Well Taken", "passed"],
  ["Veto Overridden", "passed"],
  ["Sustained", "passed"],
  ["Not Sustained", "failed"],
])("the menu's result %s is %s", (result, outcome) => {
  expect(voteOutcome(result)).toBe(outcome);
});
