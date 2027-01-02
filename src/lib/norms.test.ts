import { expect, test } from "vitest";
import type { MemberVoteTally } from "../queries/member-votes";
import { furthestFromNorm, furthestGroup, medianOf } from "./norms";

const member = (
  name: string,
  notVoting: number,
  withParty: MemberVoteTally["withParty"] = null,
  votes = 20,
): MemberVoteTally => ({
  bioguideId: name,
  isStored: true,
  name,
  party: "D",
  state: "OK",
  votes,
  yes: votes - notVoting,
  no: 0,
  present: 0,
  notVoting,
  withParty,
});

test("the median is the middle value, or the mean of the two in the middle", () => {
  expect(medianOf([])).toBeNull();
  expect(medianOf([7])).toBe(7);
  expect(medianOf([9, 1, 2])).toBe(2);
  expect(medianOf([1, 2, 10, 4])).toBe(3);
});

test("the furthest can be above the median or below it", () => {
  const share = (part: number) => ({ part, whole: 20 });
  const [missed, withParty] = furthestFromNorm(
    "house",
    [
      member("A", 1, share(19)),
      member("B", 2, share(18)),
      member("C", 9, share(5)),
    ],
    20,
  );
  expect(missed).toMatchObject({
    measure: "missed",
    member: { name: "C" },
    value: 9,
    median: 2,
    others: 0,
  });
  expect(withParty).toMatchObject({
    measure: "with-party",
    member: { name: "C" },
    value: 0.25,
    median: 0.9,
  });
});

test("only members listed in every vote count, and a blank share is not a value", () => {
  const tallies = [
    member("A", 1, { part: 10, whole: 10 }),
    member("B", 1),
    member("C", 3),
    member("Late", 9, { part: 1, whole: 10 }, 12),
  ];
  // With one share, nobody is away from the median.
  expect(furthestFromNorm("senate", tallies, 20)).toMatchObject([
    { measure: "missed", member: { name: "C" }, median: 1 },
  ]);
});

test("of several equally far it has the first by name, and how many more there are", () => {
  const tallies = [
    member("C", 5),
    member("B", 5),
    member("A", 1),
    member("D", 1),
    member("E", 1),
  ];
  expect(furthestFromNorm("house", tallies, 20)).toMatchObject([
    { member: { name: "B" }, others: 1 },
  ]);
});

test("without members, or when all are the same, there is nobody to show", () => {
  expect(furthestFromNorm("house", [], 20)).toEqual([]);
  expect(
    furthestFromNorm("house", [member("A", 1), member("B", 1)], 20),
  ).toEqual([]);
});

test("a group has the furthest first, and says how many more are as far as its last", () => {
  const tallies = [
    member("A", 2),
    member("B", 2),
    member("C", 2),
    member("D", 9),
    member("E", 5),
    member("F", 5),
    member("G", 2),
  ];
  const group = furthestGroup("senate", "missed", tallies, 20, 2);
  expect(group).toMatchObject({
    chamber: "senate",
    held: 20,
    median: 2,
    members: [
      { member: { name: "D" }, value: 9 },
      { member: { name: "E" }, value: 5 },
    ],
    others: 1,
  });
});

test("a group leaves out members at the median", () => {
  const tallies = [member("A", 1), member("B", 1), member("C", 3)];
  const group = furthestGroup("house", "missed", tallies, 20, 4);
  expect(group?.members.map(({ member: { name } }) => name)).toEqual(["C"]);
  expect(group?.others).toBe(0);
});

test("members equally far on either side of the median share a distance", () => {
  // As floating-point numbers, 0.9 - 0.8 and 0.8 - 0.7 differ.
  const tallies = [
    member("A", 0, { part: 18, whole: 20 }),
    member("B", 0, { part: 8, whole: 10 }),
    member("C", 0, { part: 14, whole: 20 }),
  ];
  expect(furthestFromNorm("house", tallies, 20)).toMatchObject([
    { measure: "with-party", member: { name: "A" }, median: 0.8, others: 1 },
  ]);
  const group = furthestGroup("house", "with-party", tallies, 20, 4);
  expect(group?.members.map(({ member: { name } }) => name)).toEqual([
    "A",
    "C",
  ]);
});
