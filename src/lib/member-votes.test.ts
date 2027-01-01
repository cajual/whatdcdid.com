import { describe, expect, test } from "vitest";
import { parseSort, sortMembers, toggledSort } from "./member-votes";

describe("the order of the members", () => {
  const member = (name: string, fields: object = {}) => ({
    bioguideId: name,
    isStored: true,
    name,
    party: "D",
    state: "OH",
    votes: 20,
    yes: 10,
    no: 5,
    present: 0,
    notVoting: 5,
    withParty: { part: 5, whole: 10 },
    ...fields,
  });
  const members = [
    member("Yo, A", { withParty: null }),
    member("Ácosta, B", { withParty: { part: 9, whole: 10 }, party: "R" }),
    member("Zed, C", { yes: 12 }),
    member("Bo, D", { yes: 12, state: "AL" }),
  ];
  const order = (sort: string) =>
    sortMembers(members, parseSort(sort)).map(({ name }) => name[0]);

  test("is by name unless a column is chosen", () => {
    expect(parseSort(null)).toEqual({ column: "name", descending: false });
    expect(parseSort("rank")).toEqual({ column: "name", descending: false });
    expect(parseSort("-yes")).toEqual({ column: "yes", descending: true });
    expect(order("")).toEqual(["Á", "B", "Y", "Z"]);
    expect(order("-name")).toEqual(["Z", "Y", "B", "Á"]);
  });

  test("goes by name among equals, whichever way the column goes", () => {
    expect(order("yes")).toEqual(["Á", "Y", "B", "Z"]);
    expect(order("-yes")).toEqual(["B", "Z", "Á", "Y"]);
    expect(order("party")).toEqual(["B", "Y", "Z", "Á"]);
    // Alabama before Ohio, by the name of the place.
    expect(order("state")).toEqual(["B", "Á", "Y", "Z"]);
  });

  test("puts those without a share last both ways", () => {
    expect(order("with-party")).toEqual(["B", "Z", "Á", "Y"]);
    expect(order("-with-party")).toEqual(["Á", "B", "Z", "Y"]);
  });

  test("a column's link turns the order round, and starts with the largest number", () => {
    const byName = parseSort(null);
    expect(toggledSort("name", byName)).toEqual({
      column: "name",
      descending: true,
    });
    expect(toggledSort("no", byName)).toEqual({
      column: "no",
      descending: true,
    });
    expect(toggledSort("no", parseSort("-no"))).toEqual({
      column: "no",
      descending: false,
    });
    expect(toggledSort("state", parseSort("-no"))).toEqual({
      column: "state",
      descending: false,
    });
  });

  test("is the same for whatever order the members come in, so that no page repeats one", () => {
    const equal = ["A1", "A2", "A3", "A4"].map((bioguideId) => ({
      ...member("Doe, Pat"),
      bioguideId,
    }));
    for (const sort of ["", "-name", "yes", "-yes", "-with-party", "party"]) {
      const ids = (all: typeof equal) =>
        sortMembers(all, parseSort(sort)).map(({ bioguideId }) => bioguideId);
      expect(ids(equal.toReversed()), sort).toEqual(ids(equal));
    }
  });
});
