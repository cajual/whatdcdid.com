import { expect, test } from "vitest";
import {
  firstOfSentence,
  firstWordsSentence,
  normalizeQuery,
  parseBillRef,
  searchableSentence,
  searchWords,
} from "./search";

test.each([
  ["hr 1", "hr", 1],
  ["H.R. 1", "hr", 1],
  ["hr1", "hr", 1],
  ["H. R. 1", "hr", 1],
  ["S. 766", "s", 766],
  ["s.766", "s", 766],
  ["hjres 210", "hjres", 210],
  ["H.J.Res. 210", "hjres", 210],
  ["H. J. Res. 210", "hjres", 210],
  ["SJRes7", "sjres", 7],
  ["H Con Res 90", "hconres", 90],
  ["s.con.res. 3", "sconres", 3],
  ["H.Res. 214", "hres", 214],
  ["S Res 99999", "sres", 99_999],
])("%j names a bill", (query, type, number) => {
  expect(parseBillRef(query)).toEqual({ type, number });
});

test.each([
  "",
  "hr",
  "1",
  "hr 0",
  "hr -1",
  "hr 1.5",
  "hr 01",
  // Above the highest number a bill's address can have.
  "hr 100000",
  "hr 99999999999999999999",
  "hr 1 2",
  "hr 1 tax",
  "tax 1",
  "hrs 1",
  "119 hr 1",
  "hr ١",
])("%j does not name a bill", (query) => {
  expect(parseBillRef(query)).toBeNull();
});

test.each([
  ["  clean \t\n  water ", "clean water"],
  // Removed and not made into a space, so what is hidden in a word does not split it.
  ["cl\0ean wa\u200bter\u0007", "clean water"],
  ["\0\u0001 \u200b\u007f", ""],
  ["", ""],
  // Accents without a letter.
  ["\u0301 \u0300\u0301", ""],
  ["clean \u0301 water", "clean water"],
  ["sa\u0301nchez", "sánchez"],
])("the query %j is read as %j", (typed, read) => {
  expect(normalizeQuery(typed)).toBe(read);
});

test("a query is cut to 100 characters, and never in the middle of one", () => {
  expect(normalizeQuery("a".repeat(101))).toBe("a".repeat(100));
  expect(normalizeQuery("😀".repeat(101))).toBe("😀".repeat(100));
  // The cut leaves no space at the end.
  expect(normalizeQuery(`${"a".repeat(99)} b`)).toBe("a".repeat(99));
});

test("the first 8 words of a query are used", () => {
  expect(searchWords("")).toEqual([]);
  expect(searchWords("a b c d e f g h i j")).toEqual([..."abcdefgh"]);
});

test("only a query of more than 8 words is said to be cut", () => {
  expect(firstWordsSentence("a b c d e f g h")).toBeNull();
  expect(firstWordsSentence("a b c d e f g h i")).toBe(
    "This search used only the first 8 words.",
  );
});

test("the sentences name the Congress and the number found", () => {
  expect(searchableSentence(119)).toBe(
    "You can search the bills and resolutions of the 119th Congress by number or title, and the members this site has loaded, from any Congress it covers, by name. You can also search for a topic, such as “Taxes”.",
  );
  expect(firstOfSentence(20, 1234)).toBe(
    "This page shows the first 20 of 1,234.",
  );
  expect(firstOfSentence(20, 20)).toBeNull();
});
