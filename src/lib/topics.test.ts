import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { findTopic, matchTopics, topicOfPolicyArea, topics } from "./topics";

/** The Library of Congress's 32 policy areas. */
const officialAreas = [
  "Agriculture and Food",
  "Animals",
  "Armed Forces and National Security",
  "Arts, Culture, Religion",
  "Civil Rights and Liberties, Minority Issues",
  "Commerce",
  "Congress",
  "Crime and Law Enforcement",
  "Economics and Public Finance",
  "Education",
  "Emergency Management",
  "Energy",
  "Environmental Protection",
  "Families",
  "Finance and Financial Sector",
  "Foreign Trade and International Finance",
  "Government Operations and Politics",
  "Health",
  "Housing and Community Development",
  "Immigration",
  "International Affairs",
  "Labor and Employment",
  "Law",
  "Native Americans",
  "Public Lands and Natural Resources",
  "Science, Technology, Communications",
  "Social Sciences and History",
  "Social Welfare",
  "Sports and Recreation",
  "Taxation",
  "Transportation and Public Works",
  "Water Resources Development",
];

const repeated = (values: string[]) =>
  values.filter((value, index) => values.indexOf(value) !== index);

describe("the vocabulary", () => {
  test("has exactly one topic for each policy area", () => {
    expect(topics.map(({ policyArea }) => policyArea).toSorted()).toEqual(
      officialAreas,
    );
  });

  test("covers the policy area of every recorded bill", () => {
    const folder = new URL("../../test/fixtures/congress/", import.meta.url);
    const areas = readdirSync(folder)
      .filter((name) =>
        /^bill\.\d+\.[a-z]+\.\d+(\.reserved)?\.json$/.test(name),
      )
      .flatMap((name) => {
        const { bill } = JSON.parse(
          readFileSync(new URL(name, folder), "utf8"),
        ) as { bill: { policyArea?: { name: string } } };
        return bill.policyArea ? [bill.policyArea.name] : [];
      });
    expect(areas.length).toBeGreaterThan(0);
    for (const area of areas) {
      expect(topicOfPolicyArea(area)?.policyArea, area).toBe(area);
    }
  });

  test("gives no alias, label, or address to two topics", () => {
    expect(repeated(topics.flatMap(({ aliases }) => aliases))).toEqual([]);
    expect(repeated(topics.map(({ label }) => label))).toEqual([]);
    expect(repeated(topics.map(({ slug }) => slug))).toEqual([]);
  });

  test("has addresses and aliases in the form that is looked up", () => {
    for (const { slug, aliases } of topics) {
      expect(slug).toMatch(/^[a-z]+(-[a-z]+)*$/);
      for (const alias of aliases) {
        expect(alias).toBe(alias.toLowerCase().trim());
        expect(alias).not.toBe("");
      }
    }
  });

  test("is in the order of its labels", () => {
    const labels = topics.map(({ label }) => label);
    expect(labels).toEqual(
      labels.toSorted((a, b) => a.localeCompare(b, "en-US")),
    );
  });
});

test("a topic is found by its address and by its policy area, and by nothing else", () => {
  expect(findTopic("schools-and-education")?.policyArea).toBe("Education");
  for (const slug of [undefined, "", "education", "Schools-and-education"]) {
    expect(findTopic(slug), String(slug)).toBeUndefined();
  }
  expect(topicOfPolicyArea("Education")?.label).toBe("Schools and education");
  expect(topicOfPolicyArea(null)).toBeUndefined();
  expect(topicOfPolicyArea("A new area")).toBeUndefined();
});

describe("the topics that a search finds", () => {
  const labels = (query: string) =>
    matchTopics(query).map(({ label }) => label);

  test.each(["school", "Schools", " SCHOOL ", "educ", "teacher", "college"])(
    "%j finds schools and education",
    (query) => {
      expect(labels(query)).toEqual(["Schools and education"]);
    },
  );

  test("a word of a label or its start finds the topic", () => {
    expect(labels("tax")).toEqual(["Taxes"]);
    expect(labels("policing")).toEqual(["Crime and policing"]);
    expect(labels("health care")).toEqual(["Health care"]);
    expect(labels("security")).toEqual([
      "Military and national security",
      "Social Security and aid programs",
    ]);
  });

  test("a phrase from inside a label finds the topic", () => {
    expect(labels("national security")).toEqual([
      "Military and national security",
    ]);
    expect(labels("natural resources")).toEqual([
      "Public lands and natural resources",
    ]);
    expect(labels("the economy")).toEqual(["Budget and the economy"]);
    expect(labels("culture and religion")).toEqual([
      "Arts, culture, and religion",
    ]);
    expect(labels("aid programs")).toEqual([
      "Social Security and aid programs",
    ]);
  });

  test('the words "and" and "the" alone, or their starts, find nothing by themselves', () => {
    expect(labels("the")).toEqual([]);
    expect(labels("and")).toEqual([]);
    expect(labels("and ")).toEqual([]);
  });

  test("a query that starts no word finds nothing", () => {
    for (const query of [
      "",
      " ",
      "zebra",
      "chool",
      "school lunch act",
      "and",
      "hr 1",
      "%",
    ]) {
      expect(labels(query), query).toEqual([]);
    }
  });

  test("there are at most five, in alphabetical order", () => {
    const found = labels("s");
    expect(found).toHaveLength(5);
    expect(found).toEqual(
      found.toSorted((a, b) => a.localeCompare(b, "en-US")),
    );
  });
});
