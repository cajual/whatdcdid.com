export const SITE_NAME = "What DC Did";

/** The links in the navigation, in order. Add a page here in the change that builds it. */
export const navLinks = [
  { label: "Home", href: "/" },
  { label: "Congress", href: "/bills" },
  { label: "Members", href: "/members" },
  { label: "President", href: "/president" },
  { label: "Courts", href: "/courts" },
  { label: "Agencies", href: "/agencies" },
  { label: "How this works", href: "/methodology" },
];

/**
 * The aria-current value of a navigation link: "page" on the page it leads to, and "true" on a
 * page under that one, such as a bill's page under "/bills". Every page is under "/", so the
 * home link is marked only on the home page.
 */
export function navMark(
  href: string,
  pathname: string,
): "page" | "true" | undefined {
  if (pathname === href || pathname === `${href}/`) return "page";
  if (href !== "/" && pathname.startsWith(`${href}/`)) return "true";
  return undefined;
}
