import { expect, test } from "vitest";
import type { VoteKind, VoteOutcome, VotePosition } from "../db/schema";
import {
  castOf,
  electionCastOf,
  VoteError,
  voteKind,
  voteOutcome,
} from "./vote-rules";

test.each<[string, VotePosition]>([
  ["Yea", "yea"],
  ["Aye", "yea"],
  ["Guilty", "yea"],
  ["Nay", "nay"],
  ["No", "nay"],
  ["Not Guilty", "nay"],
  ["Present", "present"],
  ["Not Voting", "not-voting"],
  // A senator who pairs with an absent colleague and does not vote.
  ["Present, Giving Live Pair", "present"],
])("a cast of %j is %s", (text, cast) => {
  expect(castOf(text)).toBe(cast);
});

// "constructor" would be found on a plain object used as the table.
test.each(["", " ", "yea", "Present, Giving", "Jeffries", "constructor"])(
  "a cast of %j is rejected",
  (text) => {
    expect(() => castOf(text)).toThrow(VoteError);
  },
);

test.each<[string, VotePosition]>([
  ["Present", "present"],
  ["Not Voting", "not-voting"],
  ["Johnson (LA)", "other"],
  ["Emmer", "other"],
  // In an election this would be a name like any other.
  ["Yea", "other"],
])("a cast of %j in an election is %s", (text, cast) => {
  expect(electionCastOf(text)).toBe(cast);
});

test.each<[string, VoteOutcome | null]>([
  // Every result in the recorded House lists.
  ["Passed", "passed"],
  ["Failed", "failed"],
  ["Agreed to", "passed"],
  // The other results in the recorded Senate list.
  ["Rejected", "failed"],
  ["Confirmed", "passed"],
  ["Veto Overridden", "passed"],
  ["Well Taken", "passed"],
  // The results in the recorded Senate vote files.
  ["Nomination Confirmed", "passed"],
  ["Motion to Proceed Rejected", "failed"],
  ["Motion to Discharge Rejected", "failed"],
  ["Bill Passed", "passed"],
  ["Cloture Motion Agreed to", "passed"],
  ["Motion Agreed to", "passed"],
  ["Cloture on the Motion to Proceed Rejected", "failed"],
  // Not recorded. Each holds the words of the opposite outcome.
  ["Amendment Not Agreed to", "failed"],
  ["Veto Sustained", "failed"],
  ["Decision of Chair Not Sustained", "failed"],
  ["Decision of Chair Sustained", "passed"],
  ["Point of Order Not Well Taken", "failed"],
  ["Resolution Defeated", "failed"],
  ["Not Passed", "failed"],
  ["Bill Not Passed", "failed"],
  ["Nomination Not Confirmed", "failed"],
  ["Veto Not Overridden", "failed"],
  ["Well Taken, Motion not  agreed to", "failed"],
  ["Johnson (LA)", null],
  ["", null],
])("a result of %j is %s", (text, outcome) => {
  expect(voteOutcome(text)).toBe(outcome);
});

type KindInput = Parameters<typeof voteKind>[0];

function house(question: string, more: Partial<KindInput> = {}): KindInput {
  return {
    chamber: "house",
    question,
    subject: null,
    voteType: "Recorded Vote",
    hasAmendment: false,
    subjectIsNomination: false,
    ...more,
  };
}

function senate(question: string, more: Partial<KindInput> = {}): KindInput {
  return house(question, { chamber: "senate", voteType: null, ...more });
}

const onAmendment = { hasAmendment: true };
const onNomination = { subjectIsNomination: true };

test.each<[VoteKind, KindInput]>([
  // Every question in the recorded House votes.
  ["quorum", house("Call of the House", { voteType: "Quorum" })],
  ["quorum", house("Call By States", { voteType: "Quorum" })],
  ["election", house("Election of the Speaker", { voteType: "Yea-and-Nay" })],
  ["procedural", house("On Ordering the Previous Question")],
  ["passage", house("On Motion to Suspend the Rules and Pass")],
  ["passage", house("On Agreeing to the Resolution")],
  ["amendment", house("On Agreeing to the Amendment", onAmendment)],
  // Every question in the recorded Senate list and vote files.
  ["nomination", senate("On the Nomination", onNomination)],
  ["nomination", senate("On the Nomination PN12-1", onNomination)],
  ["cloture", senate("On the Cloture Motion")],
  ["cloture", senate("On the Cloture Motion S. 4668")],
  ["cloture", senate("On the Cloture Motion", onAmendment)],
  ["cloture", senate("On the Cloture Motion", onNomination)],
  ["cloture", senate("On Cloture on the Motion to Proceed S. 4784")],
  ["veto-override", senate("On Overriding the Veto H.R. 185")],
  ["passage", senate("On Passage of the Bill H.R. 11270")],
  ["passage", senate("On the Joint Resolution")],
  ["passage", senate("On the Concurrent Resolution")],
  ["passage", senate("On the Resolution")],
  ["amendment", senate("On the Amendment", onAmendment)],
  ["amendment", senate("On the Amendment\n        S.Amdt. 4272")],
  ["procedural", senate("On the Motion to Proceed S.Con.Res. 40")],
  ["procedural", senate("On the Motion to Proceed", onNomination)],
  ["procedural", senate("On the Motion to Discharge S.Res. 932")],
  ["procedural", senate("On the Motion to Table")],
  ["procedural", senate("On the Motion to Table", onAmendment)],
  ["procedural", senate("On the Motion")],
  ["procedural", senate("On the Motion", onAmendment)],
  ["procedural", senate("On the Point of Order")],
  // It settles the text of a bill, so it is neither procedure nor a vote on an amendment.
  [
    "other",
    senate(
      "On the Motion (Motion to Concur in the House Amendment to S. 1353)",
    ),
  ],
  // The Senate's short question leaves it to the title to say which motion it was.
  [
    "other",
    senate("On the Motion", {
      subject: "Motion to Concur in the House Amendment to S. 1353",
    }),
  ],
  [
    "procedural",
    senate("On the Motion", {
      subject:
        "Motion to Waive All Applicable Budgetary Discipline Re: Coons Amdt. No. 5457",
      hasAmendment: true,
    }),
  ],
  // It waives a budget rule for the motion to concur, and accepts nothing.
  [
    "procedural",
    senate("On the Motion", {
      subject:
        "Motion to Waive All Applicable Budgetary Discipline Re: Motion to Concur in the House Amendment to H.R. 1520",
    }),
  ],
  [
    "procedural",
    senate("On the Motion to Table", {
      subject: "Motion to Table the Motion to Concur",
    }),
  ],
  // The rest of the questions in the first session of the 119th Congress.
  ["procedural", senate("On the Decision of the Chair")],
  ["procedural", senate("On the Decision of the Chair", onNomination)],
  ["procedural", senate("On the Decision of the Chair", onAmendment)],
  ["procedural", senate("On the Motion to Reconsider", onNomination)],
  ["procedural", senate("On the Motion to Recommit")],
  ["procedural", senate("On the Motion to Adjourn")],
  // Not recorded.
  [
    "veto-override",
    house(
      "Passage, Objections of the President to the Contrary Notwithstanding",
    ),
  ],
  ["veto-override", senate("On Overriding the Veto")],
  ["procedural", house("On Motion to Refer the Veto Message to Committee")],
  ["procedural", senate("On the Motion to Table the Veto Message")],
  ["passage", house("On Passage")],
  ["passage", house("On Motion to Suspend the Rules and Agree, as Amended")],
  ["passage", house("On Agreeing to the Conference Report")],
  ["passage", senate("On the Conference Report")],
  ["procedural", house("On Motion to Recommit")],
  ["procedural", house("On Approving the Journal")],
  ["procedural", senate("On the Decision of the Chair (Appeal of the Ruling)")],
  ["other", house("On the Election of the Speaker")],
  // Seen in the live API on 2026-12-31.
  ["procedural", house("On Consideration of the Resolution")],
  ["other", house("On Motion to Concur in the Senate Amendment")],
  ["other", house("On Motion to Concur in the Senate Amendments")],
  ["other", house("On Retaining Division A")],
  ["other", house("On Retaining Divisions B and C")],
  // Other wordings for accepting the other chamber's text.
  [
    "other",
    house("On Motion to Suspend the Rules and Concur in the Senate Amendment"),
  ],
  [
    "other",
    house("On Motion to Suspend the Rules and Agree to the Senate Amendments"),
  ],
  ["other", house("On Agreeing to the Senate Amendment", onAmendment)],
  ["other", senate("On Agreeing to the House Amendments")],
  ["other", house("On Concurring in the Senate Amendment")],
  ["amendment", house("On Agreeing to the Amendments (En Bloc)")],
  ["amendment", house("En Bloc Amendments")],
  ["other", house("")],
])("the kind is %s for %o", (kind, input) => {
  expect(voteKind(input)).toBe(kind);
});

test("only the type of vote makes a quorum call", () => {
  expect(voteKind(house("Call of the House"))).toBe("other");
});
