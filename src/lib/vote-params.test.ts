import { expect, test } from "vitest";
import { votePath, votesPath } from "./site";
import {
  congressOfVotes,
  parseVoteParams,
  parseVotesParams,
} from "./vote-params";

const address = (path: string) => {
  const [congress, chamber, session, number] = path.split("/");
  return parseVoteParams({ congress, chamber, session, number });
};

test("an address names a vote, and its path leads back to it", () => {
  const key = { congress: 119, chamber: "house", session: 2, number: 74 };
  expect(address("119/house/2/74")).toEqual(key);
  expect(votePath({ ...key, chamber: "house" })).toBe("/votes/119/house/2/74");
});

test.each([
  "118/house/1/1",
  "119/House/1/1",
  "119/hr/1/1",
  "119/house/0/1",
  "119/house/3/1",
  "119/house/1/0",
  "119/house/1/01",
  "119/house/1/1.5",
  "119/house/1/100000",
  "119/house/1/1%00",
])("%s cannot name a vote", (path) => {
  expect(address(path)).toBeNull();
});

const none = {
  chamber: undefined,
  kind: undefined,
  outcome: undefined,
  bill: undefined,
  member: undefined,
  window: undefined,
  page: 1,
};

const inThe119th = new Date("2026-12-15T12:00:00Z");
const hr1 = { congress: 119, type: "hr", number: 1 } as const;

test.each([
  ["", {}],
  [
    "chamber=senate&kind=cloture&outcome=failed&page=3",
    { chamber: "senate", kind: "cloture", outcome: "failed", page: 3 },
  ],
  ["chamber=x&kind=&outcome=Passed&page=0", {}],
  ["page=10001", {}],
  ["bill=119-hr-1&member=A000371", { bill: hr1, member: "A000371" }],
  ["bill=119-hr&member=A-1", {}],
  ["bill=119-hr-1-2&member=%00", {}],
  ["bill=118-hr-1", {}],
  // The 120th has not begun.
  ["bill=120-hr-1", {}],
  [
    "from=2026-12-01&to=2026-12-31",
    { window: { from: "2026-12-01", to: "2026-12-31" } },
  ],
  ["from=2026-12-31&to=2026-12-01", {}],
  ["from=2026-02-30&to=2026-12-01", {}],
  ["from=2026-12-01", {}],
])("?%s is read leniently", (query, expected) => {
  expect(parseVotesParams(new URLSearchParams(query), inThe119th)).toEqual({
    ...none,
    ...expected,
  });
});

test("a list of votes on a bill is of the bill's Congress, whatever the address names", () => {
  const inThe120th = new Date("2027-02-01T12:00:00Z");
  const congressOf = (query: string) =>
    congressOfVotes(new URLSearchParams(query), inThe120th);
  expect(congressOf("bill=119-hr-1")).toBe(119);
  // A value that names no bill decides nothing.
  expect(congressOf("bill=119-hr")).toBe(120);
  expect(congressOf("bill=120-hr&congress=119")).toBe(119);
  expect(congressOf("bill=120-hr-1&congress=119")).toBe(120);
  for (const congress of ["120", "", "x", "118", "121"]) {
    expect(congressOf(`bill=119-hr-1&congress=${congress}`), congress).toBe(
      119,
    );
  }
  expect(congressOf("congress=x")).toBe(120);
  expect(congressOf("congress=119")).toBe(119);
  expect(congressOf("")).toBe(120);
  // Before the 120th begins, a bill of it is no limit.
  const early = new URLSearchParams("bill=120-hr-1");
  expect(congressOfVotes(early, inThe119th)).toBe(119);
  expect(parseVotesParams(early, inThe120th).bill).toEqual({
    ...hr1,
    congress: 120,
  });
});

test("the address of a list has only the filters in force, and is read back the same", () => {
  expect(votesPath({ congress: 119 })).toBe("/votes?congress=119");
  const filters = {
    chamber: "house",
    kind: "passage",
    outcome: "passed",
    bill: hr1,
    member: "A000371",
    window: { from: "2026-12-01", to: "2026-12-31" },
    page: 2,
  } as const;
  const path = votesPath({ congress: 119, ...filters });
  expect(path).toBe(
    "/votes?congress=119&chamber=house&kind=passage&outcome=passed&bill=119-hr-1&member=A000371&from=2026-12-01&to=2026-12-31&page=2",
  );
  expect(
    parseVotesParams(
      new URL(path, "https://example.test").searchParams,
      inThe119th,
    ),
  ).toEqual(filters);
});
