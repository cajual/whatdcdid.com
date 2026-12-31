import { expect, test } from "vitest";
import {
  billsPath,
  countSentence,
  loadingSentence,
  nothingFoundSentence,
  parseBillsParams,
  stageFilterLabel,
  updateWaitingSentence,
} from "./bills-list";

test.each([
  ["", undefined, undefined, 1],
  ["stage=in-committee&type=hr&page=2", "in-committee", "hr", 2],
  ["stage=became-law&page=10000", "became-law", undefined, 10000],
  ["stage=&type=&page=", undefined, undefined, 1],
  ["stage=nonsense&type=HR&page=2", undefined, undefined, 2],
  ["stage=law%00&type=s", undefined, "s", 1],
  ["page=10001", undefined, undefined, 1],
  ["page=99999999999999999999", undefined, undefined, 1],
  ["page=0", undefined, undefined, 1],
  ["page=-1", undefined, undefined, 1],
  ["page=1.5", undefined, undefined, 1],
])("?%s is read as stage %s, type %s, page %i", (query, stage, type, page) => {
  expect(parseBillsParams(new URLSearchParams(query))).toEqual({
    stage,
    type,
    page,
  });
});

test("the address of a list names its Congress and only the filters in force", () => {
  expect(billsPath({ congress: 119 })).toBe("/bills?congress=119");
  expect(billsPath({ congress: 119, page: 1 })).toBe("/bills?congress=119");
  expect(billsPath({ congress: 119, stage: "law", type: "hr", page: 2 })).toBe(
    "/bills?congress=119&stage=law&type=hr&page=2",
  );
});

test("the filter for both ways of becoming law has a label of its own", () => {
  expect(stageFilterLabel("became-law")).toBe(
    "Became law, including over a veto",
  );
  expect(stageFilterLabel("law")).toBe("Became law");
});

test("a stage filter has the verb for the type in force", () => {
  expect(stageFilterLabel("passed-house")).toBe("Passed the House");
  expect(stageFilterLabel("passed-house", "hr")).toBe("Passed the House");
  expect(stageFilterLabel("passed-house", "hconres")).toBe(
    "Agreed to by the House",
  );
});

test.each([
  [
    { congress: 119 },
    21060,
    "21,060 bills and resolutions in the 119th Congress.",
  ],
  [{ congress: 119 }, 1, "1 bill or resolution in the 119th Congress."],
  [{ congress: 119, type: "hr" }, 1, "1 House bill in the 119th Congress."],
  [
    { congress: 119, type: "sconres", stage: "none" },
    2,
    "2 Senate concurrent resolutions in the 119th Congress listed as “No stage determined”.",
  ],
  [
    { congress: 119, type: "hconres", stage: "passed-senate" },
    1,
    "1 House concurrent resolution in the 119th Congress listed as “Agreed to by the Senate”.",
  ],
] as const)("%j with %i bills is described", (list, total, expected) => {
  expect(countSentence(list, total)).toBe(expected);
});

test("a filter that matches nothing is named", () => {
  expect(nothingFoundSentence({ congress: 119, type: "sjres" })).toBe(
    "This site has no Senate joint resolutions in the 119th Congress.",
  );
  expect(nothingFoundSentence({ congress: 119, stage: "vetoed" })).toBe(
    "This site has no bills or resolutions in the 119th Congress listed as “Vetoed”.",
  );
});

test("the loading sentence counts what is stored, while anything is waiting", () => {
  const loaded = [
    { stage: "in-committee", count: 2900 },
    { stage: "no-actions", count: 11 },
  ] as const;
  expect(loadingSentence({ congress: 119 }, [...loaded])).toBeNull();
  expect(
    loadingSentence({ congress: 119 }, [
      ...loaded,
      { stage: "not-loaded", count: 18149 },
    ]),
  ).toEqual({
    loaded:
      "This site has loaded the details of 2,911 of the 21,060 bills and resolutions in the 119th Congress so far, and",
    waiting: "18,149 are still waiting to be loaded",
  });
  expect(
    loadingSentence({ congress: 119 }, [
      ...loaded,
      { stage: "not-loaded", count: 1 },
    ]),
  ).toMatchObject({ waiting: "1 is still waiting to be loaded" });
});

test("the loading sentence names the type it counts", () => {
  const waiting = { stage: "not-loaded", count: 2 } as const;
  expect(
    loadingSentence({ congress: 119, type: "hres" }, [
      { stage: "agreed-to", count: 10 },
      waiting,
    ]),
  ).toEqual({
    loaded:
      "This site has loaded the details of 10 of the 12 House resolutions in the 119th Congress so far, and",
    waiting: "2 are still waiting to be loaded",
  });
});

const one = "The details of the one House bill in the 119th Congress";
const two =
  "This site has loaded the details of 1 of the 2 House bills in the 119th Congress so far, and";
const none = "The details of the 2 House bills in the 119th Congress";

test.each([
  [0, 0, null],
  [1, 0, null],
  [1, 1, `${one} are still waiting to be loaded`],
  [2, 0, null],
  [2, 1, `${two} 1 is still waiting to be loaded`],
  [2, 2, `${none} are still waiting to be loaded`],
])("of %i House bills, %i waiting", (total, waiting, expected) => {
  const sentence = loadingSentence({ congress: 119, type: "hr" }, [
    { stage: "in-committee", count: total - waiting },
    { stage: "not-loaded", count: waiting },
  ]);
  expect(sentence && `${sentence.loaded} ${sentence.waiting}`).toBe(expected);
});

test("one bill waiting has a general name without a type", () => {
  expect(
    loadingSentence({ congress: 119 }, [{ stage: "not-loaded", count: 1 }]),
  ).toEqual({
    loaded: "The details of the one bill or resolution in the 119th Congress",
    waiting: "are still waiting to be loaded",
  });
});

test.each([
  [undefined, 5, 0, null],
  [
    undefined,
    2900,
    1200,
    "1,200 of the bills and resolutions counted here have an update waiting, so their stage is as of their last full load.",
  ],
  [
    undefined,
    5,
    1,
    "1 of the bills and resolutions counted here has an update waiting, so its stage is as of its last full load.",
  ],
  [
    "hres",
    2,
    2,
    "2 of the House resolutions counted here have an update waiting, so their stage is as of their last full load.",
  ],
  [
    "hres",
    1,
    1,
    "The House resolution counted here has an update waiting, so its stage is as of its last full load.",
  ],
  [
    undefined,
    1,
    1,
    "The bill or resolution counted here has an update waiting, so its stage is as of its last full load.",
  ],
] as const)(
  "for type %s, of %i bills %i have an update waiting",
  (type, count, awaitingUpdate, expected) => {
    expect(updateWaitingSentence(type, [{ count, awaitingUpdate }])).toBe(
      expected,
    );
  },
);

test("the update sentence adds up the stages it is given", () => {
  const counts = [
    { count: 3, awaitingUpdate: 1 },
    { count: 4, awaitingUpdate: 2 },
  ];
  expect(updateWaitingSentence("s", counts)).toContain("3 of the Senate bills");
  expect(updateWaitingSentence("s", [])).toBeNull();
});
