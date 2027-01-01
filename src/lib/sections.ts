import type { Congresses, RecordKind } from "./congress-param";

// The sections of the site. Each has a colour, an icon, a page where it starts, and a metro line
// with a station for each of its pages.
// docs/wiki/design-system.md has the rules for the colours.

export const sections = {
  congress: {
    label: "Congress",
    href: "/bills",
    under: ["/bills", "/votes", "/members", "/topics"],
  },
  president: { label: "President", href: "/president", under: ["/president"] },
  courts: { label: "Courts", href: "/courts", under: ["/courts"] },
  agencies: {
    label: "Agencies",
    href: "/agencies",
    under: ["/agencies", "/nominations"],
  },
  money: { label: "Money", href: "/money", under: ["/money"] },
} as const;

export type Section = keyof typeof sections;

/** The section an address is in, or undefined for a page outside them, such as the home page. */
export function sectionOf(pathname: string): Section | undefined {
  return (Object.keys(sections) as Section[]).find((key) =>
    sections[key].under.some(
      (root) => pathname === root || pathname.startsWith(`${root}/`),
    ),
  );
}

/** A page that a section's line stops at. */
interface Station {
  label: string;
  href: string;
  /** What the page shows of one Congress, if it takes one in its address. */
  kind?: RecordKind;
}

const nominations: Station = {
  label: "Nominations",
  href: "/nominations",
  kind: "nominations",
};
const president: Station = {
  label: "President",
  href: "/president",
  kind: "laws",
};

/**
 * The stations of each section's line, in order. A page of another section can only stand at the
 * end: the line meets that section's line there.
 */
export const stations: Record<Section, Station[]> = {
  congress: [
    { label: "Bills", href: "/bills", kind: "bills" },
    { label: "Topics", href: "/topics", kind: "topics" },
    { label: "Bills by party", href: "/bills/parties", kind: "bills" },
    { label: "Votes", href: "/votes", kind: "votes" },
    { label: "Party votes", href: "/votes/parties", kind: "votes" },
    { label: "Member votes", href: "/votes/members", kind: "votes" },
    { label: "Members", href: "/members", kind: "members" },
    nominations,
  ],
  president: [president, nominations, { label: "Agencies", href: "/agencies" }],
  courts: [{ label: "Supreme Court", href: "/courts" }],
  agencies: [{ label: "Agencies", href: "/agencies" }, nominations, president],
  money: [{ label: "Money", href: "/money" }],
};

export interface LineStop {
  label: string;
  href: string;
  /** The section whose line the station is on. */
  section: Section;
  /** As `aria-current` has it: the page itself, or a page under it such as one bill. */
  current: "page" | "true" | undefined;
}

/** The stations of a section's line as a page shows them. */
export function lineStops(
  section: Section,
  {
    pathname,
    congresses,
    views = [],
  }: {
    pathname: string;
    /** The Congress that the stations keep, for each kind of record. */
    congresses?: Congresses | undefined;
    /** Addresses of some of the stations that also keep the page's filters. */
    views?: { href: string }[] | undefined;
  },
): LineStop[] {
  const path = pathname.replace(/(?<=.)\/$/, "");
  const [here] = stations[section]
    .filter(({ href }) => path === href || path.startsWith(`${href}/`))
    .sort((a, b) => b.href.length - a.href.length);
  return stations[section].map(({ label, href, kind }) => ({
    label,
    href:
      views.find((view) => view.href.split("?")[0] === href)?.href ??
      (kind && congresses ? `${href}?congress=${congresses[kind]}` : href),
    section: sectionOf(href) ?? section,
    current: href !== here?.href ? undefined : path === href ? "page" : "true",
  }));
}
