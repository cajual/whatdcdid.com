// The sections of the site. Each has a colour, an icon, and a page where it starts.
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
