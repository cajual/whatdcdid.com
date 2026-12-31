import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { expect, test } from "vitest";
import CongressSwitch from "./CongressSwitch.astro";
import LastUpdated from "./LastUpdated.astro";
import PendingNote from "./PendingNote.astro";
import SiteNav from "./SiteNav.astro";
import Sources from "./Sources.astro";

const container = await AstroContainer.create();

function render(
  component: Parameters<typeof container.renderToString>[0],
  props: Record<string, unknown> = {},
  address = "/",
): Promise<string> {
  return container.renderToString(component, {
    props,
    request: new Request(new URL(address, "https://example.test")),
  });
}

/** The text of the HTML, with each run of white space as one space. */
function textOf(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>|<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function linksIn(html: string) {
  return [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map(
    ([, attributes = "", content = ""]) => ({
      href: /\bhref="([^"]*)"/
        .exec(attributes)?.[1]
        ?.replace(/&(amp|#38);/g, "&"),
      current: /\baria-current="([^"]*)"/.exec(attributes)?.[1],
      text: textOf(content),
    }),
  );
}

const inThe119th = new Date("2026-12-15T12:00:00Z");
const inThe120th = new Date("2027-01-03T17:00:00Z");

test("the switch links to each started Congress, marks the one shown, and keeps the filter", async () => {
  const html = await render(
    CongressSwitch,
    { current: 119, now: inThe120th },
    "/bills?stage=passed-house&page=3",
  );
  expect(linksIn(html)).toEqual([
    {
      href: "?stage=passed-house&congress=119",
      current: "page",
      text: "119th Congress",
    },
    {
      href: "?stage=passed-house&congress=120",
      current: undefined,
      text: "120th Congress",
    },
  ]);
});

test("the switch renders nothing while one covered Congress has started", async () => {
  const html = await render(CongressSwitch, { current: 119, now: inThe119th });
  expect(html.trim()).toBe("");
});

test("the sources have a heading and a link to each", async () => {
  const items = [
    { label: "All actions on H.R. 1", href: "https://www.congress.gov/a" },
    { label: "Roll call 190", href: "https://clerk.house.gov/b" },
  ];
  const html = await render(Sources, { items });
  expect(html).toMatch(/<h2[^>]*>Sources<\/h2>/);
  expect(linksIn(html)).toEqual(
    items.map(({ label, href }) => ({ href, current: undefined, text: label })),
  );
});

test("the pending note says that an update is waiting", async () => {
  expect(textOf(await render(PendingNote))).toBe(
    "An update to this bill from Congress.gov is waiting to be loaded, so this page may be incomplete or out of date.",
  );
});

test.each([
  [[], ""],
  [["Congress.gov"], " Source: Congress.gov"],
  [
    ["Congress.gov", "Biographical Directory"],
    " Sources: Congress.gov, Biographical Directory",
  ],
])("the last update is followed by the sources %j", async (sources, shown) => {
  const html = await render(LastUpdated, { at: inThe119th, sources });
  expect(textOf(html)).toBe(
    `Data last updated December 15, 2026 at 12:00 PM UTC${shown}`,
  );
});

test("the navigation marks the home link on the home page only", async () => {
  expect(linksIn(await render(SiteNav))[0]).toEqual({
    href: "/",
    current: "page",
    text: "Home",
  });
  const elsewhere = await render(SiteNav, {}, "/bills");
  expect(linksIn(elsewhere)[0]?.current).toBeUndefined();
});
