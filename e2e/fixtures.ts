import { readFileSync } from "node:fs";
import type {
  BillActionItem,
  BillCosponsorItem,
  BillDetail,
  BillSummaryItem,
} from "../src/congress/schemas";
import type {
  Chamber,
  memberParties,
  members,
  memberTerms,
} from "../src/db/schema";

// What the seed loads that is not in the recorded responses, written by hand with real names
// and IDs. What is made up has a title that says it is test data, and so has the member who
// sponsors it. Its number is far above any the chamber reaches, so that no real bill gets
// invented facts: from 9001 for resolutions and from 90001 for bills, of which the House alone has
// introduced more than 11,000 in the 119th Congress. `seed.ts` puts it in the database together with the recorded
// responses.

/** The time on the server's clock during the browser tests, inside the 119th Congress. */
export const e2eNow = "2026-12-15T12:00:00Z";

/** When the latest run of every ingest source finished. */
export const dataUpdatedAt = new Date("2026-12-15T11:30:00Z");

/** Reads a recorded Congress.gov response, to be parsed with its schema. */
export function recorded(name: string): unknown {
  const file = new URL(`../test/fixtures/congress/${name}`, import.meta.url);
  return JSON.parse(readFileSync(file, "utf8"));
}

export type SeedMember = {
  bioguideId: string;
  firstName: string;
  lastName: string;
  directOrderName: string;
  invertedOrderName: string;
  /** Null for a member without a party record. */
  party: { letter: "D" | "R"; since: number } | null;
  stateCode: string;
  district: number | null;
};

/**
 * The sponsors of the seeded bills and six of H.R. 139's cosponsors, all Representatives. The
 * cosponsors are Fitzpatrick, Golden, Meuser, Newhouse, Soto, and Suozzi. The last member is
 * made up. The seed also has Kevin Hern, whose detail is recorded, and `madeUpMembers`.
 */
export const seedMembers: SeedMember[] = [
  {
    bioguideId: "A000371",
    firstName: "Pete",
    lastName: "Aguilar",
    directOrderName: "Pete Aguilar",
    invertedOrderName: "Aguilar, Pete",
    party: { letter: "D", since: 2015 },
    stateCode: "CA",
    district: 33,
  },
  {
    bioguideId: "A000375",
    firstName: "Jodey",
    lastName: "Arrington",
    directOrderName: "Jodey C. Arrington",
    invertedOrderName: "Arrington, Jodey C.",
    party: { letter: "R", since: 2017 },
    stateCode: "TX",
    district: 19,
  },
  {
    bioguideId: "B001260",
    firstName: "Vern",
    lastName: "Buchanan",
    directOrderName: "Vern Buchanan",
    invertedOrderName: "Buchanan, Vern",
    party: { letter: "R", since: 2007 },
    stateCode: "FL",
    district: 16,
  },
  {
    bioguideId: "F000466",
    firstName: "Brian",
    lastName: "Fitzpatrick",
    directOrderName: "Brian K. Fitzpatrick",
    invertedOrderName: "Fitzpatrick, Brian K.",
    party: { letter: "R", since: 2017 },
    stateCode: "PA",
    district: 1,
  },
  {
    bioguideId: "G000592",
    firstName: "Jared",
    lastName: "Golden",
    directOrderName: "Jared F. Golden",
    invertedOrderName: "Golden, Jared F.",
    party: { letter: "D", since: 2019 },
    stateCode: "ME",
    district: 2,
  },
  {
    bioguideId: "J000294",
    firstName: "Hakeem",
    lastName: "Jeffries",
    directOrderName: "Hakeem S. Jeffries",
    invertedOrderName: "Jeffries, Hakeem S.",
    party: { letter: "D", since: 2013 },
    stateCode: "NY",
    district: 8,
  },
  {
    bioguideId: "M001204",
    firstName: "Daniel",
    lastName: "Meuser",
    directOrderName: "Daniel Meuser",
    invertedOrderName: "Meuser, Daniel",
    party: { letter: "R", since: 2019 },
    stateCode: "PA",
    district: 9,
  },
  {
    // Withdrew as a cosponsor of H.R. 139.
    bioguideId: "N000189",
    firstName: "Dan",
    lastName: "Newhouse",
    directOrderName: "Dan Newhouse",
    invertedOrderName: "Newhouse, Dan",
    party: { letter: "R", since: 2015 },
    stateCode: "WA",
    district: 4,
  },
  {
    bioguideId: "S001200",
    firstName: "Darren",
    lastName: "Soto",
    directOrderName: "Darren Soto",
    invertedOrderName: "Soto, Darren",
    party: { letter: "D", since: 2017 },
    stateCode: "FL",
    district: 9,
  },
  {
    bioguideId: "S001201",
    firstName: "Thomas",
    lastName: "Suozzi",
    directOrderName: "Thomas R. Suozzi",
    invertedOrderName: "Suozzi, Thomas R.",
    party: { letter: "D", since: 2017 },
    stateCode: "NY",
    district: 3,
  },
  {
    // Does not exist. We needed a sponsor without a party record.
    bioguideId: "X009002",
    firstName: "Test",
    lastName: "Member",
    directOrderName: "Test Member",
    invertedOrderName: "Member, Test",
    party: null,
    stateCode: "WY",
    district: null,
  },
];

export type MadeUpMember = {
  member: Pick<
    typeof members.$inferInsert,
    | "bioguideId"
    | "firstName"
    | "lastName"
    | "directOrderName"
    | "invertedOrderName"
    | "currentMember"
  >;
  terms: Omit<typeof memberTerms.$inferInsert, "bioguideId" | "position">[];
  parties: Omit<typeof memberParties.$inferInsert, "bioguideId" | "position">[];
  /** Whether the member list has shown a change since the detail was loaded. */
  updateWaiting?: boolean;
};

/** Members who do not exist, for what the members' pages show and no recorded one has. */
export const madeUpMembers: MadeUpMember[] = [
  // A Senator with two entries in the party history, in the order the API gives some, and an
  // update waiting.
  {
    member: {
      bioguideId: "X009003",
      firstName: "Test",
      lastName: "Senator",
      directOrderName: "Test Senator",
      invertedOrderName: "Senator, Test",
      currentMember: true,
    },
    terms: [
      {
        congress: 119,
        chamber: "senate",
        memberType: "Senator",
        stateCode: "WY",
        startYear: 2025,
      },
    ],
    parties: [
      {
        partyAbbreviation: "I",
        partyName: "Independent",
        startYear: 2025,
      },
      {
        partyAbbreviation: "X",
        partyName: "Test Data Party",
        startYear: 2021,
      },
    ],
    updateWaiting: true,
  },
  // Left the House during the Congress.
  {
    member: {
      bioguideId: "X009004",
      firstName: "Test",
      lastName: "Former",
      directOrderName: "Test Former",
      invertedOrderName: "Former, Test",
      currentMember: false,
    },
    terms: [
      {
        congress: 119,
        chamber: "house",
        memberType: "Representative",
        stateCode: "WY",
        startYear: 2025,
        endYear: 2025,
      },
    ],
    parties: [
      {
        partyAbbreviation: "X",
        partyName: "Test Data Party",
        startYear: 2025,
      },
    ],
  },
  // Only listed: the detail, which has the terms and the parties, is not loaded.
  {
    member: { bioguideId: "X009005", invertedOrderName: "Listed, Test" },
    terms: [],
    parties: [],
  },
];

/** Four of H.R. 139's twelve actions, newest first. Only its other lists are recorded. */
export const hr139Actions: BillActionItem[] = [
  {
    actionDate: "2026-07-15",
    actionTime: null,
    text: "Received in the Senate and Read twice and referred to the Committee on Commerce, Science, and Transportation.",
    type: "IntroReferral",
    actionCode: null,
    sourceSystemCode: null,
    sourceSystemName: "Senate",
    recordedVotes: [],
  },
  {
    actionDate: "2026-07-14",
    actionTime: "17:18:51",
    text: "On passage Passed by the Yeas and Nays: 308 - 117 (Roll no. 238). (consideration: CR H4445-4446)",
    type: "Floor",
    actionCode: "H37100",
    sourceSystemCode: 2,
    sourceSystemName: "House floor actions",
    recordedVotes: [
      {
        chamber: "House",
        congress: 119,
        date: "2026-07-14T21:18:51Z",
        rollNumber: 238,
        sessionNumber: 2,
        url: "https://clerk.house.gov/evs/2026/roll238.xml",
      },
    ],
  },
  {
    actionDate: "2025-01-03",
    actionTime: null,
    text: "Referred to the House Committee on Energy and Commerce.",
    type: "IntroReferral",
    actionCode: "H11100",
    sourceSystemCode: 2,
    sourceSystemName: "House floor actions",
    recordedVotes: [],
  },
  {
    actionDate: "2025-01-03",
    actionTime: null,
    text: "Introduced in House",
    type: "IntroReferral",
    actionCode: "Intro-H",
    sourceSystemCode: 9,
    sourceSystemName: "Library of Congress",
    recordedVotes: [],
  },
];

/** A resolution the House agreed to. Its actions are recorded, its detail is not. */
export const hres214Detail: BillDetail = {
  congress: 119,
  type: "hres",
  number: 214,
  title:
    "Electing Members to certain standing committees of the House of Representatives.",
  originChamber: "house",
  introducedDate: "2025-03-11",
  latestActionDate: "2025-03-11",
  latestActionText:
    "Motion to reconsider laid on the table Agreed to without objection.",
  updateDate: "2026-07-19T00:20:10Z",
  sponsorBioguideId: "A000371",
  policyArea: "Congress",
  laws: [],
  sourceUrl:
    "https://www.congress.gov/bill/119th-congress/house-resolution/214",
  actionCount: 4,
  cosponsorCount: 0,
  summaryCount: 0,
  costEstimates: [],
  costEstimatesDropped: 0,
};

/**
 * A resolution that does not exist, whose newest action has no text. The API allows such a
 * bill, but we have not found a real one.
 */
export const hres9001Detail: BillDetail = {
  congress: 119,
  type: "hres",
  number: 9001,
  title: "A resolution that exists only in the test data.",
  originChamber: "house",
  introducedDate: "2025-03-11",
  latestActionDate: "2025-03-11",
  latestActionText: null,
  updateDate: "2025-03-11T00:00:00Z",
  sponsorBioguideId: "M001204",
  policyArea: null,
  laws: [],
  sourceUrl:
    "https://www.congress.gov/bill/119th-congress/house-resolution/9001",
  actionCount: 1,
  cosponsorCount: 0,
  summaryCount: 1,
  costEstimates: [],
  costEstimatesDropped: 0,
};

export const hres9001Actions: BillActionItem[] = [
  {
    actionDate: "2025-03-11",
    actionTime: null,
    text: null,
    type: "IntroReferral",
    actionCode: "Intro-H",
    sourceSystemCode: 9,
    sourceSystemName: "Library of Congress",
    recordedVotes: [],
  },
];

/**
 * Another resolution that does not exist. Its actions settle no stage, its sponsor has no
 * party record, and its summary has markup the site must not send to a browser.
 */
export const hres9002Detail: BillDetail = {
  congress: 119,
  type: "hres",
  number: 9002,
  title: "A second resolution that exists only in the test data.",
  originChamber: "house",
  introducedDate: "2025-03-12",
  latestActionDate: "2025-03-14",
  latestActionText: "An action that exists only in the test data.",
  updateDate: "2025-03-14T00:00:00Z",
  sponsorBioguideId: "X009002",
  policyArea: null,
  laws: [],
  sourceUrl:
    "https://www.congress.gov/bill/119th-congress/house-resolution/9002",
  actionCount: 1,
  cosponsorCount: 1,
  summaryCount: 1,
  costEstimates: [],
  costEstimatesDropped: 0,
};

export const hres9002Actions: BillActionItem[] = [
  {
    actionDate: "2025-03-14",
    actionTime: null,
    text: "An action that exists only in the test data.",
    type: "Floor",
    actionCode: null,
    sourceSystemCode: null,
    sourceSystemName: null,
    recordedVotes: [],
  },
];

/** Its one cosponsor withdrew. */
export const hres9002Cosponsors: BillCosponsorItem[] = [
  {
    bioguideId: "X009002",
    sponsorshipDate: "2025-03-12",
    isOriginalCosponsor: true,
    withdrawnDate: "2025-03-13",
  },
];

export const hres9002Summaries: BillSummaryItem[] = [
  {
    versionCode: "00",
    actionDate: "2025-03-12",
    actionDesc: "Introduced in House",
    textHtml:
      '<p class="x" title="y">A summary with <a href="javascript:document.title=1">a link</a> <span id="x">in it</span>.</p><script>document.title = "changed"</script><ul class="x"><li>One item</li></ul>',
    updateDate: "2025-03-14T00:00:00Z",
  },
];

/** The newest summary of H.Res. 9001, which has nothing to show. */
export const hres9001Summaries: BillSummaryItem[] = [
  {
    versionCode: "00",
    actionDate: "2025-03-11",
    actionDesc: "Introduced in House",
    textHtml: '<script>document.title = "changed"</script><p> </p>',
    updateDate: "2025-03-11T00:00:00Z",
  },
];

/**
 * A third resolution that does not exist. It was loaded in full while it was in committee,
 * and the bill list has since given it a newer action.
 */
export const hres9003Detail: BillDetail = {
  congress: 119,
  type: "hres",
  number: 9003,
  title: "A third resolution that exists only in the test data.",
  originChamber: "house",
  introducedDate: "2025-03-13",
  latestActionDate: "2025-03-13",
  latestActionText: "Referred to the Committee on Test Data.",
  updateDate: "2025-03-13T00:00:00Z",
  sponsorBioguideId: "X009002",
  policyArea: null,
  laws: [],
  sourceUrl:
    "https://www.congress.gov/bill/119th-congress/house-resolution/9003",
  actionCount: 1,
  cosponsorCount: 1,
  summaryCount: 1,
  costEstimates: [],
  costEstimatesDropped: 0,
};

export const hres9003Actions: BillActionItem[] = [
  {
    actionDate: "2025-03-13",
    actionTime: null,
    text: "Referred to the Committee on Test Data.",
    type: "IntroReferral",
    actionCode: "H11100",
    sourceSystemCode: 2,
    sourceSystemName: "House floor actions",
    recordedVotes: [],
  },
];

export const hres9003Cosponsors: BillCosponsorItem[] = [
  {
    bioguideId: "X009002",
    sponsorshipDate: "2025-03-13",
    isOriginalCosponsor: true,
    withdrawnDate: null,
  },
];

export const hres9003Summaries: BillSummaryItem[] = [
  {
    versionCode: "00",
    actionDate: "2025-03-13",
    actionDesc: "Introduced in House",
    textHtml: "<p>An invented summary.</p>",
    updateDate: "2025-03-13T00:00:00Z",
  },
];

export const hres9003ListedAction = {
  latestActionDate: "2025-04-02",
  latestActionText: "On agreeing to the resolution Agreed to by voice vote.",
};

/**
 * A fourth resolution that does not exist. Its number was reserved when it was loaded in
 * full, and the bill list has since given it its first action.
 */
export const hres9004Detail: BillDetail = {
  congress: 119,
  type: "hres",
  number: 9004,
  title: "Reserved in the test data.",
  originChamber: "house",
  introducedDate: "2025-01-03",
  latestActionDate: null,
  latestActionText: null,
  updateDate: "2025-01-03T00:00:00Z",
  sponsorBioguideId: "X009002",
  policyArea: null,
  laws: [],
  sourceUrl:
    "https://www.congress.gov/bill/119th-congress/house-resolution/9004",
  actionCount: 0,
  cosponsorCount: 0,
  summaryCount: 0,
  costEstimates: [],
  costEstimatesDropped: 0,
};

export const hres9004ListedAction = {
  latestActionDate: "2025-04-03",
  latestActionText: "A first action that exists only in the test data.",
};

/**
 * Another resolution that does not exist. Its detail has a latest action but no actions, and
 * no update is waiting, so nothing stored says what its stage is.
 */
export const hres9007Detail: BillDetail = {
  ...hres9004Detail,
  number: 9007,
  title: "A resolution without actions that exists only in the test data.",
  introducedDate: "2025-03-15",
  latestActionDate: "2025-03-15",
  latestActionText: "A latest action that exists only in the test data.",
  updateDate: "2025-03-15T00:00:00Z",
  sourceUrl:
    "https://www.congress.gov/bill/119th-congress/house-resolution/9007",
};

/** A fifth resolution that does not exist. Its summary has a table. */
export const hres9005Detail: BillDetail = {
  congress: 119,
  type: "hres",
  number: 9005,
  title: "A fifth resolution that exists only in the test data.",
  originChamber: "house",
  introducedDate: "2025-03-14",
  latestActionDate: "2025-03-14",
  latestActionText: "Introduced in House",
  updateDate: "2025-03-14T00:00:00Z",
  sponsorBioguideId: "X009002",
  policyArea: null,
  laws: [],
  sourceUrl:
    "https://www.congress.gov/bill/119th-congress/house-resolution/9005",
  actionCount: 1,
  cosponsorCount: 2,
  summaryCount: 1,
  costEstimates: [],
  costEstimatesDropped: 0,
};

/** One cosponsor was only listed, so nothing but the name is known. The other has an update waiting. */
export const hres9005Cosponsors: BillCosponsorItem[] = [
  {
    bioguideId: "X009005",
    sponsorshipDate: "2025-03-14",
    isOriginalCosponsor: true,
    withdrawnDate: null,
  },
  {
    bioguideId: "X009003",
    sponsorshipDate: "2025-03-14",
    isOriginalCosponsor: true,
    withdrawnDate: null,
  },
];

export const hres9005Actions: BillActionItem[] = [
  {
    actionDate: "2025-03-14",
    actionTime: null,
    text: "Introduced in House",
    type: "IntroReferral",
    actionCode: "Intro-H",
    sourceSystemCode: 9,
    sourceSystemName: "Library of Congress",
    recordedVotes: [],
  },
];

export const hres9005Summaries: BillSummaryItem[] = [
  {
    versionCode: "00",
    actionDate: "2025-03-14",
    actionDesc: "Introduced in House",
    textHtml:
      "<p>An invented summary.</p><table><tr><th>Fiscal year</th><th>Amount</th></tr><tr><td>2026</td><td>$5</td></tr></table>",
    updateDate: "2025-03-14T00:00:00Z",
  },
];

/**
 * A concurrent resolution that does not exist, which the House agreed to. The label of its
 * stage has the verb for its type.
 */
export const hconres9006Detail: BillDetail = {
  congress: 119,
  type: "hconres",
  number: 9006,
  title: "A concurrent resolution that exists only in the test data.",
  originChamber: "house",
  introducedDate: "2025-03-10",
  latestActionDate: "2025-03-10",
  latestActionText: "A vote that exists only in the test data.",
  updateDate: "2025-03-10T00:00:00Z",
  sponsorBioguideId: "X009002",
  policyArea: null,
  laws: [],
  sourceUrl:
    "https://www.congress.gov/bill/119th-congress/house-concurrent-resolution/9006",
  actionCount: 1,
  cosponsorCount: 0,
  summaryCount: 0,
  costEstimates: [],
  // One in a form that the site cannot read.
  costEstimatesDropped: 1,
};

export const hconres9006Actions: BillActionItem[] = [
  {
    actionDate: "2025-03-10",
    actionTime: null,
    text: "A vote that exists only in the test data.",
    type: "Floor",
    // The Library of Congress's code for passing or agreeing to a measure in the House.
    actionCode: "8000",
    sourceSystemCode: 9,
    sourceSystemName: "Library of Congress",
    recordedVotes: [],
  },
];

/** As long as many real titles, with a word that no narrow screen can hold on one line. */
const longTitle = `A bill that exists only in the test data, number 90028, to show that a title of several lines, in which one word is far wider than the screen of a phone, does not make the page scroll sideways: ${"testdata".repeat(15)}.`;

/**
 * H.R. 90001 to 90061, which do not exist: enough bills for a second page of the list. All
 * are in committee, with their latest actions in February 2025, before those of the other
 * bills. They are the only ones labeled with education, which gives a topic a second page too.
 * Each has one cosponsor, so that the median of all bills is one and not zero: the list of bills
 * shows the bill with the most cosponsors only when it is far from a median above zero.
 */
export const madeUpBills: {
  detail: BillDetail;
  actions: BillActionItem[];
  cosponsors: BillCosponsorItem[];
}[] = Array.from({ length: 61 }, (_, index) => {
  const number = 90001 + index;
  const date = `2025-02-${String((index % 28) + 1).padStart(2, "0")}`;
  const text = "Referred to the committee that exists only in the test data.";
  return {
    detail: {
      congress: 119,
      type: "hr",
      number,
      title:
        number === 90028
          ? longTitle
          : `A bill that exists only in the test data, number ${number}.`,
      originChamber: "house",
      introducedDate: date,
      latestActionDate: date,
      latestActionText: text,
      updateDate: `${date}T00:00:00Z`,
      sponsorBioguideId: "X009002",
      policyArea: "Education",
      laws: [],
      sourceUrl: `https://www.congress.gov/bill/119th-congress/house-bill/${number}`,
      actionCount: 1,
      cosponsorCount: 1,
      summaryCount: 0,
      costEstimates: [],
      costEstimatesDropped: 0,
    },
    cosponsors: [
      {
        bioguideId: "X009002",
        sponsorshipDate: date,
        isOriginalCosponsor: true,
        withdrawnDate: null,
      },
    ],
    actions: [
      {
        actionDate: date,
        actionTime: null,
        text,
        type: "IntroReferral",
        actionCode: null,
        sourceSystemCode: null,
        sourceSystemName: null,
        recordedVotes: [],
      },
    ],
  };
});

/** What happens to a made-up bill, with the Library of Congress's code for it. */
const events = {
  passedHouse: ["8000", "Passed the House in the test data."],
  passedSenate: [
    "17000",
    "Passed the Senate without amendment in the test data.",
  ],
  failedHouse: ["9000", "Failed in the House in the test data."],
  failedSenate: ["18000", "Failed in the Senate in the test data."],
  signed: ["36000", "Became law in the test data."],
  // An action that settles no stage.
  debated: [null, "Debated in the test data."],
} as const;

/** A bill that does not exist, introduced on a day and with its events oldest first. */
function windowBill(
  chamber: Chamber,
  number: number,
  introducedDate: string,
  happened: [keyof typeof events, string][] = [],
  congress = 119,
): { detail: BillDetail; actions: BillActionItem[] } {
  const actions = [
    [introducedDate, "Intro-H", "Introduced in the test data."] as const,
    ...happened.map(([event, date]) => [date, ...events[event]] as const),
  ].map(([actionDate, actionCode, text]) => ({
    actionDate,
    actionTime: null,
    text,
    type: null,
    actionCode,
    sourceSystemCode: 9,
    sourceSystemName: "Library of Congress",
    recordedVotes: [],
  }));
  const latest = actions.at(-1);
  if (!latest) throw new Error("no action");
  const type = chamber === "house" ? "hr" : "s";
  const period = congress === 119 ? "late 2026" : "early 2027";
  return {
    detail: {
      congress,
      type,
      number,
      title: `A ${chamber === "house" ? "House" : "Senate"} bill of ${period} that exists only in the test data, number ${number}.`,
      originChamber: chamber,
      introducedDate,
      latestActionDate: latest.actionDate,
      latestActionText: latest.text,
      updateDate: `${latest.actionDate}T00:00:00Z`,
      sponsorBioguideId: null,
      policyArea: null,
      laws: happened.some(([event]) => event === "signed")
        ? [{ type: "Public Law", number: `${congress}-${number}` }]
        : [],
      sourceUrl: `https://www.congress.gov/bill/${congress}th-congress/${chamber}-bill/${number}`,
      actionCount: actions.length,
      cosponsorCount: 0,
      summaryCount: 0,
      costEstimates: [],
      costEstimatesDropped: 0,
    },
    // The API gives the newest first.
    actions: actions.toReversed(),
  };
}

/**
 * Fourteen bills that do not exist, for the last 30 days on the home page. At `e2eNow` those are
 * November 16 to December 15, 2026, and the 30 days before start on October 17.
 */
export const windowBills = [
  // Introduced on the first and the last day of the window.
  windowBill("house", 90101, "2026-11-16"),
  windowBill("senate", 90101, "2026-12-15"),
  windowBill("house", 90102, "2026-12-10"),
  windowBill("senate", 90102, "2026-12-10"),
  windowBill("house", 90103, "2026-09-10", [["passedHouse", "2026-12-10"]]),
  windowBill("senate", 90103, "2026-09-10", [["passedSenate", "2026-12-03"]]),
  // Passed both chambers and became law in the window.
  windowBill("house", 90104, "2026-08-01", [
    ["passedHouse", "2026-11-20"],
    // Two actions on one day.
    ["debated", "2026-12-02"],
    ["passedSenate", "2026-12-02"],
    ["signed", "2026-12-10"],
  ]),
  // Passed both chambers before both windows, and became law in this one.
  windowBill("senate", 90104, "2026-08-01", [
    ["passedSenate", "2026-09-01"],
    ["passedHouse", "2026-09-15"],
    ["signed", "2026-11-30"],
  ]),
  // An action in the 30 days before, and a later one in the window.
  windowBill("house", 90105, "2026-08-01", [
    ["debated", "2026-11-02"],
    ["failedHouse", "2026-12-09"],
  ]),
  windowBill("senate", 90105, "2026-08-01", [["failedSenate", "2026-12-03"]]),
  // In the 30 days before, on their last and their first day among others.
  windowBill("house", 90106, "2026-08-01", [["failedHouse", "2026-11-15"]]),
  windowBill("senate", 90106, "2026-10-17"),
  windowBill("senate", 90107, "2026-08-01", [
    ["passedSenate", "2026-10-20"],
    ["passedHouse", "2026-11-10"],
    ["signed", "2026-11-12"],
  ]),
  // The day before both.
  windowBill("house", 90107, "2026-10-16"),
];

/** The clock of the one browser test that runs a server of its own, a week into the 120th Congress. */
export const e2eNowInThe120th = "2027-01-10T12:00:00Z";

/**
 * Three bills of the 120th Congress that do not exist, for the last 30 days at `e2eNowInThe120th`.
 * Two have the type and number of a bill in `windowBills`. They are only in the database that
 * `databaseInThe120th` names, because the members' pages count the bills of every Congress.
 */
export const billsOfThe120th = [
  windowBill(
    "house",
    90101,
    "2027-01-04",
    [["passedHouse", "2027-01-08"]],
    120,
  ),
  windowBill("senate", 90101, "2027-01-06", [], 120),
  windowBill("house", 90108, "2027-01-10", [], 120),
];
