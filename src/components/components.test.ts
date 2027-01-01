import { createHash } from "node:crypto";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { describe, expect, test } from "vitest";
import Base from "../layouts/Base.astro";
import { icons } from "../lib/icons";
import { lineStops } from "../lib/sections";
import { securityHeaders } from "../lib/security-headers";
import { stageLabel, stageSteps } from "../lib/stages";
import { findTopic } from "../lib/topics";
import ActionText from "./ActionText.astro";
import Banner from "./Banner.astro";
import BillRows from "./BillRows.astro";
import BillsListing from "./BillsListing.astro";
import BillVotes from "./BillVotes.astro";
import CongressColumn from "./CongressColumn.astro";
import CongressSwitch from "./CongressSwitch.astro";
import CourtsColumn from "./CourtsColumn.astro";
import HomeActivity from "./HomeActivity.astro";
import KeyFigures from "./KeyFigures.astro";
import LastUpdated from "./LastUpdated.astro";
import LineBadge from "./LineBadge.astro";
import LineStrip from "./LineStrip.astro";
import MemberDetailNote from "./MemberDetailNote.astro";
import MemberName from "./MemberName.astro";
import MemberProfile from "./MemberProfile.astro";
import MembersListing from "./MembersListing.astro";
import MetroBranch from "./MetroBranch.astro";
import MetroLane from "./MetroLane.astro";
import NormTrack from "./NormTrack.astro";
import NotBuilt from "./NotBuilt.astro";
import Pagination from "./Pagination.astro";
import PartyBillsListing from "./PartyBillsListing.astro";
import PartySplit from "./PartySplit.astro";
import PendingNote from "./PendingNote.astro";
import PresidentColumn from "./PresidentColumn.astro";
import PresidentListing from "./PresidentListing.astro";
import ResultBar from "./ResultBar.astro";
import SearchForm from "./SearchForm.astro";
import SearchResults from "./SearchResults.astro";
import SeatCharts from "./SeatCharts.astro";
import SiteNav from "./SiteNav.astro";
import Sources from "./Sources.astro";
import StageChart from "./StageChart.astro";
import StageTracker from "./StageTracker.astro";
import Sticker from "./Sticker.astro";
import Stop from "./Stop.astro";
import TopicCards from "./TopicCards.astro";
import TopicListing from "./TopicListing.astro";
import Trackers from "./Trackers.astro";
import VoteBar from "./VoteBar.astro";
import VoteMembers from "./VoteMembers.astro";
import VotePartyTable from "./VotePartyTable.astro";
import VoteRows from "./VoteRows.astro";
import VotesListing from "./VotesListing.astro";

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

const noGaps = {
  rejected: 0,
  malformed: 0,
  unlisted: 0,
  unknownSubtypes: 0,
  withoutPresident: 0,
  otherPresident: 0,
};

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

test("the switch marks no Congress on a page that counts several", async () => {
  const html = await render(CongressSwitch, {
    current: undefined,
    now: inThe120th,
  });
  expect(linksIn(html)).toEqual([
    { href: "?congress=119", current: undefined, text: "119th Congress" },
    { href: "?congress=120", current: undefined, text: "120th Congress" },
  ]);
  expect(html).not.toContain("aria-current");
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
    items.map(({ label, href }) => ({
      href,
      current: undefined,
      text: `${label} (opens in a new tab)`,
    })),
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
  // The votes are loaded on their own, so they do not wait for the bill.
  expect(
    textOf(await render(PendingNote, { loaded: true, votes: true })),
  ).toContain(
    "Everything on this page except the title, the latest action, and the roll-call votes, including the stage and the history, is from the last full load of the bill,",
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

test("the navigation marks the section a page is in", async () => {
  const marked = async (address: string) =>
    linksIn(await render(SiteNav, {}, address))
      .filter(({ current }) => current)
      .map(({ text, current }) => [text, current]);
  expect(await marked("/")).toEqual([]);
  expect(await marked("/bills")).toEqual([["Congress", "page"]]);
  expect(await marked("/votes/parties")).toEqual([["Congress", "true"]]);
});

test("a section's line links to every page and marks the one shown", async () => {
  const pathname = "/bills/parties";
  const html = await render(LineStrip, {
    section: "congress",
    stops: lineStops("congress", { pathname }),
  });
  expect(html).toContain('aria-label="Congress line"');
  const links = linksIn(html);
  expect(links).toHaveLength(8);
  expect(links.filter(({ current }) => current)).toEqual([
    { href: pathname, current: "page", text: "You are here Bills by party" },
  ]);
  expect(html.match(/You are here/g)).toHaveLength(1);
  // One place where the line meets that of the agencies, which then goes on in its own colour.
  expect(html.match(/class="change"/g)).toHaveLength(1);
  expect(html).toMatch(/class="onward" data-section="agencies"/);
});

test("a line with one page has one station and meets no other", async () => {
  const html = await render(LineStrip, {
    section: "money",
    stops: lineStops("money", { pathname: "/money" }),
  });
  expect(linksIn(html)).toHaveLength(1);
  expect(html).not.toMatch(/class="(change|beyond|onward)/);
});

test("the layout draws the line of a page's section, and none outside the sections", async () => {
  const props = { title: "A title", lastUpdated: undefined, sources: [] };
  const line = / line"/;
  expect(await render(Base, props, "/votes/members")).toContain(
    'aria-label="Congress line"',
  );
  for (const address of ["/", "/methodology", "/search"]) {
    expect(await render(Base, props, address)).not.toMatch(line);
  }
});

test("a badge names its section in the section's colour", async () => {
  const html = await render(LineBadge, { section: "courts" });
  expect(textOf(html)).toBe("Courts");
  expect(html).toContain('data-section="courts"');
});

test("a stop is a heading whose drawing is hidden from a screen reader", async () => {
  const stop = (props: Record<string, unknown>) =>
    container.renderToString(Stop, {
      props,
      slots: { default: "December 21, 2026" },
    });
  const html = await stop({});
  expect(html).toMatch(/<h2\b/);
  expect(textOf(html)).toBe("December 21, 2026");
  expect(html).toMatch(/<span class="metro-station"[^>]*aria-hidden="true"/);
  expect(await stop({ as: "p", interchange: true })).toMatch(
    /<p\b[^>]*>\s*<span class="metro-station interchange"/,
  );
});

test("the line changes sides and branches off at 45 degrees", async () => {
  const lane = await render(MetroLane, { back: true });
  expect(lane).toMatch(/class="metro-lane back"[^>]*aria-hidden="true"/);
  const branch = await render(MetroBranch, { label: "Votes", href: "/votes" });
  expect(linksIn(branch)).toEqual([
    { href: "/votes", current: undefined, text: "Votes" },
  ]);
  for (const html of [lane, branch]) {
    // The ends of each straight piece that is neither level nor upright.
    const [, x1 = 0, y1 = 0, x2 = 0, y2 = 0] = (
      /(?:M| )([\d.]+) ([\d.]+)L([\d.]+) ([\d.]+)/.exec(html) ?? []
    ).map(Number);
    expect(x2 - x1).toBeGreaterThan(0);
    expect(x2 - x1).toBeCloseTo(y2 - y1);
  }
});

test("a sticker says one fact", async () => {
  const text = "Ending debate in the Senate takes 60 votes.";
  expect(textOf(await render(Sticker, { figure: "60 votes", text }))).toBe(
    `Did you know 60 votes ${text}`,
  );
});

describe("a value far from the norm", () => {
  const props = {
    name: "A. Member",
    href: "/members/A000001",
    measure: "Roll-call votes missed",
    value: 1312,
    median: 14,
    group: "members of the House",
  };

  test("stands beside its median, both as text, with no reason given", async () => {
    const html = await render(NormTrack, props);
    expect(textOf(html)).toBe(
      "A. Member Roll-call votes missed A. Member 1,312 Median for members of the House 14 The record does not say why.",
    );
    expect(linksIn(html)[0]?.href).toBe(props.href);
  });

  test("is drawn on a scale from zero to the end given", async () => {
    const places = async (changes: Record<string, unknown>) =>
      [
        ...(await render(NormTrack, { ...props, ...changes })).matchAll(
          /\bcx="([\d.]+)%"/g,
        ),
      ].map(([, at]) => Number(at));
    // The median comes first. The scale goes from 4% to 96% of the drawing.
    expect(await places({ value: 100, median: 50 })).toEqual([50, 96]);
    expect(await places({ value: 50, median: 0, max: 100 })).toEqual([4, 50]);
    expect(await places({ value: 0, median: 0 })).toEqual([4, 4]);
  });
});

test("the banner names the section and the date of its record and leads to it", async () => {
  const html = await container.renderToString(Banner, {
    props: {
      section: "congress",
      date: "2026-12-30",
      title: "H.J.Res. 210 became law.",
      href: "/bills/119/hjres/210",
      link: "Read about H.J.Res. 210",
    },
    slots: { default: "<p>It is the newest law.</p>" },
  });
  expect(textOf(html)).toBe(
    "Important to know Congress December 30, 2026 H.J.Res. 210 became law. It is the newest law. Read about H.J.Res. 210",
  );
  expect(html).toContain('datetime="2026-12-30"');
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

function renderTracker(
  stage: "passed-senate" | "vetoed" | "pocket-vetoed" | "failed-house" | "law",
  asOf?: string,
) {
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

test.each([
  ["law", ["whole", "whole", "whole", "whole", undefined]],
  // Nothing leads on from the step where a bill was stopped.
  ["vetoed", ["whole", "whole", "whole", undefined, undefined]],
  ["pocket-vetoed", ["whole", "whole", "whole", undefined, undefined]],
  ["failed-house", ["whole", undefined, undefined, undefined, undefined]],
  // The House took back its passage, so neither line at its step is whole.
  ["passed-senate", ["dotted", "dotted", "dotted", "dotted", undefined]],
] as const)(
  "the lines between the steps of a bill at %s",
  async (stage, ways) => {
    const html = await renderTracker(stage);
    expect(
      [...html.matchAll(/<li\b([^>]*)>/g)].map(
        ([, attributes = ""]) => /\bdata-way="([^"]*)"/.exec(attributes)?.[1],
      ),
    ).toEqual(ways);
  },
);

test("a figure's term and number stand directly in the one box of their group", async () => {
  const html = await render(KeyFigures, {
    figures: [
      { label: "Votes", value: "7", icon: "vote", href: "/votes" },
      { label: "Voted", value: "6", icon: "person" },
    ],
  });
  const tags = html
    .replace(/<(svg|style|script)\b[\s\S]*?<\/\1>/g, "")
    .match(/<\/?(?:dl|div|dt|dd|a)\b/g);
  const figure = (...inside: string[]) => [
    "<div",
    "<dt",
    ...inside,
    "</dt",
    "<dd",
    "</dd",
    "</div",
  ];
  expect(tags).toEqual(["<dl", ...figure("<a", "</a"), ...figure(), "</dl"]);
  expect(html).toMatch(/<dt[^>]*>\s*<svg/);
});

const castGroups = (yea: number, nay: number, absent: number) => [
  { key: "yea", label: "Yes", total: yea, parties: [] },
  { key: "nay", label: "No", total: nay, parties: [] },
  { key: "present", label: "Present", total: 0, parties: [] },
  { key: "not-voting", label: "Did not vote", total: absent, parties: [] },
];

test.each([
  ["1/2", "50%", false],
  ["2/3", "66.66666666666666%", false],
  // Of all senators, so those who did neither leave a gap, which has a name.
  ["3/5", "60%", true],
])("the line of the result bar for %s", async (requirement, at, hasGap) => {
  const html = await render(ResultBar, {
    groups: castGroups(55, 40, 5),
    requirement,
  });
  const lines = [...html.matchAll(/<line\b[^>]*>/g)].map(([line]) => line);
  expect(lines).toHaveLength(2);
  // The first is the edge in the card's colour, which the second is drawn on.
  expect(lines[0]).toContain("halo");
  for (const line of lines) {
    expect(line).toContain(`x1="${at}"`);
    expect(line).toContain(`x2="${at}"`);
  }
  expect(textOf(html)).toBe(
    `Yes ${hasGap ? "Neither yes nor no " : ""}No Needed to pass`,
  );
});

test("the result bar names no gap when every senator voted", async () => {
  const html = await render(ResultBar, {
    groups: castGroups(60, 40, 0),
    requirement: "3/5",
  });
  expect(textOf(html)).not.toContain("Neither");
});

test.each([
  ["an election", ["Mike Johnson", "Hakeem Jeffries"]],
  ["an attendance call", ["present", "not-voting"]],
])("there is no result bar for %s", async (_, keys) => {
  const groups = keys.map((key) => ({
    key,
    label: key,
    total: 9,
    parties: [],
  }));
  const html = await render(ResultBar, { groups, requirement: "1/2" });
  expect(html.trim()).toBe("");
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
  const widths = [...html.matchAll(/<rect[^>]* width="([\d.]+)%"/g)];
  expect(widths.map(([, width]) => width)).toEqual(["20", "10", "50", "20"]);
  // The Content-Security-Policy forbids inline styles.
  expect(html).not.toContain("style=");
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

test("the stage chart follows a bill's path, then what has no stage, on one linear scale", async () => {
  const html = await render(StageChart, {
    // By name, as the query gives them.
    counts: [
      { stage: "in-committee", count: 12000 },
      { stage: "introduced", count: 30 },
      { stage: "law", count: 3 },
      { stage: "no-actions", count: 6 },
      { stage: "none", count: 60 },
      { stage: "passed-house", count: 600 },
      { stage: "veto-overridden", count: 12 },
    ],
    selected: "became-law",
    hrefOf: (stage: string) => `/bills?stage=${stage}`,
  });
  expect(linksIn(html)).toEqual(
    (
      [
        ["introduced", undefined, "Introduced 30"],
        ["in-committee", undefined, "In committee 12,000"],
        ["passed-house", undefined, "Passed the House 600"],
        // A stage without bills is on the way too, but has no list to lead to.
        ["law", "true", "Became law 3"],
        ["veto-overridden", "true", "Became law over a veto 12"],
        ["none", undefined, "No stage determined 60"],
        ["no-actions", undefined, "No actions recorded 6"],
      ] as const
    ).map(([stage, current, text]) => ({
      href: `/bills?stage=${stage}`,
      current,
      text,
    })),
  );
  const widths = [...html.matchAll(/<rect[^>]* width="([\d.]+%?)"/g)].map(
    ([, width]) => width,
  );
  // Under each bar is one 2 pixels wide, which shows when the bar itself is thinner.
  expect(widths).toEqual(
    ["0.25%", "100%", "5%", "0.025%", "0.1%", "0.5%", "0.05%"].flatMap(
      (width) => ["2", width],
    ),
  );
  // The Content-Security-Policy forbids inline styles.
  expect(html).not.toContain("style=");
});

test("the arrows of the stage chart join only stages that follow each other", async () => {
  const html = await render(StageChart, {
    counts: [
      { stage: "introduced", count: 30 },
      { stage: "passed-senate", count: 6 },
      { stage: "law", count: 3 },
    ],
    selected: undefined,
    hrefOf: () => "/bills",
  });
  const rows = [...html.matchAll(/<li\b([^>]*)>([\s\S]*?)<\/li>/g)].map(
    ([, attributes = "", content = ""]) => [
      textOf(content),
      /class="on\b/.test(attributes),
      (content.match(/<rect/g) ?? []).length,
    ],
  );
  expect(rows).toEqual([
    ["Introduced 30", true, 2],
    ["In committee 0", true, 0],
    // A bill can start in either chamber, so neither leads to the other.
    ["Passed the House 0", false, 0],
    ["Passed the Senate 6", true, 2],
    ["Passed the House and the Senate 0", true, 0],
    ["Sent to the president 0", true, 0],
    ["Became law 3", false, 2],
  ]);
});

test("the stage chart of a resolution has no way to becoming law", async () => {
  const html = await render(StageChart, {
    counts: [
      { stage: "in-committee", count: 2 },
      { stage: "agreed-to", count: 1 },
    ],
    selected: undefined,
    type: "hres",
    hrefOf: () => "/bills",
  });
  expect(textOf(html)).toBe("In committee 2 Agreed to 1");
});

test("the stage chart has the verb for the type it is given", async () => {
  const html = await render(StageChart, {
    counts: [{ stage: "passed-house", count: 1 }],
    selected: undefined,
    type: "hconres",
    hrefOf: () => "/bills",
  });
  expect(textOf(html)).toBe("Agreed to by the House 1");
});

test("the stage chart has no group without a stage when every bill has one", async () => {
  const html = await render(StageChart, {
    counts: [{ stage: "law", count: 1 }],
    selected: undefined,
    hrefOf: () => "/bills",
  });
  expect(textOf(html)).toMatch(/^Introduced 0 .* Became law 1$/);
});

test.each([
  [1, [["next", "/list?page=2"]]],
  [
    2,
    [
      ["prev", "/list?page=1"],
      ["next", "/list?page=3"],
    ],
  ],
  [3, [["prev", "/list?page=2"]]],
])("page %i of 3 links to the pages beside it", async (page, expected) => {
  const html = await render(Pagination, {
    page,
    pages: 3,
    hrefOf: (other: number) => `/list?page=${other}`,
  });
  expect(textOf(html)).toContain(`Page ${page} of 3`);
  const rels = [...html.matchAll(/\brel="([^"]*)"/g)].map(([, rel]) => rel);
  expect(linksIn(html).map(({ href }, index) => [rels[index], href])).toEqual(
    expected,
  );
});

test("a list of one page has no pagination", async () => {
  const props = { page: 1, pages: 1, hrefOf: () => "/list" };
  expect((await render(Pagination, props)).trim()).toBe("");
});

const noBills = { items: [], total: 0, page: 1, pages: 0 };

test("a Congress without bills gets one sentence, with no chart, filters, or list", async () => {
  // A filter in the address changes nothing: there is nothing to filter.
  for (const filters of [{}, { stage: "law", type: "hr" }]) {
    const html = await render(BillsListing, {
      list: { congress: 120, ...filters },
      now: inThe120th,
      bills: noBills,
      congressCounts: [],
      chartCounts: [],
    });
    expect(textOf(html)).toBe(
      "The 120th Congress began on January 3, 2027, and this site has no records from it yet.",
    );
    expect(html).not.toMatch(/<(svg|form|select|ul|h2|a)\b/);
  }
});

test("a type with no bills gets the list at full width, with no empty column beside it", async () => {
  const html = await render(BillsListing, {
    list: { congress: 119, type: "sconres" },
    now: inThe120th,
    bills: noBills,
    congressCounts: [{ stage: "introduced", count: 2, awaitingUpdate: 0 }],
    chartCounts: [],
  });
  expect(html).toContain("<form");
  expect(html).not.toContain('class="beside"');
  expect(html).not.toMatch(/<div[^>]*>\s*<\/div>/);
});

test("while every bill is waiting there is no chart, and the sentence links to them", async () => {
  const counts = [{ stage: "not-loaded", count: 3, awaitingUpdate: 0 }];
  const html = await render(BillsListing, {
    list: { congress: 120, type: "hr" },
    now: inThe120th,
    bills: { ...noBills, total: 3, pages: 1, page: 2 },
    congressCounts: counts,
    chartCounts: counts,
  });
  expect(html).not.toContain("<svg");
  expect(textOf(html)).toContain(
    "The details of the 3 House bills in the 120th Congress",
  );
  expect(linksIn(html)[0]).toEqual({
    href: "/bills?congress=120&stage=not-loaded&type=hr#list",
    current: undefined,
    text: "are still waiting to be loaded",
  });
});

test("a list by party says how many bills have no recorded party, with rows and without", async () => {
  const counts = [{ stage: "law", count: 1, awaitingUpdate: 0 }];
  const item = {
    congress: 119,
    type: "hr",
    number: 1,
    title: "A title",
    pending: false,
    latestActionDate: null,
    displayStage: "law",
  };
  for (const bills of [
    { items: [item], total: 1, page: 1, pages: 1 },
    { items: [], total: 0, page: 1, pages: 0 },
  ]) {
    const props = {
      list: { congress: 119, party: "D" },
      now: inThe119th,
      bills,
      congressCounts: counts,
      chartCounts: counts,
    };
    const sentence =
      "2 more bills have no sponsor on record, or a sponsor whose party is not recorded.";
    const text = textOf(
      await render(BillsListing, { ...props, unrecorded: 2, otherParty: 4 }),
    );
    expect(text.split(sentence)).toHaveLength(2);
    expect(
      text.split("4 more bills have a sponsor who is not a Democrat"),
    ).toHaveLength(2);
    expect(textOf(await render(BillsListing, props))).not.toContain(
      "more bill",
    );
  }
});

test("a party with the bills that wait to be loaded gets the reason and a way out", async () => {
  const counts = [{ stage: "not-loaded", count: 3, awaitingUpdate: 0 }];
  const props = {
    list: { congress: 119, type: "hr", stage: "not-loaded", party: "D" },
    now: inThe119th,
    bills: noBills,
    congressCounts: counts,
    chartCounts: [],
    loadingCounts: counts,
  };
  const html = await render(BillsListing, props);
  expect(textOf(html)).toContain(
    "A bill waiting to be loaded has no sponsor on this site yet, so it cannot be listed by party. Show all parties",
  );
  expect(textOf(html)).not.toContain("This site has no");
  expect(linksIn(html)).toContainEqual({
    href: "/bills?congress=119&stage=not-loaded&type=hr#list",
    current: undefined,
    text: "Show all parties",
  });

  // Another stage without bills of the party says something about the party.
  const vetoed = textOf(
    await render(BillsListing, {
      ...props,
      list: { ...props.list, stage: "vetoed" },
    }),
  );
  expect(vetoed).toContain(
    "This site has no House bills sponsored by Democrats",
  );
  expect(vetoed).not.toContain("Show all parties");
});

test("both ways of becoming law count in the list's update sentence", async () => {
  const counts = [
    { stage: "in-committee", count: 9, awaitingUpdate: 4 },
    { stage: "law", count: 5, awaitingUpdate: 1 },
    { stage: "veto-overridden", count: 2, awaitingUpdate: 1 },
  ];
  const row = { congress: 119, type: "hr", title: "A title", pending: false };
  const html = await render(BillsListing, {
    list: { congress: 119, stage: "became-law" },
    now: inThe119th,
    bills: {
      items: [
        { ...row, number: 1, latestActionDate: null, displayStage: "law" },
      ],
      total: 7,
      page: 1,
      pages: 1,
    },
    congressCounts: counts,
    chartCounts: counts,
  });
  const text = textOf(html);
  // The chart counts every stage, and the list only its own.
  expect(text).toMatch(/6 of the bills and resolutions counted here have/);
  expect(text).toMatch(/2 of the bills and resolutions counted here have/);
});

const houseMember = {
  bioguideId: "X000001",
  name: "Test One",
  title: "Representative",
  chamber: "house",
  stateCode: "WY",
  seat: "Wyoming",
  party: { letter: "D", name: "Democrat" },
  currentMember: true,
  serving: true,
  updateWaiting: false,
};
const leftTheHouse = {
  ...houseMember,
  bioguideId: "X000002",
  name: "Test Two",
  currentMember: false,
  serving: false,
};
// Two records leave the seat open, so nothing says where this member serves.
const unsettled = {
  ...houseMember,
  bioguideId: "X000003",
  name: "Test Three",
  title: null,
  chamber: null,
  stateCode: null,
  seat: null,
  party: null,
  serving: null,
};

const allLoaded = { notLoaded: 0, updatesWithoutTerm: 0 };

function renderMembers(now: Date, changes: Record<string, unknown> = {}) {
  const members = [houseMember, leftTheHouse, unsettled];
  return render(MembersListing, {
    list: { congress: 119, chamber: "house" },
    now,
    members,
    byChamber: { house: members, senate: [] },
    loading: allLoaded,
    ...changes,
  });
}

test("with every member loaded and current, the list says nothing about loading", async () => {
  const text = textOf(await renderMembers(inThe119th));
  expect(text).not.toMatch(/loaded|full load|waiting/);
  expect(text).toContain("3 members of the House in the 119th Congress.");
});

test.each([
  [1, "1 member"],
  [40, "40 members"],
])(
  "while %i members are not loaded, no figure is called whole",
  async (notLoaded, count) => {
    const loading = { notLoaded, updatesWithoutTerm: 0 };
    const text = textOf(await renderMembers(inThe119th, { loading }));
    expect(text).toContain(
      `Members by party This site has not yet loaded the details of ${count}. The figures leave`,
    );
    expect(text).toContain("House 1 member loaded so far");
    expect(text).toContain("Members this site has loaded who serve");
    expect(text).toContain(
      "This site has so far loaded 3 members of the House",
    );
    expect(text).toContain(`${count}, so this list leaves`);
    expect(text).not.toMatch(/People serving|Everyone/);
  },
);

test("a returning member whose update is waiting makes a new Congress partial", async () => {
  const loading = { notLoaded: 0, updatesWithoutTerm: 2 };
  const text = textOf(await renderMembers(inThe119th, { loading }));
  expect(text).toContain("House 1 member loaded so far");
  expect(
    text.match(/2 members have an update waiting and no term/g),
  ).toHaveLength(2);
});

test("members with an update waiting are counted once, and only where shown", async () => {
  const stale = { ...houseMember, updateWaiting: true };
  const other = { ...stale, bioguideId: "X000004", name: "Test Four" };
  // In a Congress that has ended, one who served in both chambers is counted in each.
  const html = await renderMembers(inThe120th, {
    members: [stale],
    byChamber: { house: [stale, other], senate: [stale] },
  });
  const text = textOf(html);
  expect(text).toContain(
    "The details of 2 members counted here are from their",
  );
  expect(text).toContain(
    "The details of 1 member listed here are from the last",
  );
  expect(text).not.toContain("loaded so far");
});

test("only a member known to have left the seat is marked", async () => {
  const html = await renderMembers(inThe119th);
  const list = html.slice(html.indexOf('aria-label="Members"'));
  expect(stepsIn(list).map(({ text }) => text)).toEqual([
    "Test One Representative, Democrat, Wyoming",
    "Test Two Representative, Democrat, Wyoming No longer serving",
    "Test Three",
  ]);
  const text = textOf(html);
  expect(text).toContain("House 1 member D 1 Democrat People serving");
  expect(text).toContain(
    "Senate This site has no record of anyone serving in the Senate now.",
  );
});

test("in a Congress that has ended nobody is marked and everyone is counted", async () => {
  const text = textOf(await renderMembers(inThe120th));
  // The one who left counts too, and so does the one whose last seat is not settled.
  expect(text).toContain(
    "House 3 members D 2 Democrats – 1 whose party is not known Everyone who served in the House during the 119th Congress, which can be more people than the House has seats. Senate",
  );
  expect(text).toContain(
    "Senate This site has no record of anyone who served in the Senate during the 119th Congress.",
  );
  expect(text).not.toMatch(/\bnow\b|no longer|serving/i);
});

test("a Congress without members gets one sentence, with no figures or filters", async () => {
  const html = await render(MembersListing, {
    list: { congress: 120, chamber: "house", state: "WY" },
    now: inThe120th,
    members: [],
    byChamber: { house: [], senate: [] },
    loading: allLoaded,
  });
  expect(textOf(html)).toBe(
    "The 120th Congress began on January 3, 2027, and this site has no records from it yet.",
  );
  expect(html).not.toMatch(/<(form|select|ul|h2|a)\b/);
});

test("a Congress without members says when some are waiting to be loaded", async () => {
  const html = await render(MembersListing, {
    list: { congress: 120 },
    now: inThe120th,
    members: [],
    byChamber: { house: [], senate: [] },
    loading: { notLoaded: 70, updatesWithoutTerm: 480 },
  });
  expect(textOf(html)).toBe(
    "The 120th Congress began on January 3, 2027, and this site has no records from it yet. This site has not yet loaded the details of 70 members, so this list leaves those members out. 480 members have an update waiting and no term in the 120th Congress on record here. This list leaves those members out, although the updates may add terms.",
  );
});

const profile = {
  ...houseMember,
  detailState: "current",
  sourceUrl: "https://bioguide.congress.gov/search/bio/X000001",
  terms: [
    {
      congress: 119,
      title: "Representative",
      chamber: "house",
      stateCode: "WY",
      seat: "Wyoming",
      startYear: 2025,
      endYear: null,
    },
  ],
  partyHistory: [{ letter: "D", name: "Democrat", startYear: 2025 }],
  sponsoredCount: 0,
  cosponsoredCount: 1234,
};

const noVotes = {
  congress: 119,
  total: 0,
  notVoting: 0,
  chambers: [],
  items: [],
  earlier: null,
};

function renderProfile(
  changes: Record<string, unknown>,
  now: Date,
  props: Record<string, unknown> = {},
) {
  return render(MemberProfile, {
    member: { ...profile, ...changes },
    sponsored: noBills,
    loading: { total: 5, notLoaded: 0, awaitingUpdate: 0 },
    votes: noVotes,
    now,
    ...props,
  });
}

test("a seat from an earlier Congress is dated, and is not called current", async () => {
  const text = textOf(await renderProfile({}, inThe120th));
  expect(text).toContain("Wyoming As of the 119th Congress Bills and");
  expect(text).not.toContain("Serving now");

  const left = await renderProfile({ currentMember: false }, inThe120th);
  expect(textOf(left)).toContain("As of the 119th Congress No longer serving");
});

test("a member's page says nothing about serving when the record does not", async () => {
  const text = textOf(await renderProfile({ currentMember: null }, inThe119th));
  expect(text).not.toMatch(/serving|As of/i);
});

test("a member's page says when the details may be out of date or are missing", async () => {
  const current = textOf(await renderProfile({}, inThe119th));
  expect(current).toContain("Wyoming Serving now Bills");

  const waiting = { detailState: "update-waiting" };
  const note =
    "An update to this member's details is waiting to be loaded. The office, party, and terms on this page are as of the last full load.";
  expect(textOf(await renderProfile(waiting, inThe119th))).toContain(
    `Wyoming Serving as of the last full load ${note} Bills`,
  );
  const left = { ...waiting, currentMember: false };
  expect(textOf(await renderProfile(left, inThe119th))).toContain(
    `Wyoming No longer serving as of the last full load ${note} Bills`,
  );
});

test("a member's counts have no loading sentence once every bill is loaded", async () => {
  const text = textOf(await renderProfile({}, inThe119th));
  expect(text).toContain("Sponsored 0 Cosponsored 1,234");
  expect(text).not.toMatch(/loaded|waiting/);
});

test("party entries from one year are not put in an order", async () => {
  const sameYear =
    "The record does not say which of the entries from the same year came first.";
  const [first] = profile.partyHistory;
  const second = { letter: "R", name: "Republican", startYear: 2025 };
  const html = await renderProfile(
    { party: null, partyHistory: [first, second] },
    inThe119th,
  );
  expect(textOf(html)).toContain("Democrat From 2025 Republican From 2025");
  expect(textOf(html)).toContain(sameYear);

  const later = { ...second, startYear: 2026 };
  const settled = await renderProfile(
    { partyHistory: [first, later] },
    inThe119th,
  );
  expect(textOf(settled)).not.toContain(sameYear);
});

test.each([
  ["named", [], ""],
  ["named", ["current", "current"], ""],
  [
    "named",
    ["current", "update-waiting"],
    "The details of 1 member named here are from the last full load, because an update is waiting.",
  ],
  [
    "counted",
    ["update-waiting", "update-waiting"],
    "The details of 2 members counted here are from their last full load, because updates are waiting.",
  ],
  [
    "named",
    ["not-loaded"],
    "This site has not yet loaded the details of 1 member named here.",
  ],
  [
    "counted",
    ["not-loaded", "update-waiting", "not-loaded"],
    "This site has not yet loaded the details of 2 members counted here. The details of 1 member counted here are from the last full load, because an update is waiting.",
  ],
])(
  "members %s on a bill's page with the details %j",
  async (how, states, expected) => {
    const members = states.map((detailState) => ({ detailState }));
    expect(textOf(await render(MemberDetailNote, { how, members }))).toBe(
      expected,
    );
  },
);

const notLoadedNote = (how: string, count: string) =>
  `This site has not yet loaded the details of ${count} ${how} here.`;
const waitingNote = (how: string) =>
  `The details of 1 member ${how} here are from the last full load, because an update is waiting.`;

test.each([
  ["none is waiting", ["current"], ["current"], "", ""],
  [
    "both numbers are the same",
    ["not-loaded", "update-waiting", "current"],
    ["not-loaded", "update-waiting"],
    `${notLoadedNote("named", "1 member")} ${waitingNote("named")}`,
    "",
  ],
  [
    "only the number not loaded differs",
    ["not-loaded", "not-loaded", "update-waiting"],
    ["not-loaded", "update-waiting"],
    `${notLoadedNote("named", "2 members")} ${waitingNote("named")}`,
    `${notLoadedNote("counted", "1 member")} ${waitingNote("counted")}`,
  ],
  [
    "only the number with an update waiting differs",
    ["not-loaded", "update-waiting"],
    ["not-loaded"],
    `${notLoadedNote("named", "1 member")} ${waitingNote("named")}`,
    notLoadedNote("counted", "1 member"),
  ],
  [
    "only a member who withdrew is waiting",
    ["update-waiting", "current"],
    ["current"],
    waitingNote("named"),
    "",
  ],
])(
  "the note under the party split when %s",
  async (_, named, counted, above, below) => {
    const withState = (detailState: string) => ({ detailState });
    const members = named.map(withState);
    expect(
      textOf(await render(MemberDetailNote, { how: "named", members })),
    ).toBe(above);
    const under = await render(MemberDetailNote, {
      how: "counted",
      members: counted.map(withState),
      unlessSameAs: members,
    });
    expect(textOf(under)).toBe(below);
  },
);

const homeDays = Array.from({ length: 30 }, (_, index) => ({
  date: new Date(Date.UTC(2026, 10, 16 + index)).toISOString().slice(0, 10),
  house: 0,
  senate: 0,
}));

const homeCards = [
  "moved",
  "introduced",
  "passed",
  "law",
  "failed",
  "votes",
  "voting",
].map((key, index) => ({
  key,
  total: index,
  byCongress: [{ congress: 119, total: index }],
  previous: 1000 * index,
  days: homeDays,
  trend: homeDays.map(() => 0),
}));

/** The card on members voting, with a share for the days given by their place in the window. */
const votingCard = (
  shares: Record<number, [number | null, number | null]>,
  total: number | null = 95,
) => ({
  key: "voting",
  total,
  byCongress: [{ congress: 119, total: 61 }],
  previous: total === null ? 94 : null,
  days: homeDays.map(({ date }, index) => {
    const [house = null, senate = null] = shares[index] ?? [];
    return { date, house, senate };
  }),
  trend: homeDays.map((_, index) => shares[index]?.find(Boolean) ?? null),
});

function renderActivity(changes: Record<string, unknown> = {}) {
  return render(HomeActivity, {
    congress: 119,
    counted: [119],
    now: inThe119th,
    show: "moved",
    hasRecords: true,
    behind: [],
    window: { from: "2026-11-16", to: "2026-12-15" },
    cards: homeCards,
    loading: { notLoaded: 0, undated: 0, awaitingUpdate: 0 },
    ...changes,
  });
}

test("each real card is a link with its total and the one before, and only the chosen one is marked", async () => {
  const html = await renderActivity({ show: "passed" });
  expect(linksIn(html).slice(0, 7)).toEqual([
    {
      href: "/?show=moved#activity",
      current: undefined,
      text: "Bills with an action 0 0 in the 30 days before",
    },
    {
      href: "/?show=introduced#activity",
      current: undefined,
      text: "Introduced 1 1,000 in the 30 days before",
    },
    {
      href: "/?show=passed#activity",
      current: "true",
      text: "Passed a chamber 2 2,000 in the 30 days before",
    },
    {
      href: "/?show=law#activity",
      current: undefined,
      text: "Became law 3 3,000 in the 30 days before",
    },
    {
      href: "/?show=failed#activity",
      current: undefined,
      text: "Failed a vote 4 4,000 in the 30 days before",
    },
    {
      href: "/?show=votes#activity",
      current: undefined,
      text: "Roll-call votes 5 5,000 in the 30 days before",
    },
    {
      href: "/?show=voting#activity",
      current: undefined,
      text: "Members voting 6% 6000% in the 30 days before",
    },
  ]);
  expect(textOf(html)).toMatch(
    /^Last 30 days in Congress · November 16 to December 15, 2026 2 bills passed a chamber /,
  );
});

test("the card without data says so, with no figure, link, or line", async () => {
  const html = await renderActivity();
  const cards = [...html.matchAll(/<li[^>]*>\s*<div[\s\S]*?<\/li>/g)].map(
    ([card]) => card,
  );
  expect(cards.map(textOf)).toEqual(["Days in session Not built yet"]);
  expect(cards.join()).not.toMatch(/<(a|svg)\b/);
});

test("the cards keep a Congress that the address names", async () => {
  const html = await renderActivity({ named: true });
  expect(linksIn(html)[1]?.href).toBe(
    "/?show=introduced&congress=119#activity",
  );
});

describe("on January 10, 2027, a week into the 120th Congress", () => {
  const listLinks = (html: string) =>
    linksIn(html).filter(({ href }) => href?.startsWith("/bills"));
  const listOf = (congress: number) =>
    `/bills?congress=${congress}&event=moved&from=2026-12-12&to=2027-01-10#list`;
  const january = {
    congress: 120,
    now: new Date("2027-01-10T12:00:00Z"),
    window: { from: "2026-12-12", to: "2027-01-10" },
  };
  const cardsWith = (...totals: [number, number][]) =>
    homeCards.map((card) => ({
      ...card,
      total: totals.reduce((sum, [, total]) => sum + total, 0),
      byCongress: totals.map(([congress, total]) => ({ congress, total })),
    }));

  test("the default page says that it counts two Congresses, and links to a list for each", async () => {
    const html = await renderActivity({
      ...january,
      counted: [119, 120],
      cards: cardsWith([119, 1150], [120, 48]),
    });
    const text = textOf(html);
    expect(text).toMatch(
      /^Last 30 days in Congress · December 12, 2026 to January 10, 2027 1,198 bills moved The cards count bills and votes from two Congresses: the 119th ended and the 120th began on January 3, 2027\. /,
    );
    expect(text).not.toContain("The cards compare");
    expect(listLinks(html)).toEqual([
      {
        href: listOf(119),
        current: undefined,
        text: "List 1,150 bills from the 119th Congress",
      },
      {
        href: listOf(120),
        current: undefined,
        text: "List 48 bills from the 120th Congress",
      },
    ]);
  });

  test("a Congress with nothing to list has its link too", async () => {
    const html = await renderActivity({
      ...january,
      counted: [119, 120],
      cards: cardsWith([119, 7], [120, 0]),
    });
    expect(listLinks(html).map(({ href, text }) => [href, text])).toEqual([
      [listOf(119), "List 7 bills from the 119th Congress"],
      [listOf(120), "List 0 bills from the 120th Congress"],
    ]);
  });

  test("a Congress that the address names is counted alone, with the note on when it began", async () => {
    const html = await renderActivity({
      ...january,
      counted: [120],
      named: true,
      cards: cardsWith([120, 48]),
    });
    expect(textOf(html)).toMatch(
      /^Last 30 days in the 120th Congress · December 12, 2026 to January 10, 2027 48 bills moved The 120th Congress began on January 3, 2027\. The cards compare these 30 days with the 30 days before them, and the Congress existed on none of those\. /,
    );
    expect(textOf(html)).not.toContain("two Congresses");
    expect(listLinks(html)).toEqual([
      {
        href: listOf(120),
        current: undefined,
        text: "List the bills in this chart",
      },
    ]);
  });
});

const emptyChart =
  "This site has no bill to count here on any of these 30 days.";

test("a chart with a bill on one day is not called empty", async () => {
  const cards = homeCards.map((card) => ({
    ...card,
    days: homeDays.with(3, { date: "2026-11-19", house: 0, senate: 1 }),
  }));
  expect(textOf(await renderActivity({ cards }))).not.toContain(emptyChart);
});

describe("the cards on votes", () => {
  const withVoting = (card: ReturnType<typeof votingCard>) => ({
    show: "voting",
    cards: homeCards.map((each) => (each.key === "voting" ? card : each)),
  });
  const largeLines = (html: string) =>
    [...html.matchAll(/<path class="(house|senate)"[^>]*\bd="([^"]*)"/g)].map(
      ([, line, d]) => [line, d],
    );
  const bills = { notLoaded: 9, undated: 9, awaitingUpdate: 9 };

  test("the number of votes has its own heading, lines, rule, and list", async () => {
    const html = await renderActivity({ show: "votes", loading: bills });
    const text = textOf(html);
    expect(text).toMatch(/2026 5 roll-call votes Bills with an action /);
    expect(text).toContain("House votes Senate votes Every day in numbers");
    expect(text).toContain(
      "This site has no roll-call vote to count here on any of these 30 days.",
    );
    expect(text).toContain("List the votes in this chart");
    expect(text).toContain(
      "Each roll-call vote counts once, on the day it was held.",
    );
    // The notes on bills say nothing about votes.
    expect(text).not.toMatch(/still loading|update waiting|not filled in/);
    expect(linksIn(html)).toContainEqual(
      expect.objectContaining({
        href: "/votes?congress=119&from=2026-11-16&to=2026-12-15#list",
      }),
    );
  });

  test("the share runs from 0% to 100%, with a gap for days without votes and a dot for one alone", async () => {
    const html = await renderActivity({
      ...withVoting(
        votingCard({
          0: [100, null],
          1: [50, null],
          3: [75, null],
          4: [null, 80],
        }),
      ),
      loading: bills,
    });
    const text = textOf(html);
    expect(text).toMatch(/2026 95% of possible votes cast Bills/);
    expect(text).toContain("Members voting 95% No votes in the 30 days before");
    expect(text).toContain("0% 25% 50% 75% 100% Nov");
    expect(largeLines(html)).toEqual([
      ["house", "M0 0L3.45 50M10.34 25"],
      ["senate", "M13.79 20"],
    ]);
    const dots = [
      ...html.matchAll(/<circle class="(\w+)"[^>]*cx="([^"]*)" cy="([^"]*)"/g),
    ];
    expect(dots.map(([, line, , cy]) => [line, cy])).toEqual([
      ["house", "25%"],
      ["senate", "20%"],
    ]);
    expect(text).toContain(
      "November 16, 2026 100% no votes November 17, 2026 50% no votes November 18, 2026 no votes no votes",
    );
    expect(text).toContain(
      "Of all the votes members could have cast in roll-call votes in these days, the share in which they voted yes, no, or present.",
    );
    expect(text).toContain("List all roll-call votes in these days");
    expect(text).not.toMatch(/still loading|update waiting|not filled in/);
    expect(html).not.toMatch(/\sstyle=/);
  });

  test("without a vote there is no percentage", async () => {
    const html = await renderActivity(withVoting(votingCard({}, null)));
    const text = textOf(html);
    expect(text).toMatch(/2026 No votes in these 30 days Bills/);
    expect(text).toContain("Members voting No votes 94% in the 30 days before");
    expect(text).toContain(
      "This site has no vote to count here on any of these 30 days.",
    );
    expect(text).not.toMatch(/ 0% (?!25%)/);
    // Neither line has a point.
    expect(largeLines(html)).toEqual([]);
    expect(html).not.toContain("<circle");
  });

  test.each(["votes", "voting"])(
    "%s says when a chamber's votes may be behind, and a card on bills does not",
    async (show) => {
      const house = { chamber: "house", since: null };
      // The footer says since when.
      const senate = { chamber: "senate", since: inThe119th };
      const notes = async (changes: Record<string, unknown>) =>
        textOf(await renderActivity({ show, ...changes })).match(
          /\w+ votes may be behind\.|1 \w+ vote could not be loaded\./g,
        );
      expect(await notes({ behind: [house, senate] })).toEqual([
        "House votes may be behind.",
        "Senate votes may be behind.",
      ]);
      expect(await notes({ behind: [house] })).toEqual([
        "House votes may be behind.",
      ]);
      expect(await notes({ behind: [senate] })).toEqual([
        "Senate votes may be behind.",
      ]);
      const incomplete = { chamber: "senate", pending: 1, rejected: 0 };
      expect(await notes({ behind: [house, incomplete] })).toEqual([
        "House votes may be behind.",
        "1 Senate vote could not be loaded.",
      ]);
      expect(await notes({})).toBeNull();
      expect(await notes({ show: "law", behind: [house, senate] })).toBeNull();
    },
  );
});

test("the chart draws an empty window as two lines at zero, and lists all 30 days", async () => {
  const html = await renderActivity();
  expect(html).toMatch(
    /role="img" aria-label="[^"]* Both lines are at zero on every day\."/,
  );
  expect(textOf(html)).toContain(emptyChart);
  // The seven small lines, then the two large ones. The cards' icons are paths too.
  const drawn: string[] = Object.values(icons);
  const paths = [...html.matchAll(/<path[^>]*\bd="([^"]*)"/g)]
    .map(([, d = ""]) => d)
    .filter((d) => !drawn.includes(d));
  expect(paths).toHaveLength(9);
  for (const path of paths) {
    expect(path.match(/ 100(?=L|$)/g)).toHaveLength(30);
  }
  expect(html.match(/<th scope="row"/g)).toHaveLength(30);
  expect(html).not.toMatch(/\sstyle=/);
});

test("a Congress without bills has a heading and one sentence, with no cards or chart", async () => {
  const html = await renderActivity({
    congress: 120,
    counted: [120],
    now: inThe120th,
    hasRecords: false,
  });
  expect(textOf(html)).toBe(
    "Last 30 days in the 120th Congress · November 16 to December 15, 2026 The 120th Congress began on January 3, 2027, and this site has no records from it yet.",
  );
  expect(html).not.toMatch(/<(a|ul|svg)\b/);
});

test("the trackers of a Congress without bills count none, and neither do orders before they are loaded", async () => {
  const html = await render(Trackers, {
    congress: 120,
    courts: noCourts,
    counts: [],
    orders: null,
    unnamed: 0,
    gaps: noGaps,
  });
  expect(textOf(html)).toBe(
    "Trackers Executive orders This site has none from the current term yet. Supreme Court opinions No number to show for the current term yet. Top jobs unfilled Not built yet. Posts vacant or held by an acting official.",
  );
  expect(html).not.toMatch(/<a\b/);
});

test("the trackers say which bills they leave out and which may be behind", async () => {
  const html = await render(Trackers, {
    courts: noCourts,
    orders: null,
    unnamed: 0,
    gaps: noGaps,
    congress: 119,
    counts: [
      { stage: "in-committee", count: 1500, awaitingUpdate: 3 },
      { stage: "law", count: 4, awaitingUpdate: 0 },
      { stage: "not-loaded", count: 2, awaitingUpdate: 0 },
      { stage: "passed-senate", count: 6, awaitingUpdate: 2 },
      { stage: "veto-overridden", count: 1, awaitingUpdate: 0 },
    ],
  });
  expect(linksIn(html)).toEqual([
    {
      href: "/bills?congress=119&stage=became-law#list",
      current: undefined,
      text: "5 New laws Became law, including over a veto",
    },
    {
      href: "/bills?congress=119&stage=passed-one-chamber#list",
      current: undefined,
      text: "6 Halfway there Passed one chamber, waiting on the other",
    },
    {
      href: "/bills?congress=119&stage=not-loaded#list",
      current: undefined,
      text: "2 bills still loading",
    },
  ]);
  const text = textOf(html);
  expect(text).toContain("“New laws” and “Halfway there” cover the 119th");
  // Only of the bills the two trackers count.
  expect(text).toContain(
    "2 of the bills and resolutions counted here have an update waiting, so their stage is as of their last full load.",
  );
});

describe("the trackers once the Congress has ended", () => {
  const died = { stage: "died", count: 1500, awaitingUpdate: 0 };
  const house = { stage: "passed-house", count: 1, awaitingUpdate: 1 };
  const senate = { stage: "passed-senate", count: 1200, awaitingUpdate: 1200 };
  const houseLink = {
    href: "/bills?congress=119&stage=passed-house#list",
    text: "1 is still listed as “Passed the House”",
  };
  const senateLink = {
    href: "/bills?congress=119&stage=passed-senate#list",
    text: "1,200 are still listed as “Passed the Senate”",
  };
  const kept =
    "Bills with an update waiting keep their stage until the update is loaded, so";

  test.each([
    ["none kept its stage", [], [], null],
    ["one kept it", [house], [houseLink], `${kept} ${houseLink.text}`],
    [
      "some kept each of the two",
      [house, senate],
      [houseLink, senateLink],
      `${kept} ${houseLink.text} and ${senateLink.text}`,
    ],
  ])("when %s", async (_, waiting, links, sentence) => {
    const html = await render(Trackers, {
      courts: noCourts,
      orders: null,
      unnamed: 0,
      gaps: noGaps,
      congress: 119,
      counts: [died, ...waiting],
    });
    const text = textOf(html);
    expect(text).toContain("1,500 Unfinished when it ended");
    expect(text).not.toContain("Halfway there");
    if (sentence) expect(text).toContain(sentence);
    else expect(text).not.toContain("keep their stage");
    expect(
      linksIn(html)
        .filter(({ href }) => href?.includes("stage=passed-"))
        .map(({ href, text }) => ({ href, text })),
    ).toEqual(links);
  });
});

const homeBill = {
  congress: 119,
  type: "hconres",
  number: 5,
  title: "A <b>title</b>",
  latestActionDate: "2025-06-05",
  displayStage: "passed-house",
  pending: true,
  date: "2025-06-04",
};

test("the Congress column gives each bill's number, title, stage, and the day of the stage", async () => {
  const props = { congress: 119, now: inThe119th, hasBills: true };
  const html = await render(CongressColumn, {
    ...props,
    laws: [
      {
        ...homeBill,
        displayStage: "law",
        type: "hr",
        date: null,
        pending: false,
      },
    ],
    halfway: [homeBill],
  });
  expect(stepsIn(html).map(({ text }) => text)).toEqual([
    "H.R. 5 A &lt;b&gt;title&lt;/b&gt; Became law",
    "H.Con.Res. 5 A &lt;b&gt;title&lt;/b&gt; Agreed to by the House June 4, 2025 as of the last full load",
  ]);
  const none = await render(CongressColumn, {
    ...props,
    laws: [],
    halfway: [],
  });
  expect(textOf(none)).toBe(
    "Congress makes the laws No bill loaded so far has become law or is waiting on the second chamber. Bills by topic Bills by party How the parties voted How each member voted All bills",
  );
  for (const column of [html, none]) {
    expect(
      linksIn(column)
        .slice(-5)
        .map(({ text, href }) => [text, href]),
    ).toEqual([
      ["Bills by topic", "/topics?congress=119"],
      ["Bills by party", "/bills/parties?congress=119"],
      ["How the parties voted", "/votes/parties?congress=119"],
      ["How each member voted", "/votes/members?congress=119"],
      ["All bills", "/bills?congress=119"],
    ]);
  }
});

test.each([
  [
    120,
    inThe120th,
    "The 120th Congress began on January 3, 2027, and this site has no bills from it yet.",
  ],
  [
    119,
    inThe120th,
    "This site has no bills from the 119th Congress, which ended on January 3, 2027.",
  ],
])(
  "without a bill of the %sth Congress the Congress column speaks of bills only, because votes may be loaded",
  async (congress, now, sentence) => {
    const html = await render(CongressColumn, {
      congress,
      now,
      hasBills: false,
      laws: [],
      halfway: [],
    });
    expect(textOf(html)).toContain(sentence);
    expect(textOf(html)).not.toContain("no records");
    expect(
      linksIn(html)
        .slice(-2)
        .map(({ href }) => href),
    ).toEqual([
      `/votes/members?congress=${congress}`,
      `/bills?congress=${congress}`,
    ]);
  },
);

function renderSeats(changes: Record<string, unknown> = {}) {
  const independent = { letter: "I", name: "Independent" };
  const republican = { letter: "R", name: "Republican" };
  const seated = [
    { ...houseMember, party: republican },
    { ...houseMember, party: null },
    { ...houseMember, party: republican },
    { ...houseMember, party: independent },
    houseMember,
    leftTheHouse,
  ].map((member, index) => ({ ...member, bioguideId: `X00000${index}` }));
  return render(SeatCharts, {
    congress: 119,
    now: inThe119th,
    byChamber: { house: seated, senate: [] },
    loading: allLoaded,
    ...changes,
  });
}

test("the seats have one mark for each member, by party name with an unknown party last", async () => {
  const html = await renderSeats();
  const dots = [...html.matchAll(/<circle([^>]*)>/g)].map(
    ([, attributes = ""]) => ({
      party: /\bclass="([^"]*)"/.exec(attributes)?.[1],
      x: Number(/\bcx="([^"]*)"/.exec(attributes)?.[1]),
    }),
  );
  expect(dots.map(({ party }) => party)).toEqual([
    "democrat",
    undefined,
    "republican",
    "republican",
    "unknown",
  ]);
  const places = dots.map(({ x }) => x);
  expect(places).toEqual(places.toSorted((a, b) => a - b));
  expect(html).toContain(
    'aria-label="House members by party: 1 Democrat, 1 Independent, 2 Republicans, 1 whose party is not known."',
  );
  expect(textOf(html)).toBe(
    "House 5 members 1 Democrat 1 Independent 2 Republicans 1 whose party is not known Senate This site has no record of anyone serving in the Senate now.",
  );
  expect(linksIn(html)[0]?.href).toBe(
    "/members?congress=119&chamber=house#list",
  );
});

test("the seats say when members may be missing, as the members list does", async () => {
  const text = textOf(
    await renderSeats({ loading: { notLoaded: 2, updatesWithoutTerm: 0 } }),
  );
  expect(text).toContain("5 members loaded so far");
  expect(text).toContain(
    "This site has not yet loaded the details of 2 members. The figures leave those members out, so they may not show a whole chamber.",
  );
});

test("after the Congress the seats count everyone who served, and say so", async () => {
  const text = textOf(await renderSeats({ now: inThe120th }));
  expect(text).toContain("6 members");
  expect(text).toContain(
    "Everyone who served in the House during the 119th Congress, which can be more people than the House has seats.",
  );
});

test("a part that is not built says so and lists what it will show", async () => {
  const panel = await render(NotBuilt, { holds: ["Cases", "Decisions"] });
  expect(textOf(panel)).toBe(
    "This part of the site is not built yet. It will show: Cases Decisions",
  );
  // The heading above it is the page's own.
  expect(panel).not.toMatch(/<h\d/);
});

test("the layout has nothing that asks for the system's theme", async () => {
  const html = await render(Base, {
    title: "A title",
    lastUpdated: undefined,
    sources: [],
  });
  expect(html).not.toMatch(/prefers-color-scheme|matchMedia/);
  expect(html).not.toContain("data-theme=");
});

test("the policy allows the one inline script the layout renders", async () => {
  const html = await render(Base, {
    title: "A title",
    lastUpdated: undefined,
    sources: [],
  });
  const inline = [
    ...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g),
  ].map(([, script = ""]) => script);
  expect(inline).toHaveLength(1);
  const hash = createHash("sha256")
    .update(inline[0] ?? "")
    .digest("base64");
  expect(securityHeaders["content-security-policy"]).toContain(
    `script-src 'self' 'sha256-${hash}' https://static.cloudflareinsights.com;`,
  );
});

test("the search field keeps the Congress the reader chose, if the site covers it", async () => {
  const hidden = '<input type="hidden" name="congress" value="119"';
  const form = await render(SearchForm, {}, "/bills?congress=119&stage=law");
  expect(form).toContain(hidden);
  for (const address of ["/bills", "/bills?congress=118", "/?congress=%22x"]) {
    expect(await render(SearchForm, {}, address)).not.toContain("hidden");
  }
});

const foundBill = {
  congress: 119,
  type: "hr",
  number: 1,
  title: "A test bill",
  latestActionDate: "2025-06-01",
  displayStage: "in-committee",
  pending: false,
};

function renderResults(
  now: Date,
  changes: Record<string, unknown> = {},
  query = "test",
) {
  return render(SearchResults, {
    query,
    congress: 119,
    now,
    results: {
      bill: null,
      bills: [],
      billTotal: 0,
      members: [],
      memberTotal: 0,
      ...changes,
    },
  });
}

test("a search without results says so and what can be searched", async () => {
  const html = await renderResults(inThe119th);
  expect(textOf(html)).toBe(
    "Nothing matched this search. You can search the bills and resolutions of the 119th Congress by number or title, and the members this site has loaded, from any Congress it covers, by name. You can also search for a topic, such as “Taxes”.",
  );
  expect(html).not.toMatch(/<h2\b/);
});

test("the results come in order, each group with its count, and say when there are more", async () => {
  const html = await renderResults(inThe119th, {
    bills: [foundBill],
    billTotal: 1234,
    members: [{ ...houseMember, updateWaiting: true, congress: 119 }],
    memberTotal: 1,
  });
  const headings = [...html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/g)].map(
    ([, content = ""]) => textOf(content),
  );
  expect(headings).toEqual([
    "Bills and resolutions with a matching title (1,234)",
    "Members with a matching name (1)",
  ]);
  expect(linksIn(html).map(({ href }) => href)).toEqual([
    "/bills/119/hr/1",
    "/members/X000001",
  ]);
  const text = textOf(html);
  expect(text.match(/This page shows the first/g)).toHaveLength(1);
  expect(text).toContain("This page shows the first 1 of 1,234.");
  expect(text).toContain("The details of 1 member listed here are from");
  expect(text).not.toContain("Nothing matched");
});

test("the results say when only the first 8 words were used, and not for a named bill", async () => {
  const sentence = "This search used only the first 8 words.";
  const nine = "a b c d e f g h i";
  const textFor = async (changes: Record<string, unknown>, query: string) =>
    textOf(await renderResults(inThe119th, changes, query));
  expect(await textFor({}, nine)).toContain(sentence);
  expect(await textFor({}, "a b c d e f g h")).not.toContain(sentence);
  const named = "h . . . . . . . . r 1";
  expect(await textFor({ bill: foundBill }, named)).not.toContain(sentence);
});

test("a list of bills gives its order only when it has several", async () => {
  const textFor = async (items: unknown[]) =>
    textOf(
      await render(BillRows, {
        bills: { items, total: items.length, page: 1, pages: 1 },
        label: "Bills",
        hrefOf: () => "/",
      }),
    );
  const order = "The newest action comes first.";
  const titles = "Titles are the ones on Congress.gov.";
  const one = await textFor([foundBill]);
  expect(one).not.toContain(order);
  expect(one).toContain(titles);
  expect(await textFor([foundBill, { ...foundBill, number: 2 }])).toContain(
    `${order} ${titles}`,
  );
});

test("a named bill is one row, with no other group", async () => {
  const html = await renderResults(inThe119th, { bill: foundBill });
  expect(html.match(/<h2\b/g)).toHaveLength(1);
  expect(html.match(/<li\b/g)).toHaveLength(1);
  const text = textOf(html);
  expect(text).toContain("Bill or resolution with this number (1)");
  expect(text).not.toMatch(/matching|matched/);
});

test("a member found is marked as having left, or dated when the seat is from an earlier Congress", async () => {
  const found = {
    members: [
      { ...houseMember, congress: 119 },
      { ...leftTheHouse, congress: 119 },
    ],
    memberTotal: 2,
  };
  const during = textOf(await renderResults(inThe119th, found));
  expect(during.match(/ No longer serving(?!”)/g)).toHaveLength(1);
  expect(during).toContain("1 member listed here no longer holds the seat");
  expect(during).not.toContain("As of the");
  const after = textOf(await renderResults(inThe120th, found));
  expect(after.match(/As of the 119th Congress/g)).toHaveLength(2);
  expect(after).not.toContain("No longer serving");
});

const voteRow = {
  congress: 119,
  chamber: "house",
  session: 2,
  number: 74,
  votedOn: "2026-02-24",
  question: "On Passage",
  kind: "passage",
  outcome: "passed",
  resultText: "Passed",
  requirement: null,
  tieBreakerBy: null,
  tieBreakerCast: null,
  bill: { congress: 119, type: "hr", number: 5, title: "A title" },
  amendment: null,
  subject: null,
  yeas: 3,
  nays: 1,
  present: 0,
  notVoting: 0,
};

const votesOf = (votes: object[]) =>
  render(VoteRows, { votes, label: "Votes" });

test("a vote's row links its headline and its stored bill, and draws yes against no", async () => {
  const html = await votesOf([voteRow]);
  expect(textOf(html)).toBe(
    "February 24, 2026 House The House passed H.R. 5 H.R. 5 A title Passed Vote to pass 3 yes, 1 no",
  );
  expect(linksIn(html).map(({ href }) => href)).toEqual([
    "/votes/119/house/2/74",
    "/bills/119/hr/5",
  ]);
  const widths = [...html.matchAll(/<rect[^>]* width="([\d.]+)%"/g)];
  expect(widths.map(([, width]) => width)).toEqual(["100", "75"]);
  expect(html).not.toContain("style=");
  // No party has a part in a row.
  expect(html).not.toMatch(/democrat|republican/i);
});

test("a row of a House vote on an amendment names it before the bill", async () => {
  const html = await votesOf([
    {
      ...voteRow,
      kind: "amendment",
      question: "On Agreeing to the Amendment",
      amendment: "H.Amdt. 87",
    },
    // The Senate's title says which amendment it was.
    {
      ...voteRow,
      chamber: "senate",
      kind: "amendment",
      question: "On the Amendment",
      amendment: "S.Amdt. 9",
      subject: "Test Amdt. No. 9",
    },
  ]);
  expect(stepsIn(html).map(({ text }) => text)).toEqual([
    "February 24, 2026 House On Agreeing to the Amendment H.Amdt. 87, H.R. 5 A title Passed Amendment 3 yes, 1 no",
    "February 24, 2026 Senate On the Amendment H.R. 5 Test Amdt. No. 9 Passed Amendment 3 yes, 1 no",
  ]);
});

test("the list says whose titles its rows show", async () => {
  const listing = async (votes: object[]) =>
    textOf(
      await render(VotesListing, {
        list: { congress: 119 },
        votes: { items: votes, total: votes.length, page: 1, pages: 1 },
        kindCounts: [{ kind: "passage", count: votes.length }],
        hasVotes: true,
        memberName: null,
      }),
    );
  expect(await listing([voteRow])).toContain(
    "Votes Titles of bills are the ones on Congress.gov. February",
  );
  expect(
    await listing([
      {
        ...voteRow,
        chamber: "senate",
        kind: "nomination",
        bill: null,
        subject: "Test",
      },
    ]),
  ).toContain(
    "Votes The text under a Senate vote is the Senate&#39;s own title for it. February",
  );
  expect(await listing([{ ...voteRow, bill: null }])).toContain(
    "Votes February",
  );
});

test("a row names a bill that is not stored without a link", async () => {
  const html = await votesOf([
    { ...voteRow, bill: { ...voteRow.bill, title: null } },
  ]);
  expect(textOf(html)).toContain("On Passage H.R. 5 Passed");
  expect(linksIn(html)).toHaveLength(1);
});

test("a row of an election or an attendance call has no yes and no", async () => {
  const none = { bill: null, outcome: null, yeas: 0, nays: 0 };
  const html = await votesOf([
    {
      ...voteRow,
      ...none,
      kind: "election",
      question: "Election of the Speaker",
      resultText: "Johnson (LA)",
    },
    {
      ...voteRow,
      ...none,
      kind: "quorum",
      question: "Call of the House",
      present: 406,
    },
  ]);
  expect(stepsIn(html).map(({ text }) => text)).toEqual([
    "February 24, 2026 House Election of the Speaker Johnson (LA) Election",
    "February 24, 2026 House Call of the House Attendance call 406 present",
  ]);
  expect(html).not.toContain("<svg");
});

test("a row with equal totals says who broke the tie", async () => {
  const html = await votesOf([
    {
      ...voteRow,
      yeas: 50,
      nays: 50,
      tieBreakerBy: "Vice President of the United States",
      tieBreakerCast: "Yea",
    },
  ]);
  expect(textOf(html)).toMatch(
    /50 yes, 50 no The Vice President of the United States broke the tie, voting Yea\.$/,
  );
});

const castRow = (cast: string, castText: string) => ({
  ...voteRow,
  memberCast: { cast, castText },
});

test("a row in the list of one member's votes also says what the member cast", async () => {
  const html = await votesOf([
    castRow("yea", "Aye"),
    castRow("not-voting", "Not Voting"),
    castRow("other", "Emmer"),
    { ...voteRow, memberCast: null },
  ]);
  const result = "Passed Vote to pass 3 yes, 1 no";
  expect(stepsIn(html).map(({ text }) => text.split("A title ")[1])).toEqual([
    `${result} Voted yes`,
    `${result} Did not vote`,
    `${result} Voted for Emmer`,
    result,
  ]);
});

test("on a member's page a row has the member's cast in place of the result", async () => {
  const html = await render(VoteRows, {
    votes: [castRow("nay", "No")],
    label: "Votes",
    show: "cast",
  });
  expect(textOf(html)).toBe(
    "February 24, 2026 House The House passed H.R. 5 H.R. 5 A title Voted no",
  );
  expect(html).not.toContain("<svg");
});

test("on a bill's page a row does not repeat the bill, and tells amendments apart", async () => {
  const html = await render(VoteRows, {
    votes: [
      voteRow,
      { ...voteRow, chamber: "senate", subject: "H.R. 5, As Amended" },
      {
        ...voteRow,
        kind: "amendment",
        question: "On Agreeing to the Amendment",
        amendment: "H.Amdt. 87",
      },
    ],
    label: "Votes",
    onBillPage: true,
  });
  expect(stepsIn(html).map(({ text }) => text)).toEqual([
    "February 24, 2026 House The House passed H.R. 5 Passed Vote to pass 3 yes, 1 no",
    "February 24, 2026 Senate The Senate passed H.R. 5 H.R. 5, As Amended Passed Vote to pass 3 yes, 1 no",
    "February 24, 2026 House On Agreeing to the Amendment H.Amdt. 87 Passed Amendment 3 yes, 1 no",
  ]);
  expect(linksIn(html).every(({ href }) => href?.startsWith("/votes/"))).toBe(
    true,
  );
});

test("a member's page gives the three numbers, the newest votes, and a link to the rest", async () => {
  const html = await renderProfile({}, inThe119th, {
    votes: {
      ...noVotes,
      total: 1200,
      notVoting: 34,
      chambers: ["house"],
      items: [castRow("nay", "Nay"), castRow("present", "Present")],
    },
  });
  const text = textOf(html);
  expect(text).toContain(
    "Votes Roll-call votes that list this member 1,200 Voted 1,166 Did not vote 34 These numbers are for the 119th Congress.",
  );
  expect(text).toContain(
    `The 2 newest of these votes, each with how ${houseMember.name} voted. Titles of bills are the ones on Congress.gov.`,
  );
  expect(text).not.toMatch(/%|percent/);
  expect(linksIn(html)).toContainEqual(
    expect.objectContaining({
      href: `/votes?congress=119&member=${houseMember.bioguideId}`,
      text: `All of ${houseMember.name}'s votes`,
    }),
  );
});

test("a member in no stored vote gets one line and no numbers", async () => {
  const html = await renderProfile({}, inThe119th);
  expect(textOf(html)).toContain(
    `Votes This site has no roll-call votes recorded for ${houseMember.name} in the 119th Congress. Sponsored bills`,
  );
  expect(html).not.toContain("/votes?");
});

test("a member in no vote of a new Congress gets a link to those of the one before", async () => {
  const html = await renderProfile({}, inThe120th, {
    votes: { ...noVotes, congress: 120, earlier: 119 },
  });
  const link = `See ${houseMember.name}'s votes in the 119th Congress`;
  expect(textOf(html)).toContain(
    `This site has no roll-call votes recorded for ${houseMember.name} in the 120th Congress. ${link}`,
  );
  expect(linksIn(html)).toContainEqual(
    expect.objectContaining({
      href: `/votes?congress=119&member=${houseMember.bioguideId}`,
      text: link,
    }),
  );
});

test.each([
  ["Delegate", 119, true],
  ["Resident Commissioner", 119, true],
  ["Representative", 119, false],
  // An earlier term says nothing about the votes shown.
  ["Delegate", 118, false],
])(
  "under the votes of a %s of Congress %i, the note on fewer votes is shown: %s",
  async (title, congress, isShown) => {
    const [term] = profile.terms;
    const terms = [
      { ...term, congress, title },
      ...(congress === 119 ? [] : [term]),
    ];
    const html = await renderProfile({ terms }, inThe119th, {
      votes: {
        ...noVotes,
        total: 85,
        chambers: ["house"],
        items: [castRow("yea", "Aye")],
      },
    });
    expect(
      textOf(html).includes(
        "Delegates and the Resident Commissioner may vote on some questions only, such as amendments, so the House's record lists them in fewer votes.",
      ),
    ).toBe(isShown);
  },
);

describe("the votes on a bill's page", () => {
  const recorded = "Votes in which each member's position was recorded.";
  const which = "Showing the votes to pass it and the most recent others.";
  const votesOn = (
    count: number,
    hasHistory = false,
    behind: Record<string, unknown>[] = [],
  ) =>
    render(BillVotes, {
      bill: { congress: 119, type: "hr", number: 5 },
      votes: Array.from({ length: count }, (_, index) => ({
        ...voteRow,
        number: index + 1,
        kind: index === 0 ? "passage" : "procedural",
      })),
      hasHistory,
      behind,
    });

  test("without any, only what may be missing is said", async () => {
    const house = { chamber: "house", since: null };
    // The footer says since when.
    const senate = { chamber: "senate", since: inThe119th };
    const html = await votesOn(0, true, [house, senate]);
    expect(textOf(html)).toBe(
      "Roll-call votes This site has no roll-call votes on H.R. 5. House votes may be behind. Senate votes may be behind.",
    );
    expect(stepsIn(html)).toEqual([]);
    expect(textOf(await votesOn(0, true, [senate]))).toBe(
      "Roll-call votes This site has no roll-call votes on H.R. 5. Senate votes may be behind.",
    );
  });

  test("up to ten are all shown, without a link to more", async () => {
    const html = await votesOn(10);
    expect(stepsIn(html)).toHaveLength(10);
    expect(textOf(html)).toMatch(
      new RegExp(`^Roll-call votes ${recorded} February`),
    );
    expect(html).not.toContain("/votes?");
  });

  test("of more, ten are shown, with a line on which and a link to all", async () => {
    const html = await votesOn(47, true);
    const steps = stepsIn(html);
    expect(steps).toHaveLength(10);
    expect(steps[0]?.text).toContain("The House passed H.R. 5");
    expect(textOf(html)).toContain(
      `${recorded} ${which} Any voice votes are in the history below. `,
    );
    expect(linksIn(html).at(-1)).toMatchObject({
      href: "/votes?congress=119&bill=119-hr-5",
      text: "All 47 roll-call votes on H.R. 5",
    });
  });
});

const castGroup = (key: string, label: string, counts: number[]) => ({
  key,
  label,
  total: counts.reduce((sum, count) => sum + count, 0),
  parties: ["D", "R", "ID"].map((party, index) => ({
    party,
    count: counts[index],
  })),
});

test("the vote bars share one scale, and the parties of each add up to its total", async () => {
  const html = await render(VoteBar, {
    groups: [
      castGroup("yea", "Yes", [1, 3, 0]),
      castGroup("nay", "No", [1, 0, 1]),
    ],
  });
  expect(textOf(html)).toBe(
    "Yes 4 D 1 Democrat R 3 Republicans ID 0 listed as “ID” No 2 D 1 Democrat R 0 Republicans ID 1 listed as “ID”",
  );
  const segments = [
    ...html.matchAll(/<rect[^>]* x="([\d.]+)%" width="([\d.]+)%"/g),
  ].map(([, x, width]) => [Number(x), Number(width)]);
  // The last party is drawn first, and a party with nobody is not drawn.
  expect(segments).toEqual([
    [25, 75],
    [0, 25],
    [25, 25],
    [0, 25],
  ]);
  expect(html).not.toContain("style=");
});

test("bars without anybody in them are drawn without failing", async () => {
  const html = await render(VoteBar, {
    groups: [castGroup("yea", "Yes", [0, 0, 0])],
  });
  expect(html).not.toMatch(/<rect|NaN/);
});

test("the party table has every cast, a zero for nobody, and the totals", async () => {
  const html = await render(VotePartyTable, {
    groups: [
      castGroup("yea", "Yes", [1, 3, 0]),
      castGroup("nay", "No", [1, 0, 1]),
    ],
    hrefOf: (party: string, cast: string) => `?party=${party}&cast=${cast}`,
  });
  const cells = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(
    ([, row = ""]) => textOf(row),
  );
  expect(cells).toEqual([
    "Party Yes No",
    "D Democrat 1 1",
    "R Republican 3 0",
    "ID ID 0 1",
    "All 4 2",
  ]);
  // A zero has no names to lead to.
  expect(linksIn(html).map(({ href, text }) => [href, text])).toEqual([
    ["?party=D&cast=yea", "1"],
    ["?party=D&cast=nay", "1"],
    ["?party=R&cast=yea", "3"],
    ["?party=ID&cast=nay", "1"],
  ]);
});

test("the names keep the filters in every link, and link only stored members", async () => {
  const member = {
    name: "Ann One",
    party: "R",
    state: "TX",
    cast: "yea",
    castText: "Aye",
    memberId: "A000001",
  };
  const html = await render(VoteMembers, {
    vote: voteRow,
    groups: [castGroup("yea", "Yes", [1, 2, 0])],
    parties: ["D", "R"],
    states: ["OH", "TX"],
    filters: { party: "R", state: "TX", cast: undefined },
    members: [member, { ...member, name: "Bo Two", memberId: null }],
  });
  const path = "/votes/119/house/2/74";
  expect(linksIn(html)).toEqual([
    { href: `${path}?state=TX#members`, current: undefined, text: "All" },
    {
      href: `${path}?party=D&state=TX#members`,
      current: undefined,
      text: "Democrat",
    },
    {
      href: `${path}?party=R&state=TX#members`,
      current: "true",
      text: "Republican",
    },
    { href: `${path}?party=R&state=TX#members`, current: "true", text: "All" },
    {
      href: `${path}?party=R&state=TX&cast=yea#members`,
      current: undefined,
      text: "Yes",
    },
    { href: `${path}#members`, current: undefined, text: "Show all" },
    { href: "/members/A000001", current: undefined, text: "Ann One" },
  ]);
  expect(html).toContain('<input type="hidden" name="party" value="R"');
  expect(textOf(html)).toContain("Showing 2 of 3 members.");
  // Both cast an Aye, so the word is given once.
  expect(textOf(html)).toContain(
    "Yes 2 recorded as “Aye” Ann One R Texas Bo Two R Texas",
  );
});

test("a source's word that only some of a group have stands beside their names", async () => {
  const member = { party: "R", state: "TX", cast: "present", memberId: null };
  const html = await render(VoteMembers, {
    vote: voteRow,
    groups: [castGroup("present", "Present", [0, 2, 0])],
    parties: ["R"],
    states: ["TX"],
    filters: {},
    members: [
      { ...member, name: "Ann One", castText: "Present" },
      { ...member, name: "Bo Two", castText: "Present, Giving Live Pair" },
    ],
  });
  expect(textOf(html)).toContain(
    "Present 2 Ann One R Texas Bo Two R Texas · Present, Giving Live Pair",
  );
});

test("a Congress without votes gets one sentence and nothing to filter", async () => {
  const html = await render(VotesListing, {
    list: { congress: 120 },
    votes: noBills,
    kindCounts: [],
    hasVotes: false,
    memberName: null,
  });
  // The site can have its bills and members.
  expect(textOf(html)).toBe(
    "This site has no roll-call votes from the 120th Congress yet.",
  );
});

test.each([
  [[], ""],
  [
    [{ chamber: "senate", since: inThe119th }],
    " Senate votes were last loaded without a stop on December 15, 2026 at 12:00 PM UTC.",
  ],
  [[{ chamber: "house", since: null }], " House votes may be behind."],
  [
    [{ chamber: "senate", pending: 2, rejected: 0 }],
    " 2 Senate votes could not be loaded.",
  ],
  [
    [
      { chamber: "house", since: inThe119th },
      { chamber: "senate", since: null },
    ],
    " House votes were last loaded without a stop on December 15, 2026 at 12:00 PM UTC. Senate votes may be behind.",
  ],
])("with %j behind the footer adds%s", async (behind, added) => {
  const html = await render(LastUpdated, {
    at: inThe119th,
    sources: ["Senate.gov"],
    behind,
  });
  expect(textOf(html)).toBe(
    `Data last updated December 15, 2026 at 12:00 PM UTC Source: Senate.gov${added}`,
  );
});

const noCourts = {
  term: 2026,
  opinions: null,
  arguments: null,
  newest: [],
  counts: null,
  missing: [],
  updated: null,
};
const courts = {
  ...noCourts,
  opinions: 2,
  arguments: 21,
  newest: [
    {
      rNumber: 2,
      decidedOn: "2026-12-09",
      caseName: "Salazar v. Paramount",
      docketNumber: "25-459",
      judgment: { result: "reversed", entryText: "Judgment REVERSED. VIDED." },
    },
    {
      rNumber: 1,
      decidedOn: "2026-10-14",
      caseName: "FCC v. Brown",
      docketNumber: "26A476",
      judgment: { result: null, entryText: "Application granted." },
    },
  ],
};
const unread = { opinionsRejected: 1, argumentsRejected: 2 };

test("the tracker of the Supreme Court's opinions says what it counts, or gives no number", async () => {
  const tracker = (changes: object) =>
    render(Trackers, {
      congress: 119,
      counts: [],
      orders: null,
      unnamed: 0,
      gaps: noGaps,
      courts: { ...courts, ...changes },
    });
  expect(linksIn(await tracker({}))).toEqual([
    {
      href: "/courts#opinions",
      current: undefined,
      text: "2 Supreme Court opinions Opinions listed by the Court this term, which began on October 5, 2026",
    },
  ]);
  expect(textOf(await tracker({ counts: unread }))).toContain(
    "list could not be read, so the number of opinions may be up to 1 too low.",
  );
  const none = await tracker(noCourts);
  expect(linksIn(none)).toEqual([]);
  expect(textOf(none)).toContain(
    "Supreme Court opinions No number to show for the current term yet.",
  );
});

test("the Courts column has the term's figures and its newest opinions", async () => {
  const html = await render(CourtsColumn, { courts });
  expect(linksIn(html).map(({ href, text }) => [href, text])).toEqual([
    ["/courts#opinions", "Opinions listed by the Court this term"],
    ["/courts#arguments", "Arguments this term with a transcript posted"],
    ["/courts?term=2026#opinion-2026-2", "Salazar v. Paramount"],
    ["/courts?term=2026#opinion-2026-1", "FCC v. Brown"],
    ["/courts", "Courts page"],
  ]);
  const text = textOf(html);
  expect(text).toContain(
    "Salazar v. Paramount December 9, 2026 Reversed in No. 25-459 FCC v. Brown October 14, 2026 This is",
  );
  expect(text).not.toMatch(/vote|won|not built|could not be read/i);
});

test("the Courts column says what could not be read, also when that is everything", async () => {
  for (const changes of [{}, { ...noCourts }]) {
    const text = textOf(
      await render(CourtsColumn, {
        courts: { ...courts, ...changes, counts: unread },
      }),
    );
    expect(text).toContain("so the number of opinions may be up to 1 too low.");
    expect(text).toContain(
      "so the number of arguments may be up to 2 too low.",
    );
  }
});

test("without the term, the Courts column says why and has no zero", async () => {
  const text = textOf(await render(CourtsColumn, { courts: noCourts }));
  expect(text).toContain("lists for October Term 2026 yet.");
  expect(text).not.toMatch(/\b0\b|Newest/);
  expect(
    textOf(
      await render(CourtsColumn, {
        courts: { ...noCourts, missing: ["opinions"] },
      }),
    ),
  ).toContain("The Court had not posted its list of opinions");
});

test("the tracker of executive orders does not depend on the Congress", async () => {
  const html = await render(Trackers, {
    congress: 120,
    courts: noCourts,
    counts: [],
    orders: 1298,
    unnamed: 0,
    gaps: noGaps,
  });
  expect(linksIn(html)).toEqual([
    {
      href: "/president?kind=executive-order#list",
      current: undefined,
      text: "1,298 Executive orders Signed since the president's term began on January 20, 2025, and published in the Federal Register",
    },
  ]);
});

test("the tracker and the president's page say when their numbers may be off", async () => {
  const gaps = { ...noGaps, rejected: 2 };
  const tracker = (changes: object) =>
    render(Trackers, {
      congress: 119,
      courts: noCourts,
      counts: [],
      orders: 5,
      unnamed: 0,
      gaps,
      ...changes,
    });
  expect(textOf(await tracker({}))).toContain(
    "list could not be read, so the number of executive orders may be up to 2 too low.",
  );
  expect(textOf(await renderPresident({ gaps }))).toContain(
    "could not be read, so the numbers of documents may be up to 2 too low.",
  );
  const other = { ...noGaps, otherPresident: 1 };
  for (const html of [
    await tracker({ gaps: other }),
    await renderPresident({ gaps: other }),
  ]) {
    expect(textOf(html)).toContain(
      "1 document from the current term names another president and is not counted, so the number",
    );
  }
  expect(textOf(await tracker({ gaps: noGaps }))).not.toContain("may be");
  expect(textOf(await renderPresident())).not.toContain("may be");
});

test("the home page says what an unknown kind means for the number of executive orders", async () => {
  const html = await render(Trackers, {
    congress: 119,
    courts: noCourts,
    counts: [],
    orders: 5,
    unnamed: 0,
    gaps: { ...noGaps, unknownSubtypes: 1 },
  });
  expect(textOf(html)).toContain(
    "1 document has no kind, or one this site does not know, and is not counted as an executive order. If it is one, the number of executive orders may be 1 too low.",
  );
  expect(textOf(html)).not.toContain("Other documents");
});

test("without a president, both pages say why there is no number", async () => {
  const reasons = {
    unnamed: 3,
    gaps: { ...noGaps, rejected: 2, withoutPresident: 3 },
  };
  const pages = async (changes: object) => [
    textOf(
      await render(Trackers, {
        congress: 119,
        courts: noCourts,
        counts: [],
        orders: null,
        unnamed: 0,
        ...changes,
      }),
    ),
    textOf(await renderPresident({ president: null, months: [], ...changes })),
  ];
  for (const text of await pages(reasons)) {
    expect(text).toContain(
      "3 documents from the current term are stored here without the name of a president that this site could read, so they are not shown.",
    );
    expect(text).toContain(
      "list could not be read, and some may be from the current term.",
    );
    expect(text).not.toMatch(/has (none|no presidential documents)|too low/);
  }
  for (const text of await pages({ unnamed: 0, gaps: noGaps })) {
    expect(text).toMatch(/has (none|no presidential documents)/);
    expect(text).not.toMatch(/stored here|could not be read/);
  }
});

test.each([
  [
    { orders: 3, hasBills: true },
    "The president's page lists the documents that the president has signed in this term and the Federal Register has published. It also counts the bills of one Congress that became law or were vetoed.",
  ],
  [
    { orders: null, hasBills: true },
    "The president's page will list the documents that the president has signed in this term and the Federal Register has published. This site has none to show yet. The page counts the bills of one Congress that became law or were vetoed.",
  ],
  [
    { orders: null, hasBills: false },
    "The president's page will list the documents that the president has signed in this term and the Federal Register has published. This site has none to show yet. The page will also count the bills of one Congress that became law or were vetoed.",
  ],
  [
    { orders: 3, hasBills: false },
    "has published. It will also count the bills of one Congress that became law or were vetoed.",
  ],
])(
  "with %j the President column says only what its page has",
  async (props, text) => {
    const shown = textOf(await render(PresidentColumn, props));
    expect(shown).toContain(text);
    expect(shown).toContain(
      "The president's travel and meetings with foreign leaders are not on this site yet.",
    );
  },
);

test("the President column gives the executive orders and leads to their list", async () => {
  const html = await render(PresidentColumn, { orders: 1234, hasBills: true });
  expect(textOf(html)).toContain(
    "Executive orders signed in this term and published 1,234",
  );
  expect(linksIn(html)[0]).toEqual({
    href: "/president?kind=executive-order#list",
    current: undefined,
    text: "Executive orders signed in this term and published",
  });
  const without = await render(PresidentColumn, {
    orders: null,
    hasBills: true,
  });
  expect(textOf(without)).not.toContain("Executive orders");
});

test("the switch keeps the kind and the page of the list of documents", async () => {
  const links = linksIn(
    await renderPresident({
      kind: "notice",
      now: inThe120th,
      documents: { items: [order], total: 166, page: 3, pages: 4 },
    }),
  );
  expect(
    links
      .filter(({ text }) => text.endsWith("Congress"))
      .map(({ href }) => href),
  ).toEqual([
    "/president?kind=notice&congress=119&page=3",
    "/president?kind=notice&congress=120&page=3",
  ]);
});

const order = {
  documentNumber: "2026-1",
  kind: "executive-order",
  title: "A title & more",
  executiveOrderNumber: 14444,
  signedOn: "2026-12-11",
  publishedOn: "2026-12-17",
  htmlUrl: "https://www.federalregister.gov/documents/2026-1",
  pdfUrl: "https://www.govinfo.gov/2026-1.pdf",
  dispositionNotes: "Amends: EO 1\r\nSee: EO 2",
};

const renderPresident = (changes: Record<string, unknown> = {}) =>
  render(PresidentListing, {
    kind: undefined,
    congress: 119,
    named: false,
    now: inThe119th,
    president: "Pat B",
    unnamed: 0,
    gaps: noGaps,
    months: [
      { month: "2025-01", kind: "executive-order", count: 60 },
      { month: "2025-02", kind: "notice", count: 6 },
    ],
    documents: { items: [order], total: 66, page: 1, pages: 2 },
    billCounts: [
      { stage: "law", count: 4, awaitingUpdate: 0 },
      { stage: "not-loaded", count: 7, awaitingUpdate: 0 },
    ],
    ...changes,
  });

test("a document has its number, its title, the day it was signed, its links, and its notes", async () => {
  const html = await renderPresident();
  expect(textOf(html)).toContain(
    "Signed December 11, 2026 Executive Order 14444 A title &amp; more Federal Register page (opens in a new tab) PDF on GovInfo.gov (opens in a new tab) Notes from the Federal Register: Amends: EO 1; See: EO 2",
  );
  const links = linksIn(html).map(({ href }) => href);
  expect(links).toContain(order.htmlUrl);
  expect(links).toContain(order.pdfUrl);
  expect(html).toContain(
    'aria-label="PDF on GovInfo.gov: A title &amp; more, signed December 11, 2026 (opens in a new tab)"',
  );
  expect(html).toContain(
    'aria-label="Federal Register page of A title &amp; more, signed December 11, 2026 (opens in a new tab)"',
  );
  expect(html).not.toMatch(/\sstyle=/);
});

test("a document without a signing date, a PDF, or notes says so or leaves them out", async () => {
  const html = await renderPresident({
    documents: {
      items: [
        {
          ...order,
          kind: "memorandum",
          executiveOrderNumber: null,
          signedOn: null,
          pdfUrl: null,
          dispositionNotes: null,
        },
      ],
      total: 1,
      page: 1,
      pages: 1,
    },
  });
  const text = textOf(html);
  expect(html).toContain(
    'aria-label="Federal Register page of A title &amp; more, published December 17, 2026 (opens in a new tab)"',
  );
  expect(text).toContain(
    "Published December 17, 2026 (no signing date on this site) Memorandum A",
  );
  expect(text).not.toContain("PDF");
  expect(text).not.toMatch(/Notes from|The notes are/);
});

test("the page says what its list, its chart, and its bills cover", async () => {
  const text = textOf(await renderPresident());
  for (const sentence of [
    "Each title is the document's own, as the president issued it, and not this site's description.",
    "“EO” stands for executive order, “Proc.” for proclamation, and “Memo.” for memorandum.",
    "“91 FR 17839” means page 17839 of volume 91 of the Federal Register, which has one volume a year.",
    "or published if this site has no signing date for it",
    "The first bar starts on January 20, 2025, and the last covers the current month so far.",
    "These are the bills of one Congress, not of the president's whole term.",
  ]) {
    expect(text).toContain(sentence);
  }
});

test("each part of a bar has one class and one fill in the markup, and the legend has the same", async () => {
  const html = await renderPresident({
    months: [
      { month: "2025-01", kind: "executive-order", count: 3 },
      { month: "2025-01", kind: "proclamation", count: 2 },
      { month: "2025-01", kind: "notice", count: 1 },
    ],
  });
  expect(html).toContain('aria-label="Parts of each bar, from the bottom up"');
  // Each part once in the chart and once in the legend.
  for (const part of ["orders", "proclamations", "others"]) {
    const rects =
      html.match(new RegExp(`<rect[^>]*class="part ${part}"[^>]*>`, "g")) ?? [];
    expect(rects, part).toHaveLength(2);
    for (const rect of rects) {
      expect(rect.includes('fill="url(#hatch)"'), part).toBe(
        part === "proclamations",
      );
    }
  }
  expect(html.match(/<pattern[^>]*id="hatch"/g)).toHaveLength(1);
});

test("long notes are folded", async () => {
  const long = { ...order, dispositionNotes: "See: EO 1; ".repeat(40) };
  const html = await renderPresident({
    documents: { items: [long], total: 1, page: 1, pages: 1 },
  });
  expect(html).toMatch(
    /<summary[^>]*>The Federal Register's notes on this document<\/summary>/,
  );
});

test("each kind links to its list, with its count, and the links keep a Congress in the address", async () => {
  const links = linksIn(await renderPresident({ kind: "notice", named: true }));
  expect(links.slice(0, 2)).toEqual([
    {
      href: "/president?congress=119#list",
      current: undefined,
      text: "All kinds 66",
    },
    {
      href: "/president?kind=executive-order&congress=119#list",
      current: undefined,
      text: "Executive orders 60",
    },
  ]);
  expect(links.find(({ current }) => current)?.text).toBe("Notices 6");
  expect(links.at(-1)?.href).toBe(
    "/president?kind=notice&congress=119&page=2#list",
  );
});

test("the bills are counted with what is still loading", async () => {
  const text = textOf(await renderPresident());
  expect(text).toContain("4 Became law");
  expect(text).toContain("0 Vetoed");
  expect(text).toContain("These numbers leave out 7 bills still loading .");
});

test("without a document the page has no chart, list, or number of them", async () => {
  const text = textOf(
    await renderPresident({
      president: null,
      months: [],
      documents: { items: [], total: 0, page: 1, pages: 0 },
    }),
  );
  expect(text).toContain(
    "This site has no presidential documents from the current term yet.",
  );
  expect(text).not.toMatch(/Kinds of document|each month/);
});

test("a Congress without bills has none, which says nothing about its votes", async () => {
  expect(textOf(await renderPresident({ billCounts: [] }))).toContain(
    "this site has no bills from it yet.",
  );
});

test("a page past the end of the list leads back to its first", async () => {
  const text = textOf(
    await renderPresident({
      documents: { items: [], total: 66, page: 9, pages: 2 },
    }),
  );
  expect(text).toContain(
    "This list has no page 9. Its last page is page 2. Go to page 1",
  );
});

describe("the bills by party", () => {
  const row = (
    party: string | null,
    letter: string | null,
    loaded: number,
  ) => ({
    party,
    letter,
    filter: letter,
    introduced: loaded,
    loaded,
    inCommittee: loaded - 1,
    reached: {
      introduced: loaded,
      "one-chamber": 1,
      "both-chambers": 1,
      president: 1,
      law: 1,
    },
    crossParty: 2,
  });
  const props = {
    list: { congress: 119 },
    now: inThe119th,
    rows: [
      row("Democrat", "D", 40),
      row("Independent", "I", 10),
      { ...row(null, null, 0), introduced: 7, inCommittee: 0 },
    ],
    reservedNumbers: 3,
    undated: 0,
    counts: [
      { stage: "in-committee", count: 50, awaitingUpdate: 2 },
      { stage: "no-actions", count: 3, awaitingUpdate: 0 },
      { stage: "not-loaded", count: 7, awaitingUpdate: 0 },
    ],
  };

  test("every bill is in one row, and the shares are of those with a known party", async () => {
    const text = textOf(await render(PartyBillsListing, props));
    expect(text).toContain("60 bills and resolutions in the 119th Congress.");
    expect(text).toMatch(
      /Democrats 40 80% .*Independents 10 20% .*party not recorded 7 .*Reserved numbers, not introduced 3 /,
    );
    expect(text).toContain("The percentages are shares of the 50 whose");
    expect(text).toContain(
      "The bills list counts these numbers too, also when it is limited to a party.",
    );
    expect(text).toContain(
      "This site has loaded the details of 53 of the 60 bills and resolutions in the 119th Congress so far, and 7 are still waiting to be loaded",
    );
    expect(text).toContain("2 of the bills and resolutions counted here have");
  });

  test("each party's laws link to the list of them, with the type in force", async () => {
    const html = await render(PartyBillsListing, {
      ...props,
      list: { congress: 119, type: "hr" },
      rows: [
        ...props.rows,
        {
          ...row("Republican", "R", 5),
          reached: { ...row("", "", 5).reached, law: 0 },
        },
      ],
    });
    const laws = linksIn(html).filter(({ href }) =>
      href?.includes("became-law"),
    );
    expect(laws).toEqual([
      {
        href: "/bills?congress=119&stage=became-law&type=hr&party=D#list",
        current: undefined,
        text: "D Democrats 1",
      },
      {
        href: "/bills?congress=119&stage=became-law&type=hr&party=I#list",
        current: undefined,
        text: "I Independents 1",
      },
    ]);
  });

  test("a type that cannot become law has no steps to the president and no section on laws", async () => {
    const text = textOf(
      await render(PartyBillsListing, {
        ...props,
        list: { congress: 119, type: "sres" },
      }),
    );
    expect(text).toContain("Agreed to 1");
    expect(text).not.toMatch(/president|became law/i);
  });

  test("says how many bills a step may be missing, only when there are any", async () => {
    const sentence =
      "3 bills may be missing from “Passed at least one chamber”, because their dates are not loaded yet.";
    expect(
      textOf(await render(PartyBillsListing, { ...props, undated: 3 })),
    ).toContain(sentence);
    expect(
      textOf(await render(PartyBillsListing, { ...props, undated: 0 })),
    ).not.toContain("may be missing");
  });

  test("bars share one scale, and a count of zero has none", async () => {
    const html = await render(PartyBillsListing, {
      ...props,
      rows: [
        row("Democrat", "D", 40),
        { ...row("Republican", "R", 20), crossParty: 0 },
      ],
    });
    expect(html).toContain('width="100%"');
    expect(html).toContain('width="50%"');
    expect(html).not.toMatch(/width="(0|NaN)%"/);
  });

  test("while nothing is loaded, only the counts and what is waiting are shown", async () => {
    const html = await render(PartyBillsListing, {
      ...props,
      rows: [{ ...row(null, null, 0), introduced: 7 }],
      reservedNumbers: 0,
      counts: [{ stage: "not-loaded", count: 7, awaitingUpdate: 0 }],
    });
    expect(textOf(html)).toContain("party not recorded 7");
    expect(textOf(html)).toContain("are still waiting to be loaded");
    expect(html.match(/<h2/g)).toHaveLength(1);
  });

  test("without bills there is one sentence", async () => {
    const nothing = { ...props, rows: [], counts: [], reservedNumbers: 0 };
    const html = await render(PartyBillsListing, {
      ...nothing,
      list: { congress: 120 },
      now: inThe120th,
    });
    expect(textOf(html)).toBe(
      "The 120th Congress began on January 3, 2027, and this site has no records from it yet.",
    );
    expect(
      textOf(
        await render(PartyBillsListing, {
          ...nothing,
          list: { congress: 119, type: "sconres" },
        }),
      ),
    ).toContain(
      "This site has no Senate concurrent resolutions in the 119th Congress.",
    );
  });
});

describe("topics", () => {
  const topic = findTopic("schools-and-education");
  const taxes = findTopic("taxes");
  const labels = { total: 10, labeled: 4, waiting: 5 };
  const missing =
    "6 of the 10 bills and resolutions in the 119th Congress have no topic on this site yet, and 5 of those are waiting to be loaded.";

  function renderTopics(changes: Record<string, unknown> = {}) {
    return render(TopicCards, {
      congress: 119,
      now: inThe119th,
      counts: [
        { topic, count: 4, laws: 1, awaitingUpdate: 1 },
        { topic: taxes, count: 0, laws: 0, awaitingUpdate: 0 },
      ],
      labels,
      ...changes,
    });
  }

  function renderTopic(changes: Record<string, unknown> = {}) {
    return render(TopicListing, {
      topic,
      list: { congress: 119 },
      now: inThe119th,
      bills: { items: [foundBill], total: 1, page: 1, pages: 1 },
      stages: [{ stage: "in-committee", count: 1, awaitingUpdate: 0 }],
      labels,
      ...changes,
    });
  }

  test("each has a card with its numbers and a bar on one scale", async () => {
    const html = await renderTopics();
    const cards = linksIn(html).filter(({ href }) =>
      href?.startsWith("/topics/"),
    );
    expect(cards.map(({ href, text }) => [href, text])).toEqual([
      ["/topics/schools-and-education?congress=119", "Schools and education"],
      [
        "/topics/schools-and-education?congress=119&stage=became-law",
        "1 of these became law",
      ],
      ["/topics/taxes?congress=119", "Taxes"],
    ]);
    expect(stepsIn(html).map(({ text }) => text)).toEqual([
      "Schools and education 4 bills 1 of these became law",
      "Taxes 0 bills 0 of these became law",
    ]);
    // The first is the longest, and a topic without bills has no bar.
    expect(html.match(/<rect\b[^>]*>/g)).toHaveLength(2);
    expect(html).toContain('width="100%"');
    const text = textOf(html);
    expect(text).toContain(
      "The Library of Congress gives each bill one policy area. This site shows it under a plainer name.",
    );
    expect(text).toContain(missing);
    expect(text).toContain("1 of the bills and resolutions counted here has");
  });

  test("the cards draw no bar and no missing number while no bill has a topic", async () => {
    const html = await renderTopics({
      counts: [{ topic, count: 0, laws: 0, awaitingUpdate: 0 }],
      labels: { total: 2, labeled: 0, waiting: 2 },
    });
    expect(html).not.toMatch(/NaN|Infinity|<rect/);
    expect(textOf(html)).toContain("because they are waiting to be loaded");
  });

  test("a Congress without bills has a sentence in place of either page", async () => {
    const none = { total: 0, labeled: 0, waiting: 0 };
    for (const html of [
      await renderTopics({ labels: none }),
      await renderTopic({ bills: noBills, stages: [], labels: none }),
    ]) {
      expect(textOf(html)).toBe(
        "The 119th Congress began on January 3, 2025, and this site has no records from it yet.",
      );
    }
  });

  test("the page of one names the official area, its stages, and its bills", async () => {
    const html = await renderTopic();
    const text = textOf(html);
    expect(text).toContain(
      "The Library of Congress calls this policy area “Education”.",
    );
    expect(text).toContain(
      "1 bill or resolution in the 119th Congress labeled “Schools and education”.",
    );
    expect(text).toContain(missing);
    expect(linksIn(html).map(({ href }) => href)).toEqual(
      expect.arrayContaining([
        "/topics/schools-and-education?congress=119&stage=in-committee#list",
        "/bills/119/hr/1",
      ]),
    );
    expect(text).not.toContain("Show all stages");
  });

  test("a stage in force is named, with a link that drops it", async () => {
    const html = await renderTopic({
      list: { congress: 119, stage: "law" },
      bills: noBills,
    });
    expect(textOf(html)).toContain(
      "This site has no bills or resolutions in the 119th Congress labeled “Schools and education” and listed as “Became law”.",
    );
    expect(linksIn(html)).toContainEqual({
      href: "/topics/schools-and-education?congress=119#list",
      current: undefined,
      text: "Show all stages",
    });
  });

  test("a topic without bills has no chart, and says what may be missing", async () => {
    const html = await renderTopic({ bills: noBills, stages: [] });
    expect(html).not.toContain("<svg");
    expect(textOf(html)).toContain("This site has no bills or resolutions");
    expect(textOf(html)).toContain(missing);
  });

  test("come first in a search, whatever else it found", async () => {
    const html = await renderResults(
      inThe119th,
      { bills: [foundBill], billTotal: 1 },
      "Schools",
    );
    const headings = [...html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/g)].map(
      ([, content = ""]) => textOf(content),
    );
    expect(headings).toEqual([
      "Topics (1)",
      "Bills and resolutions with a matching title (1)",
    ]);
    expect(linksIn(html)[0]).toMatchObject({
      href: "/topics/schools-and-education?congress=119",
      text: "Schools and education",
    });
  });

  test("alone are a match, and a query that starts none shows no group", async () => {
    const found = textOf(await renderResults(inThe119th, {}, "tax"));
    expect(found).toContain("Topics (1)");
    expect(found).not.toContain("Nothing matched");
    const none = textOf(await renderResults(inThe119th, {}, "zebra"));
    expect(none).not.toContain("Topics");
    expect(none).toContain("Nothing matched");
  });
});
