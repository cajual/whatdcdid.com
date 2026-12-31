import type { BillType, Chamber } from "../db/schema";

const ordinalRules = new Intl.PluralRules("en-US", { type: "ordinal" });

/** 119 as "119th", 121 as "121st". */
export function ordinal(n: number): string {
  const suffixes = { one: "st", two: "nd", few: "rd" } as const;
  const rule = ordinalRules.select(n);
  return `${n}${rule in suffixes ? suffixes[rule as keyof typeof suffixes] : "th"}`;
}

const billTypeNames: Record<
  BillType,
  { label: string; name: string; address: string }
> = {
  hr: { label: "H.R.", name: "House bill", address: "house-bill" },
  s: { label: "S.", name: "Senate bill", address: "senate-bill" },
  hjres: {
    label: "H.J.Res.",
    name: "House joint resolution",
    address: "house-joint-resolution",
  },
  sjres: {
    label: "S.J.Res.",
    name: "Senate joint resolution",
    address: "senate-joint-resolution",
  },
  hconres: {
    label: "H.Con.Res.",
    name: "House concurrent resolution",
    address: "house-concurrent-resolution",
  },
  sconres: {
    label: "S.Con.Res.",
    name: "Senate concurrent resolution",
    address: "senate-concurrent-resolution",
  },
  hres: {
    label: "H.Res.",
    name: "House resolution",
    address: "house-resolution",
  },
  sres: {
    label: "S.Res.",
    name: "Senate resolution",
    address: "senate-resolution",
  },
};

/** "H.R. 1" */
export function billLabel(type: BillType, number: number): string {
  return `${billTypeNames[type].label} ${number}`;
}

/** What one bill of a type is called, such as "House joint resolution". Add "s" for several. */
export function billTypeName(type: BillType): string {
  return billTypeNames[type].name;
}

/** The part of a bill's label that its type gives, such as "H.J.Res." */
export function billTypeLabel(type: BillType): string {
  return billTypeNames[type].label;
}

/** A bill's page on this site. */
export function billPath(
  congress: number,
  type: BillType,
  number: number,
): string {
  return `/bills/${congress}/${type}/${number}`;
}

/** A member's page on this site. */
export function memberPath(bioguideId: string): string {
  return `/members/${bioguideId}`;
}

/** A bill's page on Congress.gov, in the form the API gives as `legislationUrl`. */
export function congressGovUrl(
  congress: number,
  type: BillType,
  number: number,
): string {
  return `https://www.congress.gov/bill/${ordinal(congress)}-congress/${billTypeNames[type].address}/${number}`;
}

/** 21060 as "21,060". */
export function formatCount(count: number): string {
  return count.toLocaleString("en-US");
}

const dateFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "long",
  timeZone: "UTC",
});

/** A stored YYYY-MM-DD as "July 4, 2025". */
export function formatDate(date: string): string {
  // A date without a time is read as midnight UTC, so formatting in UTC keeps the day.
  return dateFormat.format(new Date(date));
}

const timeFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "UTC",
});

/** "December 31, 2026 at 6:35 PM UTC" */
export function formatTime(time: Date): string {
  return `${timeFormat.format(time)} UTC`;
}

const shortDateFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

/** A stored YYYY-MM-DD as "Jul 4", for the axis of a chart. */
export function formatShortDate(date: string): string {
  return shortDateFormat.format(new Date(date));
}

/** Two stored days as "December 2 to 31, 2026", naming a month or a year twice only if it changes. */
export function formatDateRange(from: string, to: string): string {
  if (from.slice(0, 4) !== to.slice(0, 4)) {
    return `${formatDate(from)} to ${formatDate(to)}`;
  }
  const [start = ""] = formatDate(from).split(",");
  const end =
    from.slice(0, 7) === to.slice(0, 7)
      ? formatDate(to).replace(/^\S+ /, "")
      : formatDate(to);
  return `${start} to ${end}`;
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

const placeNames: Record<string, string> = {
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
  // Not states. Each sends a Delegate to the House, or in Puerto Rico's case a Resident
  // Commissioner.
  AS: "American Samoa",
  DC: "District of Columbia",
  GU: "Guam",
  MP: "Northern Mariana Islands",
  PR: "Puerto Rico",
  VI: "U.S. Virgin Islands",
};

/** What a member can represent, by name. */
export const places: readonly { code: string; name: string }[] = Object.entries(
  placeNames,
)
  .map(([code, name]) => ({ code, name }))
  .toSorted((a, b) => a.name.localeCompare(b.name, "en-US"));

export function placeName(stateCode: string): string {
  return placeNames[stateCode] ?? stateCode;
}

/** To follow "the". */
export const chamberNames: Record<Chamber, string> = {
  house: "House",
  senate: "Senate",
};

/**
 * The place a member represents. A House term has no district when the state has one seat,
 * and in every place that is not a state. The name then stands alone, because a missing
 * district does not prove that there is only one seat.
 */
export function seat(
  stateCode: string,
  district: number | null,
  chamber: Chamber,
): string {
  const place = placeName(stateCode);
  return chamber === "senate" || district === null || district < 1
    ? place
    : `${place}, ${ordinal(district)} district`;
}
