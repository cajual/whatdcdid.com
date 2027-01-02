import { expect, test } from "vitest";
import {
  bothChambersFact,
  byLetter,
  largestStateFact,
  leftCount,
  leftSentence,
} from "./members-overview";

const from = (stateCode: string | null, serving: boolean | null = true) => ({
  stateCode,
  serving,
});
const person = (bioguideId: string) => ({
  bioguideId,
  name: `Pat ${bioguideId}`,
});

test("the letters follow the list, without accents or small letters of their own", () => {
  const members = ["Adams", "de la Cruz", "Díaz", "Élan", "Ek", null].map(
    (lastName) => ({ lastName }),
  );
  expect(
    byLetter(members).map(([letter, named]) => [
      letter,
      named.map(({ lastName }) => lastName),
    ]),
  ).toEqual([
    ["A", ["Adams"]],
    ["D", ["de la Cruz", "Díaz"]],
    ["E", ["Élan", "Ek"]],
    [null, [null]],
  ]);
});

test("those who left are counted only while the Congress lasts", () => {
  const members = [from("TX"), from("TX", false), from("TX", null)];
  expect(leftCount(members, false)).toBe(1);
  expect(leftCount(members, true)).toBe(0);
});

test("the line under the number agrees with it, and is left out for nobody and for one member", () => {
  expect(leftSentence(557, 20)).toBe(
    "20 of them no longer hold the seat shown.",
  );
  expect(leftSentence(2, 1)).toBe("1 of them no longer holds the seat shown.");
  expect(leftSentence(557, 0)).toBeNull();
  expect(leftSentence(1, 1)).toBeNull();
});

test("the state with the most members counts those who serve now, or everyone after the end", () => {
  const house = [from("CA"), from("CA"), from("TX"), from("TX", false)];
  expect(largestStateFact(119, house, false)).toEqual({
    figure: "2",
    text: "of the 3 members now in the House represent California. No other state or territory has as many.",
  });
  // With the one who left, the two states are even.
  expect(largestStateFact(119, house, true)).toBeNull();
  expect(largestStateFact(119, [...house, from("TX", false)], true)).toEqual({
    figure: "3",
    text: "of the 5 people who served in the House during the 119th Congress represented Texas. No other state or territory had as many.",
  });
});

test("no state is named without two members, on a tie, or while a seat is not known", () => {
  const two = [from("CA"), from("CA")];
  expect(largestStateFact(119, [], false)).toBeNull();
  expect(largestStateFact(119, [from("CA")], false)).toBeNull();
  expect(
    largestStateFact(119, [...two, from("TX"), from("TX")], false),
  ).toBeNull();
  expect(largestStateFact(119, [...two, from("TX", null)], false)).toBeNull();
  expect(largestStateFact(119, [...two, from(null)], false)).toBeNull();
  expect(largestStateFact(119, two, false)?.figure).toBe("2");
});

test("a member with a term in each chamber is counted, and named if there is one", () => {
  const byChamber = {
    house: [person("A"), person("B"), person("C")],
    senate: [person("B"), person("D")],
  };
  expect(bothChambersFact(119, byChamber, false)).toEqual({
    figure: "1",
    text: "member has served in both the House and the Senate during the 119th Congress: Pat B.",
  });
  const two = { ...byChamber, senate: [person("B"), person("C")] };
  expect(bothChambersFact(119, two, true)).toEqual({
    figure: "2",
    text: "members served in both the House and the Senate during the 119th Congress.",
  });
  expect(bothChambersFact(119, { ...byChamber, senate: [] }, false)).toBeNull();
});
