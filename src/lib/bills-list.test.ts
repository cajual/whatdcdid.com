import { expect, test } from "vitest";
import {
  billsPath,
  countSentence,
  headCount,
  lawsFact,
  loadingSentence,
  nothingFoundSentence,
  otherPartySentence,
  parseBillsParams,
  stageFilterLabel,
  undatedSentence,
  unrecordedPartySentence,
  updateWaitingSentence,
  windowSentence,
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

const lawWindow = {
  event: "law",
  from: "2026-11-16",
  to: "2026-12-15",
} as const;

test("the dates of a list are read together and written back", () => {
  const query = "congress=119&type=hr&event=law&from=2026-11-16&to=2026-12-15";
  const list = parseBillsParams(new URLSearchParams(query));
  expect(list).toEqual({ type: "hr", window: lawWindow, page: 1 });
  expect(billsPath({ congress: 119, ...list, page: 2 })).toBe(
    `/bills?${query}&page=2`,
  );
});

test.each([
  "from=2026-11-16&to=2026-12-15",
  "event=nonsense&from=2026-11-16&to=2026-12-15",
  "event=law&from=2026-11-16",
  "event=law&from=&to=2026-12-15",
  "event=law&from=2026-11-31&to=2026-12-15",
  "event=law&from=2026-11-16&to=2026-13-01",
  "event=law&from=0000-01-01&to=2026-12-15",
  "event=law&from=2026-11-16T00:00&to=2026-12-15",
  "event=law&from=2026-12-15&to=2026-11-16",
  "event=law&from=2026-11-16%00&to=2026-12-15",
])("?%s limits the list to no dates", (query) => {
  const list = parseBillsParams(new URLSearchParams(`${query}&type=s`));
  expect(list).toEqual({ type: "s", page: 1 });
});

test.each([
  ["moved", "that had an action"],
  ["introduced", "introduced"],
  ["passed", "that passed a chamber"],
  ["law", "that became law"],
  ["failed", "that failed a vote"],
] as const)("a list by %s says so and gives the dates", (event, phrase) => {
  expect(windowSentence({ ...lawWindow, event })).toBe(
    `This list is limited to bills and resolutions ${phrase} from November 16 to December 15, 2026.`,
  );
});

test("a list of one day names that day", () => {
  expect(windowSentence({ ...lawWindow, from: "2026-12-15" })).toMatch(
    / that became law on December 15, 2026\.$/,
  );
});

test("the sentences about a list with dates do not claim more than those dates", () => {
  const list = { congress: 119, type: "hr", window: lawWindow } as const;
  expect(countSentence({ ...list, stage: "law" }, 2)).toBe(
    "2 House bills in the 119th Congress within the dates of this list listed as “Became law”.",
  );
  expect(nothingFoundSentence(list)).toBe(
    "This site has no House bills in the 119th Congress within the dates of this list.",
  );
  expect(
    loadingSentence(list, [
      { stage: "law", count: 2 },
      { stage: "not-loaded", count: 1 },
    ])?.loaded,
  ).toBe(
    "This site has loaded the details of 2 of the 3 House bills in the 119th Congress within the dates of this list so far, and",
  );
});

test("a list by a date that some bills lack says how many", () => {
  expect(undatedSentence(0)).toBeNull();
  expect(undatedSentence(1)).toBe(
    "1 bill is left out of this list, because its dates are not loaded yet.",
  );
  expect(undatedSentence(18149)).toBe(
    "18,149 bills are left out of this list, because their dates are not loaded yet.",
  );
});

test("the filter for both chambers has a label of its own", () => {
  expect(stageFilterLabel("passed-one-chamber")).toBe(
    "Passed one chamber, waiting on the other",
  );
  expect(stageFilterLabel("passed-one-chamber", "sconres")).toBe(
    "Agreed to by one chamber, waiting on the other",
  );
});

test("the sponsor's party is read by its letter and written back", () => {
  const list = parseBillsParams(new URLSearchParams("party=R&type=hr"));
  expect(list).toEqual({ party: "R", type: "hr", page: 1 });
  expect(billsPath({ ...list, congress: 119, stage: "became-law" })).toBe(
    "/bills?congress=119&stage=became-law&type=hr&party=R",
  );
  for (const wrong of ["", "r", "X", "R%00"]) {
    const { party } = parseBillsParams(new URLSearchParams(`party=${wrong}`));
    expect(party, wrong).toBeUndefined();
  }
});

test("the sentences about a list name the sponsor's party", () => {
  const list = { congress: 119, type: "hr", party: "D" } as const;
  expect(countSentence(list, 1)).toBe(
    "1 House bill sponsored by a Democrat in the 119th Congress.",
  );
  expect(countSentence({ ...list, stage: "law", party: "I" }, 2)).toBe(
    "2 House bills sponsored by Independents in the 119th Congress listed as “Became law”.",
  );
  expect(nothingFoundSentence({ congress: 119, party: "R" })).toBe(
    "This site has no bills or resolutions sponsored by Republicans in the 119th Congress.",
  );
});

test("a list by party says how many bills have a sponsor without one", () => {
  expect(unrecordedPartySentence(0)).toBeNull();
  expect(unrecordedPartySentence(1)).toBe(
    "1 more bill has no sponsor on record, or a sponsor whose party is not recorded.",
  );
  expect(unrecordedPartySentence(1200)).toBe(
    "1,200 more bills have no sponsor on record, or a sponsor whose party is not recorded.",
  );
});

test("a list by party says how many bills are of a party it has no filter for", () => {
  expect(otherPartySentence(0)).toBeNull();
  expect(otherPartySentence(1)).toBe(
    "1 more bill has a sponsor who is not a Democrat, an Independent, or a Republican.",
  );
  expect(otherPartySentence(1200)).toBe(
    "1,200 more bills have a sponsor who is not a Democrat, an Independent, or a Republican.",
  );
});

test("the words beside the large number say what it counts", () => {
  expect(headCount({ congress: 119 }, 21_060)).toBe(
    "bills and resolutions of the 119th Congress on this site",
  );
  expect(headCount({ congress: 119 }, 1)).toBe(
    "bill or resolution of the 119th Congress on this site",
  );
  expect(headCount({ congress: 120, type: "hr" }, 1)).toBe(
    "House bill of the 120th Congress matches the filters",
  );
  expect(headCount({ congress: 119, stage: "law" }, 2)).toBe(
    "bills and resolutions of the 119th Congress match the filters",
  );
});

test("the fact on laws counts both ways of becoming law among the loaded bills", () => {
  expect(
    lawsFact(119, [
      { stage: "in-committee", count: 1500 },
      { stage: "law", count: 3 },
      { stage: "veto-overridden", count: 1 },
      { stage: "not-loaded", count: 18_000 },
    ]),
  ).toEqual({
    figure: "4",
    text: "of the 1,504 bills and resolutions that this site has loaded from the 119th Congress have become law.",
  });
  // Neither a single law nor none, which could be one that is not loaded yet, makes a fact.
  expect(lawsFact(119, [{ stage: "law", count: 1 }])).toBeNull();
  expect(lawsFact(119, [{ stage: "not-loaded", count: 9 }])).toBeNull();
});
