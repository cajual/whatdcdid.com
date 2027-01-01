import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { JUDGMENT_RULES_VERSION } from "./judgment";
import {
  type Justice,
  justices,
  ROSTER_CHECKED_THROUGH,
  sittingOn,
} from "./justices";

test("a justice sits from the day of the oath to the last day", () => {
  const roster = new Map<string, Justice>([
    [
      "X",
      {
        title: "Justice",
        name: "First",
        since: "2000-01-02",
        until: "2026-06-30",
      },
    ],
    ["Y", { title: "Justice", name: "Second", since: "2026-07-02" }],
  ]);
  expect(sittingOn("2000-01-01", roster)).toEqual([]);
  expect(sittingOn("2026-06-30", roster)).toEqual(["X"]);
  // A vacancy.
  expect(sittingOn("2026-07-01", roster)).toEqual([]);
  expect(sittingOn("2026-07-02", roster)).toEqual(["Y"]);
  expect(sittingOn(ROSTER_CHECKED_THROUGH)).toHaveLength(9);
});

// The hash of the roster and its date that each version of the rules read the entries with. When
// this fails, raise JUDGMENT_RULES_VERSION and add a line. Never change a line: the stored
// entries would keep what the old roster gave.
const rosters: Record<number, string> = {
  2: "23e11b7ad2fc924018d87a938aa081eb71ef6667d0346beaac969fd27f31be2e",
  3: "23e11b7ad2fc924018d87a938aa081eb71ef6667d0346beaac969fd27f31be2e",
};

test("a change of the roster comes with a new version of the rules", () => {
  const roster = JSON.stringify([ROSTER_CHECKED_THROUGH, ...justices]);
  expect(createHash("sha256").update(roster).digest("hex")).toBe(
    rosters[JUDGMENT_RULES_VERSION],
  );
});
