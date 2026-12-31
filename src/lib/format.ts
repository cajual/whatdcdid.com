import type { BillType, Chamber } from "../db/schema";

const ordinalRules = new Intl.PluralRules("en-US", { type: "ordinal" });

/** 119 as "119th", 121 as "121st". */
export function ordinal(n: number): string {
  const suffixes = { one: "st", two: "nd", few: "rd" } as const;
  const rule = ordinalRules.select(n);
  return `${n}${rule in suffixes ? suffixes[rule as keyof typeof suffixes] : "th"}`;
}

const billTypeNames: Record<BillType, { label: string; address: string }> = {
  hr: { label: "H.R.", address: "house-bill" },
  s: { label: "S.", address: "senate-bill" },
  hjres: { label: "H.J.Res.", address: "house-joint-resolution" },
  sjres: { label: "S.J.Res.", address: "senate-joint-resolution" },
  hconres: { label: "H.Con.Res.", address: "house-concurrent-resolution" },
  sconres: { label: "S.Con.Res.", address: "senate-concurrent-resolution" },
  hres: { label: "H.Res.", address: "house-resolution" },
  sres: { label: "S.Res.", address: "senate-resolution" },
};

/** "H.R. 1" */
export function billLabel(type: BillType, number: number): string {
  return `${billTypeNames[type].label} ${number}`;
}

/** A bill's page on this site. */
export function billPath(
  congress: number,
  type: BillType,
  number: number,
): string {
  return `/bills/${congress}/${type}/${number}`;
}

/** A bill's page on Congress.gov, in the form the API gives as `legislationUrl`. */
export function congressGovUrl(
  congress: number,
  type: BillType,
  number: number,
): string {
  return `https://www.congress.gov/bill/${ordinal(congress)}-congress/${billTypeNames[type].address}/${number}`;
}

const dateFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "long",
  timeZone: "UTC",
});

/** The day of a point in time, in UTC, as "July 4, 2025". */
export function formatInstant(at: Date): string {
  return dateFormat.format(at);
}

/** A stored YYYY-MM-DD as "July 4, 2025". */
export function formatDate(date: string): string {
  // A date without a time is read as midnight UTC, so formatting in UTC keeps the day.
  return formatInstant(new Date(date));
}

/** What a member is called. In the House the stored member type is already the title. */
export function memberTitle(chamber: Chamber, memberType: string): string {
  return chamber === "senate" ? "Senator" : memberType;
}

/** The one letter that marks a party, from the stored abbreviation. */
export function partyLetter(abbreviation: string): string {
  return abbreviation.charAt(0);
}

/** What a member of the party is called. A party not seen before keeps its stored name. */
export function partyName(storedName: string): string {
  return storedName === "Democratic" ? "Democrat" : storedName;
}

const states: Record<string, string> = {
  AL: "Alabama",
  AK: "Alaska",
  AZ: "Arizona",
  AR: "Arkansas",
  CA: "California",
  CO: "Colorado",
  CT: "Connecticut",
  DE: "Delaware",
  FL: "Florida",
  GA: "Georgia",
  HI: "Hawaii",
  ID: "Idaho",
  IL: "Illinois",
  IN: "Indiana",
  IA: "Iowa",
  KS: "Kansas",
  KY: "Kentucky",
  LA: "Louisiana",
  ME: "Maine",
  MD: "Maryland",
  MA: "Massachusetts",
  MI: "Michigan",
  MN: "Minnesota",
  MS: "Mississippi",
  MO: "Missouri",
  MT: "Montana",
  NE: "Nebraska",
  NV: "Nevada",
  NH: "New Hampshire",
  NJ: "New Jersey",
  NM: "New Mexico",
  NY: "New York",
  NC: "North Carolina",
  ND: "North Dakota",
  OH: "Ohio",
  OK: "Oklahoma",
  OR: "Oregon",
  PA: "Pennsylvania",
  RI: "Rhode Island",
  SC: "South Carolina",
  SD: "South Dakota",
  TN: "Tennessee",
  TX: "Texas",
  UT: "Utah",
  VT: "Vermont",
  VA: "Virginia",
  WA: "Washington",
  WV: "West Virginia",
  WI: "Wisconsin",
  WY: "Wyoming",
};

// Each sends one Delegate to the House, or in Puerto Rico's case a Resident Commissioner.
const nonStates: Record<string, string> = {
  AS: "American Samoa",
  DC: "District of Columbia",
  GU: "Guam",
  MP: "Northern Mariana Islands",
  PR: "Puerto Rico",
  VI: "U.S. Virgin Islands",
};

/**
 * The place a member represents. A House term has no district when the state has one seat,
 * and in every place that is not a state.
 */
export function seat(
  stateCode: string,
  district: number | null,
  chamber: Chamber,
): string {
  const state = states[stateCode];
  const place = state ?? nonStates[stateCode] ?? stateCode;
  if (chamber === "senate") return place;
  if (district !== null) return `${place}, ${ordinal(district)} district`;
  return state === undefined ? place : `${place}, at large`;
}
