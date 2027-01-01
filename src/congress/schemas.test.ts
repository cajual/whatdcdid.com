import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  billActionsPage,
  billCosponsorsPage,
  billDetail,
  billListPage,
  billSummariesPage,
  memberDetail,
  memberListPage,
} from "./schemas";

function fixture(name: string) {
  const file = new URL(`../../test/fixtures/congress/${name}`, import.meta.url);
  return JSON.parse(readFileSync(file, "utf8"));
}

test("a member list page keeps the list's fields, the count, and the next page", () => {
  expect(
    memberListPage.parse(fixture("member-list.current.limit2.json")),
  ).toEqual({
    items: [
      {
        bioguideId: "H001082",
        invertedOrderName: "Hern, Kevin",
        listUpdateDate: "2026-12-29T18:25:59Z",
      },
      {
        bioguideId: "T000493",
        invertedOrderName: "Tedford, Mark",
        listUpdateDate: "2026-12-29T08:40:24Z",
      },
    ],
    count: 537,
    next: "https://api.congress.gov/v3/member?currentMember=true&offset=2&limit=2&format=json",
  });
});

test.each([
  ["members", memberListPage, "member-list.congress120.limit1.json"],
  ["bills", billListPage, "bill-list.120.limit1.json"],
  ["actions", billActionsPage, "bill.119.hr.16.reserved.actions.json"],
])(
  "an empty page of %s has no items, a count of 0, and no next",
  (_name, schema, file) => {
    expect(schema.parse(fixture(file))).toStrictEqual({
      items: [],
      count: 0,
    });
  },
);

test("a page passes on its count, and leaves out one that is missing or not a whole number from 0", () => {
  const list = fixture("bill-list.119.limit3.json");
  expect(billListPage.parse(list).count).toBe(3808);
  for (const count of [null, undefined, -1, 1.5, "3808"]) {
    list.pagination.count = count;
    expect(billListPage.parse(list)).not.toHaveProperty("count");
  }
});

test.each(["312", -1])(
  "a page of actions with the count %j still parses",
  (count) => {
    const body = fixture("bill.119.hr.1.actions.json");
    const { items } = billActionsPage.parse(body);
    body.pagination.count = count;
    expect(billActionsPage.parse(body)).toStrictEqual({ items });
  },
);

test.each(["A000001?x", "A000001/x", "..", ""])(
  "the Bioguide ID %j is rejected in the list and in the detail",
  (bioguideId) => {
    const list = fixture("member-list.current.limit2.json");
    list.members[0].bioguideId = bioguideId;
    expect(memberListPage.safeParse(list).success).toBe(false);
    const detail = fixture("member.H001082.json");
    detail.member.bioguideId = bioguideId;
    expect(memberDetail.safeParse(detail).success).toBe(false);
  },
);

test("a member who moved from the House to the Senate has terms in both", () => {
  const member = memberDetail.parse(fixture("member.H001082.json"));
  expect(member).toMatchObject({
    bioguideId: "H001082",
    firstName: "Kevin",
    lastName: "Hern",
    directOrderName: "Kevin Hern",
    currentMember: true,
    parties: [
      { partyAbbreviation: "R", partyName: "Republican", startYear: 2018 },
    ],
  });
  expect(member.terms).toHaveLength(6);
  expect(member.terms.slice(4)).toEqual([
    {
      congress: 119,
      chamber: "house",
      memberType: "Representative",
      stateCode: "OK",
      district: 1,
      startYear: 2025,
      endYear: 2026,
    },
    {
      congress: 119,
      chamber: "senate",
      memberType: "Senator",
      stateCode: "OK",
      district: null,
      startYear: 2026,
      endYear: null,
    },
  ]);
});

test("a former member who changed party has both parties in order", () => {
  const member = memberDetail.parse(fixture("member.S001191.json"));
  expect(member.currentMember).toBe(false);
  expect(member.parties).toEqual([
    { partyAbbreviation: "D", partyName: "Democratic", startYear: 2013 },
    { partyAbbreviation: "I", partyName: "Independent", startYear: 2023 },
  ]);
  expect(member.terms.map((term) => term.chamber)).toEqual([
    "house",
    "house",
    "house",
    "senate",
    "senate",
    "senate",
  ]);
});

test("a term in a chamber the schema does not know is rejected", () => {
  const body = fixture("member.H001082.json");
  body.member.terms[0].chamber = "Joint";
  expect(() => memberDetail.parse(body)).toThrow(/Joint/);
});

test("a bill list page keeps the list's fields and the next page", () => {
  const page = billListPage.parse(fixture("bill-list.119.limit3.json"));
  expect(page.items).toHaveLength(3);
  expect(page.items[0]).toEqual({
    congress: 119,
    type: "sres",
    number: 365,
    title:
      'A resolution designating August 1, 2025, as "Gold Star Children\'s Day".',
    originChamber: "senate",
    introducedDate: "2025-08-01",
    latestActionDate: "2025-08-01",
    latestActionText:
      "Referred to the Committee on the Judiciary. (text: CR S5212)",
    listUpdateDate: "2026-12-30",
  });
  expect(page.next).toMatch(/^https:\/\/api\.congress\.gov\/v3\/bill\/119\?/);
});

test("a reserved number in a bill list has no latest action", () => {
  const page = billListPage.parse(
    fixture("bill-list.119.hr.reserved.limit3.json"),
  );
  expect(page.items[0]).toMatchObject({
    number: 16,
    latestActionDate: null,
    latestActionText: null,
  });
});

test("a bill detail keeps the fields the bills table stores and the counts", () => {
  expect(billDetail.parse(fixture("bill.119.hr.1.json"))).toEqual({
    congress: 119,
    type: "hr",
    number: 1,
    title:
      "An act to provide for reconciliation pursuant to title II of H. Con. Res. 14.",
    originChamber: "house",
    introducedDate: "2025-05-20",
    latestActionDate: "2025-07-04",
    latestActionText: "Became Public Law No: 119-21.",
    sponsorBioguideId: "A000375",
    policyArea: "Economics and Public Finance",
    laws: [{ type: "Public Law", number: "119-21" }],
    sourceUrl: "https://www.congress.gov/bill/119th-congress/house-bill/1",
    updateDate: "2026-11-09T22:41:05Z",
    actionCount: 59,
    cosponsorCount: 0,
    summaryCount: 5,
    costEstimates: expect.any(Array),
    costEstimatesDropped: 0,
  });
});

test("a bill's cost estimates keep the API's order, and the time of each is a date", () => {
  const { costEstimates } = billDetail.parse(fixture("bill.119.hr.1.json"));
  expect(costEstimates).toHaveLength(9);
  expect(costEstimates[0]).toEqual({
    title:
      "Estimated Budgetary Effects of H.R. 1, the One Big Beautiful Bill Act",
    description: "As passed by the House of Representatives on May 22, 2025",
    publishedAt: new Date("2025-06-04T14:00:00Z"),
    url: "https://www.cbo.gov/publication/61461",
  });
});

test.each([
  ["missing", undefined],
  ["null", null],
])("a bill whose cost estimates are %s has none", (_case, estimates) => {
  const body = fixture("bill.119.hr.1.json");
  body.bill.cboCostEstimates = estimates;
  expect(billDetail.parse(body)).toMatchObject({
    costEstimates: [],
    costEstimatesDropped: 0,
  });
});

test("a cost estimate without a description has a null one", () => {
  const body = fixture("bill.119.hjres.1.json");
  delete body.bill.cboCostEstimates[0].description;
  expect(billDetail.parse(body).costEstimates).toMatchObject([
    { description: null, url: "https://www.cbo.gov/publication/62597" },
  ]);
});

test.each([
  ["url", "javascript:alert(1)"],
  ["url", "http://www.cbo.gov/publication/62597"],
  ["url", "https://elsewhere.example/publication/62597"],
  ["pubDate", "July 23, 2026"],
  ["title", null],
  // Postgres text cannot hold a NUL.
  ["title", "An estimate\u0000"],
  ["description", "As introduced\u0000"],
])(
  "a cost estimate whose %s is %j is left out and counted, and the others stay",
  (field, value) => {
    const body = fixture("bill.119.hr.1.json");
    body.bill.cboCostEstimates[3][field] = value;
    const { title, actionCount, costEstimates, costEstimatesDropped } =
      billDetail.parse(body);
    expect({ title, actionCount }).toEqual({
      title: body.bill.title,
      actionCount: body.bill.actions.count,
    });
    expect(costEstimates.map(({ url }) => url)).toEqual(
      body.bill.cboCostEstimates
        .toSpliced(3, 1)
        .map(({ url }: { url: string }) => url),
    );
    expect(costEstimatesDropped).toBe(1);
  },
);

test("cost estimates that are not a list count as one that was left out", () => {
  const body = fixture("bill.119.hr.1.json");
  body.bill.cboCostEstimates = { count: 9, url: "https://api.congress.gov/" };
  expect(billDetail.parse(body)).toMatchObject({
    costEstimates: [],
    costEstimatesDropped: 1,
  });
});

test("a bill's cosponsor count includes those who withdrew", () => {
  const bill = billDetail.parse(fixture("bill.119.hr.139.json"));
  expect(bill.cosponsorCount).toBe(35);
});

test.each([
  ["bill.119.hr.16.reserved.json", 16],
  ["bill.119.hr.19.reserved.json", 19],
])("the detail of a reserved number parses: %s", (file, number) => {
  expect(billDetail.parse(fixture(file))).toMatchObject({
    number,
    latestActionDate: null,
    latestActionText: null,
    sponsorBioguideId: "J000294",
    policyArea: null,
    laws: [],
    actionCount: 0,
    cosponsorCount: 0,
    summaryCount: 0,
    costEstimates: [],
  });
});

test.each([
  ["empty", []],
  ["missing", undefined],
])("a bill whose sponsors are %s has a null sponsor", (_case, sponsors) => {
  const body = fixture("bill.119.hr.1.json");
  body.bill.sponsors = sponsors;
  expect(billDetail.parse(body).sponsorBioguideId).toBeNull();
});

test("a bill with two sponsors is rejected, because only one can be stored", () => {
  const body = fixture("bill.119.hr.1.json");
  body.bill.sponsors.push({ bioguideId: "H001082" });
  expect(() => billDetail.parse(body)).toThrow();
});

test.each([
  ["type", "HB"],
  ["type", "hr"],
  ["originChamber", "Joint"],
  ["number", "1a"],
  ["legislationUrl", "javascript:alert(1)"],
  ["legislationUrl", "https:foo"],
  ["legislationUrl", "https://elsewhere.example/bill/1"],
  ["legislationUrl", "http://www.congress.gov/bill/1"],
  ["legislationUrl", "https://user:pw@www.congress.gov/bill/1"],
  ["legislationUrl", "https://www.congress.gov:8443/bill/1"],
])("a bill whose %s is %s is rejected", (field, value) => {
  const body = fixture("bill.119.hr.1.json");
  body.bill[field] = value;
  expect(() => billDetail.parse(body)).toThrow();
});

test("actions keep the API's order and their recorded votes", () => {
  const { items } = billActionsPage.parse(
    fixture("bill.119.hr.1.actions.json"),
  );
  expect(items).toHaveLength(59);
  expect(items[0]).toEqual({
    actionDate: "2025-07-04",
    actionTime: null,
    text: "Became Public Law No: 119-21.",
    type: "President",
    actionCode: "E40000",
    sourceSystemCode: 9,
    sourceSystemName: "Library of Congress",
    recordedVotes: [],
  });
  const agreed = items.find((item) => item.actionCode === "H41610");
  expect(agreed?.actionTime).toBe("14:31:38");
  expect(agreed?.recordedVotes).toEqual([
    {
      chamber: "House",
      congress: 119,
      date: "2025-07-03T18:31:38Z",
      rollNumber: 190,
      sessionNumber: 1,
      url: "https://clerk.house.gov/evs/2025/roll190.xml",
    },
  ]);
});

test("a Senate action has no code of its own and none for its source", () => {
  const { items } = billActionsPage.parse(
    fixture("bill.119.hr.1.actions.json"),
  );
  const senate = items.find((item) => item.sourceSystemName === "Senate");
  expect(senate).toMatchObject({ actionCode: null, sourceSystemCode: null });
});

test("a cosponsor page has its items and the next page", () => {
  const page = billCosponsorsPage.parse(
    fixture("bill.119.s.5.cosponsors.limit20.json"),
  );
  expect(page.items).toHaveLength(20);
  expect(page.items[0]).toEqual({
    bioguideId: "R000584",
    sponsorshipDate: "2025-01-06",
    isOriginalCosponsor: true,
    withdrawnDate: null,
  });
  expect(page.next).toBe(
    "https://api.congress.gov/v3/bill/119/s/5/cosponsors?offset=20&limit=20&format=json",
  );
});

test("a cosponsor who withdrew is kept, with the date", () => {
  const { items } = billCosponsorsPage.parse(
    fixture("bill.119.hr.139.cosponsors.json"),
  );
  expect(items).toHaveLength(35);
  expect(items.filter((item) => item.withdrawnDate !== null)).toEqual([
    {
      bioguideId: "N000189",
      sponsorshipDate: "2025-02-04",
      isOriginalCosponsor: false,
      withdrawnDate: "2026-07-14",
    },
  ]);
});

test("a summary's text is kept as received", () => {
  const body = fixture("bill.119.hr.139.summaries.json");
  expect(billSummariesPage.parse(body).items).toEqual([
    {
      versionCode: "00",
      actionDate: "2025-01-03",
      actionDesc: "Introduced in House",
      textHtml: body.summaries[0].text,
      updateDate: "2025-02-05T15:31:46Z",
    },
  ]);
});

test("a bill with several summaries keeps them in the API's order", () => {
  const { items } = billSummariesPage.parse(
    fixture("bill.119.hr.1.summaries.json"),
  );
  expect(items.map((item) => item.versionCode)).toEqual([
    "00",
    "07",
    "53",
    "55",
    "49",
  ]);
});

test.each([
  "javascript:alert(1)",
  "https:foo",
  "https://elsewhere.example/vote",
  "http://clerk.house.gov/evs/2025/roll145.xml",
])("an action whose recorded vote links to %s is rejected", (url) => {
  const body = fixture("bill.119.hr.1.actions.json");
  const action = body.actions.find(
    (candidate: { recordedVotes?: unknown[] }) => candidate.recordedVotes,
  );
  action.recordedVotes[0].url = url;
  expect(() => billActionsPage.parse(body)).toThrow();
});

test("a bill detail with null where a key may be absent parses like one without the key", () => {
  const body = fixture("bill.119.hr.16.reserved.json");
  Object.assign(body.bill, {
    sponsors: null,
    policyArea: null,
    laws: null,
    actions: null,
    cosponsors: null,
    summaries: null,
  });
  expect(billDetail.parse(body)).toMatchObject({
    sponsorBioguideId: null,
    policyArea: null,
    laws: [],
    actionCount: 0,
    cosponsorCount: 0,
    summaryCount: 0,
    costEstimates: [],
  });
});

test("an action with null where a key may be absent parses like one without the key", () => {
  const body = fixture("bill.119.hr.1.actions.json");
  Object.assign(body.actions[0], { sourceSystem: null, recordedVotes: null });
  body.pagination.next = null;
  const page = billActionsPage.parse(body);
  expect(page.items[0]).toMatchObject({
    sourceSystemCode: null,
    sourceSystemName: null,
    recordedVotes: [],
  });
  expect(page).not.toHaveProperty("next");
});

test("a link is stored in the form a browser resolves it to", () => {
  const body = fixture("bill.119.hr.1.json");
  body.bill.legislationUrl = "https://www.congress.gov\\@evil.example/";
  expect(billDetail.parse(body).sourceUrl).toBe(
    "https://www.congress.gov/@evil.example/",
  );
});

test("an action with no text, as the API sends for some introductions, has a null text", () => {
  const body = fixture("bill.119.hres.214.actions.json");
  const page = billActionsPage.parse(body);
  expect(page.items.at(-1)).toMatchObject({
    actionCode: "Intro-H",
    text: null,
  });
});

test.each([
  ["missing", undefined],
  ["null", null],
])(
  "a bill whose latest action has a %s text keeps the action's date",
  (_case, text) => {
    const latestAction = { actionDate: "2025-03-11", text };
    const stored = { latestActionDate: "2025-03-11", latestActionText: null };

    const list = fixture("bill-list.119.limit3.json");
    list.bills[0].latestAction = latestAction;
    expect(billListPage.parse(list).items[0]).toMatchObject(stored);

    const detail = fixture("bill.119.hr.1.json");
    detail.bill.latestAction = latestAction;
    expect(billDetail.parse(detail)).toMatchObject(stored);
  },
);
