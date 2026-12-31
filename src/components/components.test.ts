import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { expect, test } from "vitest";
import { stageLabel, stageSteps } from "../lib/stages";
import ActionText from "./ActionText.astro";
import CongressSwitch from "./CongressSwitch.astro";
import LastUpdated from "./LastUpdated.astro";
import MemberName from "./MemberName.astro";
import PartySplit from "./PartySplit.astro";
import PendingNote from "./PendingNote.astro";
import SiteNav from "./SiteNav.astro";
import Sources from "./Sources.astro";
import StageTracker from "./StageTracker.astro";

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

test("on a bill that was loaded in full, the pending note says what may be behind", async () => {
  expect(textOf(await render(PendingNote, { loaded: true }))).toBe(
    "An update to this bill from Congress.gov is waiting to be loaded. Everything on this page except the title and the latest action, including the stage and the history, is from the last full load of the bill, and the latest action may be newer.",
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

/** The state and the text of each list item. */
function stepsIn(html: string) {
  return [...html.matchAll(/<li\b([^>]*)>([\s\S]*?)<\/li>/g)].map(
    ([, attributes = "", content = ""]) => ({
      state: /\bdata-state="([^"]*)"/.exec(attributes)?.[1],
      current: /\baria-current="([^"]*)"/.exec(attributes)?.[1],
      text: textOf(content),
    }),
  );
}

function renderTracker(stage: "passed-senate" | "vetoed", asOf?: string) {
  return render(StageTracker, {
    asOf,
    bill: "H.R. 1",
    steps: stageSteps({ type: "hr", isAmendment: false }, stage),
    stageLabel: stageLabel(stage, "hr"),
  });
}

test("the tracker draws each step from its own state, whatever its place", async () => {
  const html = await renderTracker("passed-senate");
  expect(html).toContain('aria-label="Progress of H.R. 1"');
  // The House took back its passage, so its step is to come although the Senate's is not.
  expect(stepsIn(html)).toEqual([
    { state: "done", current: undefined, text: "Introduced (reached)" },
    { state: "todo", current: undefined, text: "House" },
    { state: "current", current: "step", text: "Senate Latest step reached" },
    { state: "todo", current: undefined, text: "President" },
    { state: "todo", current: undefined, text: "Law" },
  ]);
});

test("the tracker names what happened at a step where a bill was stopped", async () => {
  expect(stepsIn(await renderTracker("vetoed"))[3]).toEqual({
    state: "ended",
    current: "step",
    text: "President Vetoed",
  });
});

test("the tracker says when its stage may be behind", async () => {
  const asOf = "as of the last full load";
  const passed = stepsIn(await renderTracker("passed-senate", asOf));
  expect(passed[2]?.text).toBe(
    "Senate Latest step reached as of the last full load",
  );
  const vetoed = stepsIn(await renderTracker("vetoed", asOf));
  expect(vetoed[3]?.text).toBe("President Vetoed as of the last full load");
});

test("the party split orders parties by name and gives each count as text", async () => {
  const html = await render(PartySplit, {
    counts: [
      { party: null, count: 2 },
      { party: "Republican", count: 5 },
      { party: "Independent", count: 1 },
      { party: "Democrat", count: 2 },
    ],
  });
  expect(stepsIn(html).map(({ text }) => text)).toEqual([
    "D 2 Democrats",
    "I 1 Independent",
    "R 5 Republicans",
    "– 2 whose party is not known",
  ]);
  const widths = [...html.matchAll(/style="width: ?([\d.]+)%/g)];
  expect(widths.map(([, width]) => width)).toEqual(["20", "10", "50", "20"]);
});

test("the party split renders nothing when there is nobody to count", async () => {
  expect((await render(PartySplit, { counts: [] })).trim()).toBe("");
});

test("a member is described by what is known, and linked only when asked", async () => {
  const member = {
    bioguideId: "M001204",
    name: "Daniel Meuser",
    title: "Representative",
    chamber: "house",
    stateCode: "PA",
    seat: "Pennsylvania, 9th district",
    party: { letter: "R", name: "Republican" },
  };
  const html = await render(MemberName, { member });
  const described =
    "Daniel Meuser Representative, Republican, Pennsylvania, 9th district";
  expect(linksIn(html)).toEqual([]);
  expect(textOf(html)).toBe(described);

  const linked = await render(MemberName, { member, link: true });
  expect(linksIn(linked)).toEqual([
    { href: "/members/M001204", current: undefined, text: "Daniel Meuser" },
  ]);
  expect(textOf(linked)).toBe(described);

  const withoutParty = await render(MemberName, {
    member: { ...member, party: null },
  });
  expect(textOf(withoutParty)).toBe(
    "Daniel Meuser Representative, Pennsylvania, 9th district",
  );

  const nameOnly = await render(MemberName, {
    member: {
      bioguideId: "M001204",
      name: "Daniel Meuser",
      title: null,
      chamber: null,
      stateCode: null,
      seat: null,
      party: null,
    },
  });
  expect(textOf(nameOnly)).toBe("Daniel Meuser");
});

test("an action is shown as recorded, escaped, or with the phrase for no text", async () => {
  const html = await render(ActionText, { text: "Passed <b>House</b>" });
  expect(html).toContain("Passed &lt;b&gt;House&lt;/b&gt;");
  for (const text of [null, "", " \n\u00a0"]) {
    expect(textOf(await render(ActionText, { text }))).toBe(
      "Congress.gov recorded no text for this action",
    );
  }
});
