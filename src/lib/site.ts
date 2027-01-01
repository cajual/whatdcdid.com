import type { Chamber } from "../db/schema";
import type { VoteFilters } from "../queries/votes";
import type { MemberSort } from "./member-votes";
import { sectionOf } from "./sections";

export const SITE_NAME = "What DC Did";

/**
 * The links in the header, in order. The other pages are stations of a section's line, in
 * `src/lib/sections.ts`.
 */
export const navLinks = [
  { label: "Congress", href: "/bills" },
  { label: "President", href: "/president" },
  { label: "Courts", href: "/courts" },
  { label: "Money", href: "/money" },
  { label: "How this works", href: "/methodology" },
];

/**
 * The aria-current value of a header link: "page" on the page it leads to, and "true" on every
 * other page of the section that starts there, such as a bill or the list of votes.
 */
export function navMark(
  href: string,
  pathname: string,
): "page" | "true" | undefined {
  if (pathname === href || pathname === `${href}/`) return "page";
  const section = sectionOf(href);
  return section && section === sectionOf(pathname) ? "true" : undefined;
}

/** A roll-call vote's page on this site. */
export function votePath({
  congress,
  chamber,
  session,
  number,
}: {
  congress: number;
  chamber: Chamber;
  session: number;
  number: number;
}): string {
  return `/votes/${congress}/${chamber}/${session}/${number}`;
}

/** The address of a page of the list of votes. It leaves out the filters that are not in force. */
export function votesPath({
  congress,
  chamber,
  kind,
  outcome,
  bill,
  member,
  window,
  page = 1,
}: VoteFilters & { page?: number }): string {
  const params = new URLSearchParams({ congress: String(congress) });
  if (chamber) params.set("chamber", chamber);
  if (kind) params.set("kind", kind);
  if (outcome) params.set("outcome", outcome);
  if (bill) params.set("bill", `${bill.congress}-${bill.type}-${bill.number}`);
  if (member) params.set("member", member);
  if (window) {
    params.set("from", window.from);
    params.set("to", window.to);
  }
  if (page > 1) params.set("page", String(page));
  return `/votes?${params}`;
}

/** The address of the page on how the parties voted. */
export function partyVotesPath({
  congress,
  chamber,
  kind,
}: Pick<VoteFilters, "congress" | "chamber" | "kind">): string {
  return votesPath({ congress, chamber, kind }).replace("?", "/parties?");
}

/** The address of a page of the table of how each member voted, which is by name unless sorted. */
export function membersVotesPath({
  congress,
  chamber,
  sort,
  page = 1,
}: Pick<VoteFilters, "congress" | "chamber"> & {
  sort?: MemberSort | undefined;
  page?: number;
}): string {
  const params = new URLSearchParams({ congress: String(congress) });
  if (chamber) params.set("chamber", chamber);
  if (sort && (sort.column !== "name" || sort.descending)) {
    params.set("sort", `${sort.descending ? "-" : ""}${sort.column}`);
  }
  if (page > 1) params.set("page", String(page));
  return `/votes/members?${params}`;
}
