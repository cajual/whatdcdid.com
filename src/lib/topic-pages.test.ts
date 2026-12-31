import { describe, expect, test } from "vitest";
import {
  topicCountSentence,
  topicPath,
  unlabeledSentence,
} from "./topic-pages";

test("the address of a topic names the Congress, and the stage and page if there are any", () => {
  const topic = { slug: "taxes" };
  expect(topicPath(topic, { congress: 119 })).toBe(
    "/topics/taxes?congress=119",
  );
  expect(topicPath(topic, { congress: 119, stage: "law", page: 2 })).toBe(
    "/topics/taxes?congress=119&stage=law&page=2",
  );
  expect(topicPath(topic, { congress: 119, page: 1 })).toBe(
    "/topics/taxes?congress=119",
  );
});

test("the count of a topic's bills names the topic, the Congress, and the stage", () => {
  const topic = { label: "Taxes" };
  expect(topicCountSentence(topic, { congress: 119 }, 1234)).toBe(
    "1,234 bills and resolutions in the 119th Congress labeled “Taxes”.",
  );
  expect(topicCountSentence(topic, { congress: 119, stage: "law" }, 1)).toBe(
    "1 bill or resolution in the 119th Congress labeled “Taxes” and listed as “Became law”.",
  );
  expect(topicCountSentence(topic, { congress: 119 }, 0)).toBe(
    "This site has no bills or resolutions in the 119th Congress labeled “Taxes”.",
  );
});

describe("how many bills have no topic", () => {
  test("says how many of them are waiting to be loaded", () => {
    expect(
      unlabeledSentence(119, { total: 21060, labeled: 2895, waiting: 18149 }),
    ).toBe(
      "18,165 of the 21,060 bills and resolutions in the 119th Congress have no topic on this site yet, and 18,149 of those are waiting to be loaded. They are not counted here, even if they became law.",
    );
  });

  test("leaves out what does not apply", () => {
    expect(unlabeledSentence(119, { total: 9, labeled: 8, waiting: 0 })).toBe(
      "1 of the 9 bills and resolutions in the 119th Congress has no topic on this site yet. It is not counted here, even if it became law.",
    );
    expect(
      unlabeledSentence(119, { total: 9, labeled: 7, waiting: 1 }),
    ).toContain("have no topic on this site yet, and 1 of those is waiting");
    expect(
      unlabeledSentence(119, { total: 9, labeled: 8, waiting: 1 }),
    ).toContain(
      "has no topic on this site yet, because it is waiting to be loaded.",
    );
    expect(
      unlabeledSentence(119, { total: 9, labeled: 0, waiting: 9 }),
    ).toContain(
      "9 of the 9 bills and resolutions in the 119th Congress have no topic on this site yet, because they are waiting to be loaded.",
    );
    expect(
      unlabeledSentence(119, { total: 9, labeled: 9, waiting: 0 }),
    ).toBeNull();
  });
});
