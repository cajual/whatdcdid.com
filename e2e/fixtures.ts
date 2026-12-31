import { readFileSync } from "node:fs";
import type { BillActionItem, BillDetail } from "../src/congress/schemas";

// What the seed loads that is not in the recorded responses, written by hand with real names
// and IDs, except for one made-up resolution, H.Res. 9001. `seed.ts` puts it in the database together with the recorded responses.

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
  party: "D" | "R";
  partySince: number;
  stateCode: string;
  district: number;
};

/**
 * The sponsors of the seeded bills and six of H.R. 139's cosponsors, all Representatives. The
 * cosponsors are Fitzpatrick, Golden, Meuser, Newhouse, Soto, and Suozzi.
 */
export const seedMembers: SeedMember[] = [
  {
    bioguideId: "A000371",
    firstName: "Pete",
    lastName: "Aguilar",
    directOrderName: "Pete Aguilar",
    invertedOrderName: "Aguilar, Pete",
    party: "D",
    partySince: 2015,
    stateCode: "CA",
    district: 33,
  },
  {
    bioguideId: "A000375",
    firstName: "Jodey",
    lastName: "Arrington",
    directOrderName: "Jodey C. Arrington",
    invertedOrderName: "Arrington, Jodey C.",
    party: "R",
    partySince: 2017,
    stateCode: "TX",
    district: 19,
  },
  {
    bioguideId: "B001260",
    firstName: "Vern",
    lastName: "Buchanan",
    directOrderName: "Vern Buchanan",
    invertedOrderName: "Buchanan, Vern",
    party: "R",
    partySince: 2007,
    stateCode: "FL",
    district: 16,
  },
  {
    bioguideId: "F000466",
    firstName: "Brian",
    lastName: "Fitzpatrick",
    directOrderName: "Brian K. Fitzpatrick",
    invertedOrderName: "Fitzpatrick, Brian K.",
    party: "R",
    partySince: 2017,
    stateCode: "PA",
    district: 1,
  },
  {
    bioguideId: "G000592",
    firstName: "Jared",
    lastName: "Golden",
    directOrderName: "Jared F. Golden",
    invertedOrderName: "Golden, Jared F.",
    party: "D",
    partySince: 2019,
    stateCode: "ME",
    district: 2,
  },
  {
    bioguideId: "J000294",
    firstName: "Hakeem",
    lastName: "Jeffries",
    directOrderName: "Hakeem S. Jeffries",
    invertedOrderName: "Jeffries, Hakeem S.",
    party: "D",
    partySince: 2013,
    stateCode: "NY",
    district: 8,
  },
  {
    bioguideId: "M001204",
    firstName: "Daniel",
    lastName: "Meuser",
    directOrderName: "Daniel Meuser",
    invertedOrderName: "Meuser, Daniel",
    party: "R",
    partySince: 2019,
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
    party: "R",
    partySince: 2015,
    stateCode: "WA",
    district: 4,
  },
  {
    bioguideId: "S001200",
    firstName: "Darren",
    lastName: "Soto",
    directOrderName: "Darren Soto",
    invertedOrderName: "Soto, Darren",
    party: "D",
    partySince: 2017,
    stateCode: "FL",
    district: 9,
  },
  {
    bioguideId: "S001201",
    firstName: "Thomas",
    lastName: "Suozzi",
    directOrderName: "Thomas R. Suozzi",
    invertedOrderName: "Suozzi, Thomas R.",
    party: "D",
    partySince: 2017,
    stateCode: "NY",
    district: 3,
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
  summaryCount: 0,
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
