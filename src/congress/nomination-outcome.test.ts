import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { nominationOutcome } from "./nomination-outcome";
import { type NominationAction, nominationActionsPage } from "./nominations";

function actionsOf(name: string): NominationAction[] {
  const file = new URL(
    `../../test/fixtures/congress/nomination.119.${name}.actions.json`,
    import.meta.url,
  );
  return nominationActionsPage.parse(JSON.parse(readFileSync(file, "utf8")))
    .actions;
}

const action = (
  actionCode: string | null,
  actedOn: string,
  text: string | null = "Words of the record.",
): NominationAction => ({ actionCode, actedOn, text, type: "Floor" });

test.each([
  ["937-3", "confirmed", "2026-12-20", 2, 331],
  ["1022-24", "rejected", "2026-12-20", 2, 337],
  ["730-45", "withdrawn", "2026-11-09", null, null],
  ["379-2", "returned", "2026-01-03", null, null],
  // The vote is that of the confirmation, not that of the later motion or the earlier cloture.
  ["11-22", "confirmed", "2025-02-06", 1, 37],
])("reads what became of PN%s", (name, outcome, outcomeOn, session, number) => {
  expect(nominationOutcome(119, actionsOf(name))).toEqual({
    outcome,
    outcomeOn,
    outcomeVoteSession: session,
    outcomeVoteNumber: number,
  });
});

test("gives no outcome for a nomination without a final action", () => {
  expect(
    nominationOutcome(
      119,
      actionsOf("937-3").filter(({ actionCode }) => actionCode !== "S05310"),
    ),
  ).toEqual({
    outcome: null,
    outcomeOn: null,
    outcomeVoteSession: null,
    outcomeVoteNumber: null,
  });
});

test("never reads an outcome from the words alone", () => {
  for (const code of [null, "S09999", "S05360"]) {
    expect(
      nominationOutcome(119, [
        action(code, "2026-12-20", "Confirmed by the Senate by Voice Vote."),
      ]).outcome,
    ).toBeNull();
  }
});

test("takes the latest final action, and the first listed of one day", () => {
  const confirmed = action("S05310", "2026-02-01");
  const rejected = action("S05315", "2026-01-31");
  const returned = action("S05335", "2026-02-01");
  expect(nominationOutcome(119, [rejected, confirmed]).outcome).toBe(
    "confirmed",
  );
  expect(nominationOutcome(119, [returned, confirmed]).outcome).toBe(
    "returned",
  );
  expect(nominationOutcome(119, [confirmed, returned]).outcome).toBe(
    "confirmed",
  );
});

test("gives a roll call the session of its day", () => {
  const vote = (actedOn: string) => {
    const { outcomeVoteSession, outcomeVoteNumber } = nominationOutcome(119, [
      action("S05310", actedOn, "Confirmed. 50 - 47. Record Vote Number: 9."),
    ]);
    return [outcomeVoteSession, outcomeVoteNumber];
  };
  expect(vote("2025-01-20")).toEqual([1, 9]);
  expect(vote("2026-01-02")).toEqual([1, 9]);
  expect(vote("2026-01-03")).toEqual([2, 9]);
  expect(vote("2027-01-02")).toEqual([2, 9]);
});

test("reads the outcome of an action without words", () => {
  expect(
    nominationOutcome(119, [action("S05310", "2026-02-01", null)]),
  ).toMatchObject({ outcome: "confirmed", outcomeVoteNumber: null });
});
