import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { expect, test } from "vitest";
import type { NominationsPage } from "../queries/nominations";
import NominationsListing from "./NominationsListing.astro";

const container = await AstroContainer.create();

/** A Congress with three confirmed nominations and one that was returned. */
const render = (confirmedDays: NominationsPage["confirmedDays"]) => {
  const page: Omit<NominationsPage, "updated"> = {
    organization: undefined,
    hasUnknownOrganization: false,
    stateCounts: [
      { state: "confirmed", count: 3 },
      { state: "returned", count: 1 },
    ],
    civilian: 4,
    military: 0,
    organizations: [],
    withoutOrganization: 0,
    organizationCounts: [],
    confirmedDays,
    unknownActions: 0,
    list: { items: [], total: 0, page: 1, pages: 0 },
    gaps: {
      rejected: 0,
      malformedOrganizations: 0,
      unlisted: 0,
      unlistedIds: [],
      unnamed: 0,
      lagging: 0,
      unknownAfterOutcome: 0,
      outcomeOnlyInText: 0,
    },
  };
  return container.renderToString(NominationsListing, {
    props: { asked: { congress: 119 }, now: new Date("2026-12-31"), ...page },
  });
};

// Text in the bar keeps its size when the bar is narrow, so a phone of 360 pixels cut it.
test("the bar of outcomes has no text inside it, only a text alternative", async () => {
  const html = await render([{ days: 9, count: 3 }]);
  const bar = html.match(/<svg[^>]*aria-label="4 civilian.*?<\/svg>/s)?.[0];
  expect(bar).toContain("Confirmed: 3, 75%. Returned: 1, 25%.");
  expect(bar).not.toContain("<text");
});

test("says why there is no chart when no confirmation has dates in order", async () => {
  const html = await render([]);
  expect(html).toContain("How long a confirmation took");
  expect(html).toContain(
    "Counts none of the 3 civilian nominations that this site has recorded as confirmed, because the dates are in the wrong order in the record.",
  );
  expect(html).not.toContain("Confirmations by the days they took");
  expect(await render([{ days: 9, count: 3 }])).toContain(
    "Confirmations by the days they took",
  );
});
