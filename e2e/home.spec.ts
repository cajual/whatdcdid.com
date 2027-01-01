import { spawn } from "node:child_process";
import { expect, type Page, test } from "@playwright/test";
import { dataUpdatedAt, e2eNowInThe120th } from "./fixtures";
import { databaseInThe120th } from "./guard";
import { sidewaysScroll, storeThemeChoice } from "./pages";
import { e2ePort } from "./ports";

const cards = (page: Page) =>
  page.getByRole("list", { name: "What to chart" }).getByRole("listitem");

const trackerItems = (page: Page) =>
  page.getByRole("list", { name: "Trackers" }).getByRole("listitem");

const heading = (page: Page) => page.getByRole("heading", { level: 1 });

/** The sentence above the rows of a list that says how many there are. */
const listTotal = (page: Page) => page.locator("#list .total");

test("the home page leads with the last 30 days and says when the data was last updated", async ({
  page,
}) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle("What DC Did");
  await expect(heading(page)).toHaveText(
    /^\s*Last 30 days in Congress · November 16 to December 15, 2026\s+10\s+bills moved\s*$/,
  );
  // Only one covered Congress has started, so there is nothing to choose between.
  await expect(
    page.getByRole("navigation", { name: "Choose a Congress" }),
  ).toHaveCount(0);

  const updated = page.getByText("Data last updated");
  await expect(updated).toHaveText(
    "Data last updated December 15, 2026 at 11:30 AM UTC",
  );
  await expect(updated.locator("time")).toHaveAttribute(
    "datetime",
    dataUpdatedAt.toISOString(),
  );
});

test("a Congress that the site does not have shows the current one", async ({
  page,
}) => {
  for (const value of ["120", "118", "nonsense", ""]) {
    await page.goto(`/?congress=${value}`);
    await expect(heading(page)).toContainText("10 bills moved");
    await expect(page.getByRole("main")).toContainText("the 119th Congress");
  }
});

test("each card has its total and the one before, and the last has no figure", async ({
  page,
}) => {
  await page.goto("/");
  await expect(cards(page)).toHaveText([
    /^\s*Bills with an action\s+10\s+4 in the 30 days before\s*$/,
    /^\s*Introduced\s+4\s+1 in the 30 days before\s*$/,
    /^\s*Passed a chamber\s+3\s+1 in the 30 days before\s*$/,
    /^\s*Became law\s+2\s+1 in the 30 days before\s*$/,
    /^\s*Failed a vote\s+2\s+1 in the 30 days before\s*$/,
    /^\s*Roll-call votes\s+9\s+0 in the 30 days before\s*$/,
    /^\s*Members voting\s+96%\s+No votes in the 30 days before\s*$/,
    /^\s*Days in session\s+Not built yet\s*$/,
  ]);
  await expect(cards(page).getByRole("link")).toHaveCount(7);
  await expect(page.getByRole("contentinfo")).toContainText(
    "Sources: Congress.gov, Senate.gov, Federal Register",
  );
});

for (const [show, label, title, lines] of [
  ["moved", "Bills with an action", "10 bills moved", "House bills"],
  ["introduced", "Introduced", "4 bills introduced", "House bills"],
  [
    "passed",
    "Passed a chamber",
    "3 bills passed a chamber",
    "Passed the House",
  ],
  ["law", "Became law", "2 bills became law", "House bills"],
  ["failed", "Failed a vote", "2 bills failed a vote", "Failed a House vote"],
] as const) {
  test(`the card “${label}” is drawn by the server, and its list has as many bills`, async ({
    browser,
  }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto("/");
    await cards(page).getByRole("link", { name: label }).click();
    await expect(page).toHaveURL(`/?show=${show}#activity`);
    await expect(heading(page)).toContainText(title);
    // Green is the colour of a law, so only that number has it.
    const colour = (element: Element) => getComputedStyle(element).color;
    const ink = await heading(page).evaluate(colour);
    const number = await heading(page).locator("em").evaluate(colour);
    expect(number === ink).toBe(show !== "law");
    await expect(
      page.getByRole("heading", { name: `${label}, by day` }),
    ).toBeVisible();
    await expect(cards(page).locator("[aria-current=true]")).toHaveCount(1);
    await expect(cards(page).locator("[aria-current=true]")).toContainText(
      label,
    );
    await expect(
      page.getByRole("list", { name: "Lines" }).getByRole("listitem").first(),
    ).toHaveText(lines);

    await page
      .getByRole("link", { name: "List the bills in this chart" })
      .click();
    await expect(page).toHaveURL(
      `/bills?congress=119&event=${show}&from=2026-11-16&to=2026-12-15#list`,
    );
    const count = title.split(" ")[0];
    await expect(listTotal(page)).toHaveText(
      `${count} bills and resolutions in the 119th Congress within the dates of this list.`,
    );
    await context.close();
  });
}

for (const [show, label, title, lines, link] of [
  [
    "votes",
    "Roll-call votes",
    "9 roll-call votes",
    "House votes",
    "List the votes in this chart",
  ],
  [
    "voting",
    "Members voting",
    "96% of possible votes cast",
    "House",
    "List all roll-call votes in these days",
  ],
] as const) {
  test(`the card “${label}” is drawn by the server, and leads to the votes of these days`, async ({
    browser,
  }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto("/");
    await cards(page).getByRole("link", { name: label }).click();
    await expect(page).toHaveURL(`/?show=${show}#activity`);
    await expect(heading(page)).toContainText(title);
    await expect(
      page.getByRole("heading", { name: `${label}, by day` }),
    ).toBeVisible();
    await expect(cards(page).locator("[aria-current=true]")).toContainText(
      label,
    );
    await expect(
      page.getByRole("list", { name: "Lines" }).getByRole("listitem").first(),
    ).toHaveText(lines);
    await expect(page.locator("#activity")).not.toContainText("still loading");
    await page.getByRole("link", { name: link }).click();
    await expect(page).toHaveURL(
      "/votes?congress=119&from=2026-11-16&to=2026-12-15#list",
    );
    await expect(page.locator(".matching")).toHaveText(/^\s*9\s+votes\s*$/);
    await context.close();
  });
}

test("the share of votes cast is in the table and in words, without a zero for a day without votes", async ({
  page,
}) => {
  await page.goto("/?show=voting");
  await expect(
    page.getByRole("img", { name: /^Line chart of “Members voting”/ }),
  ).toHaveAttribute(
    "aria-label",
    /The lines have gaps on days without votes\. House: 3 days with votes, from 92% to 100%\. Senate: 4 days with votes, from 75% to 100%\.$/,
  );
  await page.getByText("Every day in numbers").click();
  const rows = page.getByRole("table").locator("tbody tr");
  await expect(rows).toHaveCount(30);
  await expect(rows.first()).toHaveText(
    /November 16, 2026\s*no votes\s*no votes/,
  );
  await expect(rows.nth(16)).toHaveText(/December 2, 2026\s*no votes\s*75%/);
  // Only an attendance call and an election.
  await expect(rows.nth(21)).toHaveText(
    /December 7, 2026\s*no votes\s*no votes/,
  );
  await expect(rows.nth(24)).toHaveText(/December 10, 2026\s*92%\s*100%/);
});

test("the cards on votes are as tall as the others in their row, with the same type", async ({
  page,
}) => {
  for (const width of [390, 1280, 2560]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/?show=voting");
    const boxes = await cards(page)
      .locator("a")
      .evaluateAll((all) =>
        all.map((card) => {
          const { top, height } = card.getBoundingClientRect();
          const number = card.querySelector("b");
          const size = number && getComputedStyle(number).fontSize;
          return { top, height, size };
        }),
      );
    expect(new Set(boxes.map(({ size }) => size)).size).toBe(1);
    for (const row of Map.groupBy(boxes, ({ top }) => top).values()) {
      expect(new Set(row.map(({ height }) => height)).size).toBe(1);
    }
    expect(await sidewaysScroll(page)).toBe(0);
  }
});

test("a week into a new Congress the default page counts both, with a list for each, the votes on a bill are of its own Congress, and a bill without votes says that some may be missing", async ({
  page,
}) => {
  // A second copy of the built server, with a later clock and the bills of the 120th too.
  const port = e2ePort(2);
  const address = `http://127.0.0.1:${port}`;
  const server = spawn("node", ["dist/server/entry.mjs"], {
    env: {
      ...process.env,
      DATABASE_URL: databaseInThe120th(process.env.E2E_DATABASE_URL ?? ""),
      E2E_NOW: e2eNowInThe120th,
      HOST: "127.0.0.1",
      PORT: String(port),
    },
    stdio: "ignore",
  });
  const lists = page
    .locator("#activity")
    .getByRole("link", { name: /^List .* bills? / });
  const marked = page
    .getByRole("navigation", { name: "Choose a Congress" })
    .locator("[aria-current]");
  try {
    await expect(async () => {
      expect((await page.request.get(`${address}/healthz`)).status()).toBe(200);
    }).toPass();

    await page.goto(address);
    await expect(heading(page)).toHaveText(
      /^\s*Last 30 days in Congress · December 12, 2026 to January 10, 2027\s+4\s+bills moved\s*$/,
    );
    await expect(page.locator("#activity")).toContainText(
      "The cards count bills and votes from two Congresses: the 119th ended and the 120th began on January 3, 2027.",
    );
    // The page is not that of one Congress.
    await expect(marked).toHaveCount(0);
    await expect(lists).toHaveText([
      "List 1 bill from the 119th Congress",
      "List 3 bills from the 120th Congress",
    ]);
    for (const [index, total] of [
      "1 bill or resolution in the 119th Congress within",
      "3 bills and resolutions in the 120th Congress within",
    ].entries()) {
      await page.goto(address);
      await lists.nth(index).click();
      await expect(listTotal(page)).toContainText(total);
    }

    // The votes of both count too, and each Congress has its list of them.
    await page.goto(`${address}/?show=votes`);
    await expect(heading(page)).toContainText("2 roll-call votes");
    await expect(cards(page).nth(5)).toContainText("9 in the 30 days before");
    const voteLists = page
      .locator("#activity")
      .getByRole("link", { name: /^List .* votes? / });
    await expect(voteLists).toHaveText([
      "List 1 vote from the 119th Congress",
      "List 1 vote from the 120th Congress",
    ]);
    await voteLists.last().click();
    await expect(page.locator(".matching")).toHaveText(/^\s*1\s+vote\s*$/);
    await expect(heading(page)).toContainText("120th Congress");
    await page.goto(`${address}/?show=voting`);
    await expect(heading(page)).toContainText("93% of possible votes cast");
    await expect(cards(page).nth(6)).toContainText("96% in the 30 days before");
    await expect(voteLists).toHaveCount(2);

    // Choosing the new Congress counts it alone.
    await page.goto(address);
    await page
      .getByRole("link", { name: "120th Congress", exact: true })
      .click();
    await expect(heading(page)).toContainText("3 bills moved");
    await expect(heading(page)).toContainText("in the 120th Congress");
    await expect(marked).toHaveText(["120th Congress"]);
    await expect(page.locator("#activity")).toContainText(
      "The 120th Congress began on January 3, 2027. The cards compare",
    );
    await expect(
      page.getByRole("link", { name: "List the bills in this chart" }),
    ).toHaveCount(1);

    // The bill decides the Congress, and choosing another leaves the bill behind.
    await page.goto(`${address}/votes?congress=120&bill=119-s-90103`);
    await expect(heading(page)).toContainText("119th Congress");
    await expect(marked).toHaveText(["119th Congress"]);
    await expect(page.locator(".matching")).toHaveText(/^\s*1\s+vote\s*$/);
    const limit = page.getByText("Showing only votes on S. 90103.");
    await expect(limit).toBeVisible();
    await page
      .getByRole("link", { name: "120th Congress", exact: true })
      .click();
    await expect(page).toHaveURL(`${address}/votes?congress=120`);
    await expect(marked).toHaveText(["120th Congress"]);
    await expect(limit).toHaveCount(0);
    await expect(page.locator(".matching")).toHaveText(/^\s*1\s+vote\s*$/);

    // The first step of the trail keeps the Congress of the page.
    for (const path of ["/bills/120/hr/90108", "/votes/120/senate/1/90001"]) {
      await page.goto(`${address}${path}`);
      await expect(
        page
          .getByRole("navigation", { name: "Breadcrumb" })
          .getByRole("link", { name: "Congress", exact: true }),
      ).toHaveAttribute("href", "/bills?congress=120");
    }

    // No bill of the 120th Congress is law yet, so no card leads to a list of them.
    for (const [congress, cards] of [
      [119, 1],
      [120, 0],
    ]) {
      await page.goto(`${address}/president?congress=${congress}`);
      await expect(
        page
          .getByRole("navigation", { name: "Keep exploring" })
          .getByRole("link", { name: "Bills that became law" }),
      ).toHaveCount(cards ?? 0);
    }

    // The last run stopped before it had all of the House's votes.
    await page.goto(`${address}/bills/120/hr/90108`);
    await expect(
      page.locator("section", {
        has: page.getByRole("heading", { name: "Roll-call votes" }),
      }),
    ).toHaveText(
      /^\s*Roll-call votes\s*This site has no roll-call votes on H\.R\. 90108\.\s*House votes may be behind\.\s*$/,
    );
    await expect(page.getByRole("contentinfo")).toContainText(
      "House votes may be behind.",
    );
    await expect(page.getByRole("contentinfo")).not.toContainText("Senate");
  } finally {
    server.kill();
  }
});

test("an unknown card shows the first, a repeated one its first value, and the links keep the Congress", async ({
  page,
}) => {
  await page.goto("/?show=nonsense");
  await expect(heading(page)).toContainText("10 bills moved");
  await page.goto("/?show=law&show=passed&congress=119");
  await expect(heading(page)).toContainText("2 bills became law");
  await cards(page).getByRole("link", { name: "Introduced" }).click();
  await expect(page).toHaveURL("/?show=introduced&congress=119#activity");
});

test("the chart is described in words and in a table, in which a day without a bill is a zero", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("img", { name: /^Line chart of “Bills with an action”/ }),
  ).toHaveAttribute(
    "aria-label",
    /The busiest day was December 10, 2026: House bills 3, Senate bills 1\.$/,
  );
  await page.getByText("Every day in numbers").click();
  const rows = page.getByRole("table").locator("tbody tr");
  await expect(rows).toHaveCount(30);
  await expect(rows.first()).toHaveText(/November 16, 2026\s*1\s*0/);
  await expect(rows.nth(1)).toHaveText(/November 17, 2026\s*0\s*0/);
  await expect(rows.last()).toHaveText(/December 15, 2026\s*0\s*1/);
  // H.R. 90104 had an action on two earlier days too, two of them on December 2.
  await expect(rows.nth(4)).toHaveText(/November 20, 2026\s*1\s*0/);
  await expect(rows.nth(16)).toHaveText(/December 2, 2026\s*1\s*0/);
});

test("each tracker equals the total of the list its link opens", async ({
  page,
}) => {
  await page.goto("/");
  await expect(trackerItems(page)).toHaveText([
    /^\s*4\s+New laws\s+Became law, including over a veto\s*$/,
    /^\s*4\s+Halfway there\s+Passed one chamber, waiting on the other\s*$/,
    /^\s*4\s+Executive orders\s+Signed since the president's term began on January 20, 2025, and published in the Federal Register\s*$/,
    /^\s*3\s+Supreme Court opinions\s+Opinions listed by the Court this term, which began on October 5, 2026\s*$/,
    /^\s*Top jobs unfilled\s+Not built yet\. [^\d—–]*$/,
  ]);
  await expect(trackerItems(page).getByRole("link")).toHaveCount(4);
  for (const name of ["New laws", "Halfway there"]) {
    await page.goto("/");
    await trackerItems(page).getByRole("link", { name }).click();
    await expect(listTotal(page), name).toHaveText(
      /^4 bills and resolutions in the 119th Congress listed as/,
    );
  }
  await page.goto("/");
  await trackerItems(page)
    .getByRole("link", { name: "Executive orders" })
    .click();
  await expect(page).toHaveURL("/president?kind=executive-order#list");
  await expect(page.locator("#list .total")).toHaveText("4 executive orders");
  await page.goto("/");
  await trackerItems(page)
    .getByRole("link", { name: "Supreme Court opinions" })
    .click();
  await expect(page).toHaveURL("/courts#opinions");
  await expect(page.locator("#opinions li.card")).toHaveCount(3);
});

test("the page says what is still loading, in short", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("main");
  await expect(main).toContainText(
    "“Bills with an action”, “Passed a chamber”, “Became law”, and “Failed a vote” leave out 1 bill still loading.",
  );
  await expect(main).toContainText(
    "“New laws” and “Halfway there” cover the 119th Congress, without 1 bill still loading.",
  );
});

test("the Congress column has the newest laws and the newest bills through one chamber", async ({
  page,
}) => {
  await page.goto("/");
  const items = page
    .getByRole("list", {
      name: "Newest laws and bills that passed one chamber",
    })
    .getByRole("listitem");
  await expect(items).toHaveText([
    /H\.R\. 90104[\s\S]+Became law\s+December 10, 2026/,
    /S\. 90104[\s\S]+Became law\s+November 30, 2026/,
    /S\. 90107[\s\S]+Became law\s+November 12, 2026/,
    /H\.R\. 90103[\s\S]+Passed the House\s+December 10, 2026/,
    /S\. 90103[\s\S]+Passed the Senate\s+December 3, 2026/,
  ]);
  await items.first().getByRole("link").click();
  await expect(page).toHaveURL("/bills/119/hr/90104");
});

test("the seats have one dot for each member the members list counts", async ({
  page,
}) => {
  await page.goto("/");
  const house = page.getByRole("img", { name: /^House members by party: / });
  const count = await house.locator("circle").count();
  await page
    .getByRole("main")
    .getByRole("link", { name: "House", exact: true })
    .click();
  await expect(page).toHaveURL("/members?congress=119&chamber=house#list");
  await expect(page.locator(".chamber .count").first()).toHaveText(
    `${count} members loaded so far`,
  );
});

test("each part that is not built says so, what it will hold, and nothing else", async ({
  page,
}) => {
  await page.goto("/");
  const main = page.getByRole("main");
  await expect(
    main.getByText("This part of the site is not built yet. It will show:"),
  ).toHaveCount(2);
  const sections = main.locator("section").filter({
    hasText: "This part of the site is not built yet.",
  });
  const names = ["Top headlines", "Agencies"];
  for (const [index, name] of names.entries()) {
    const section = sections.nth(index);
    await expect(section.getByRole("heading")).toHaveText(name);
    expect(await section.textContent(), name).not.toMatch(/[\d—–]|example/i);
  }
  // The same lists as on their own pages.
  for (const [name, path] of [["Agencies", "/agencies"]] as const) {
    await page.goto("/");
    const section = sections.filter({
      has: page.getByRole("heading", { name, exact: true }),
    });
    const holds = await section.getByRole("listitem").allTextContents();
    await section.getByRole("link", { name: `${name} page` }).click();
    await expect(page).toHaveURL(path);
    await expect(page.getByRole("main").getByRole("listitem")).toHaveText(
      holds,
    );
  }
});

test("the President column says what the president's page has and what is not built", async ({
  page,
}) => {
  await page.goto("/");
  const column = page
    .getByRole("main")
    .locator("section")
    .filter({
      has: page.getByRole("heading", { name: "President", exact: true }),
    });
  await expect(column).toContainText(
    "The president's page lists the documents that the president has signed in this term and the Federal Register has published. It also counts the bills of one Congress that became law or were vetoed.",
  );
  await expect(column).toContainText(
    "The president's travel and meetings with foreign leaders are not on this site yet.",
  );
  // The three branches start at one height where they stand side by side.
  const tops = await page
    .locator(".branches > section")
    .evaluateAll((sections) =>
      sections.map((section) => section.getBoundingClientRect().top),
    );
  expect(tops).toHaveLength(3);
  expect(new Set(tops).size).toBe(1);
  await column.getByRole("link", { name: "President page" }).click();
  await expect(page).toHaveURL("/president");
});

test("the Courts column has the term's numbers and leads to its newest opinions", async ({
  page,
}) => {
  await page.goto("/");
  const column = page.locator('.branches > [data-section="courts"]');
  await expect(column.locator("dl")).toHaveText(
    /Opinions listed by the Court this term\s+3\s+Arguments this term with a transcript posted\s+21/,
  );
  const newest = column
    .getByRole("list", { name: "Newest opinions" })
    .getByRole("listitem");
  await expect(newest).toHaveCount(3);
  await expect(newest.first()).toHaveText(
    /Salazar v\. Paramount Global\s+December 9, 2026\s+Reversed$/,
  );
  await newest.first().getByRole("link").click();
  await expect(page).toHaveURL("/courts?term=2026#opinion-2026-3");
  await expect(page.locator("#opinion-2026-3")).toContainText(
    "Salazar v. Paramount Global",
  );
});

test("every link on the page leads to a page", async ({ page }) => {
  await page.goto("/");
  const hrefs = await page
    .getByRole("main")
    .getByRole("link")
    .evaluateAll((all) => all.map((link) => (link as HTMLAnchorElement).href));
  for (const href of new Set(hrefs)) {
    expect((await page.request.get(href)).status(), href).toBe(200);
  }
});

test("the headings are in order, and the keyboard moves as the page reads", async ({
  page,
}) => {
  for (const width of [390, 1280, 2560]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/");
    const levels = await page
      .getByRole("main")
      .locator("h1, h2, h3, h4")
      .evaluateAll((all) => all.map(({ tagName }) => Number(tagName[1])));
    expect(levels[0]).toBe(1);
    expect(levels.filter((level) => level === 1)).toHaveLength(1);
    for (const [index, level] of levels.entries()) {
      expect(level - (levels[index - 1] ?? 1)).toBeLessThanOrEqual(1);
    }
  }
  // On a wide screen the centre is read from left to right, then the trackers beside it.
  const places = await page
    .locator(".lede a, .lede summary")
    .evaluateAll((all) =>
      all.map((element) => {
        const { left, top } = element.getBoundingClientRect();
        return { left, top, centre: element.closest("#activity") !== null };
      }),
    );
  const centre = places.filter((place) => place.centre);
  expect(centre).toEqual(
    centre.toSorted((a, b) => a.top - b.top || a.left - b.left),
  );
  expect(places.slice(0, centre.length)).toEqual(centre);
});

test("the theme button switches the theme, and the choice survives a reload", async ({
  page,
}) => {
  await page.goto("/");
  const root = page.locator("html");
  await expect(root).toHaveCSS("color-scheme", "light");

  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(root).toHaveAttribute("data-theme", "dark");

  await page.reload();
  await expect(root).toHaveAttribute("data-theme", "dark");
  await expect(
    page.getByRole("button", { name: "Switch to light theme" }),
  ).toBeVisible();
});

test("the page has one main heading, its landmarks, and a language", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  const landmarks = ["banner", "navigation", "main", "contentinfo"] as const;
  for (const landmark of landmarks) {
    await expect(page.getByRole(landmark)).toHaveCount(1);
  }
});

test("the first Tab shows a link that skips to the main content", async ({
  page,
}) => {
  await page.goto("/");
  const skip = page.getByRole("link", { name: "Skip to main content" });
  await expect(skip).not.toBeInViewport();

  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await expect(skip).toHaveCSS("outline-style", "solid");

  const main = page.getByRole("main");
  await page.keyboard.press("Enter");
  await expect(main).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(main.getByRole("link").first()).toBeFocused();
});

test("every link in the navigation leads to a page", async ({ page }) => {
  await page.goto("/");
  const links = page.getByRole("navigation").getByRole("link");
  await expect(links.first()).toBeVisible();
  for (const link of await links.all()) {
    const href = await link.evaluate((a: HTMLAnchorElement) => a.href);
    expect((await page.request.get(href)).status(), href).toBe(200);
  }
});

test("the site's name leads home, and the home page is in no section", async ({
  page,
}) => {
  await page.goto("/votes");
  await page
    .getByRole("banner")
    .getByRole("link", { name: "What DC Did" })
    .click();
  await expect(page).toHaveURL("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link")).toHaveCount(5);
  await expect(nav.locator("[aria-current]")).toHaveCount(0);
});

const palettes = {
  light: { background: "rgb(248, 244, 234)", text: "rgb(27, 23, 16)" },
  dark: { background: "rgb(20, 21, 23)", text: "rgb(243, 241, 234)" },
};

/** WCAG 2 contrast between two colours as getComputedStyle gives them, such as "rgb(23, 24, 26)". */
function contrast(first: string, second: string): number {
  const luminance = (color: string) => {
    const channels = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color)?.slice(1);
    if (!channels) throw new Error(`Not an opaque rgb() colour: ${color}`);
    const [red = 0, green = 0, blue = 0] = channels.map((channel) => {
      const value = Number(channel) / 255;
      return value <= 0.04045
        ? value / 12.92
        : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [darker = 0, lighter = 0] = [luminance(first), luminance(second)].sort(
    (a, b) => a - b,
  );
  return (lighter + 0.05) / (darker + 0.05);
}

/** The colours the page resolves. The home page does not use every token, so the test adds a mark for each. */
function resolvedColors(page: Page) {
  return page.evaluate(() => {
    const colorOf = (element: Element) => getComputedStyle(element).color;
    const find = (selector: string) => {
      const element = document.querySelector(selector);
      if (!element) throw new Error(`Nothing matches ${selector}`);
      return element;
    };
    const mark = (token: string) => {
      const element = document.createElement("span");
      element.style.color = `var(${token})`;
      find("main").append(element);
      return colorOf(element);
    };
    return {
      background: getComputedStyle(document.body).backgroundColor,
      surface: mark("--surface"),
      chip: mark("--surface2"),
      header: getComputedStyle(find("header")).backgroundColor,
      name: colorOf(find(".name")),
      brand: mark("--brand"),
      text: {
        heading: colorOf(find("h1")),
        body: colorOf(find("main")),
        muted: colorOf(find("footer p")),
        law: mark("--law"),
        half: mark("--half"),
      },
      parties: {
        democratic: mark("--dem"),
        republican: mark("--rep"),
        other: mark("--ind"),
      },
    };
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`text and party marks meet AA contrast in the ${theme} theme`, async ({
    page,
  }) => {
    await storeThemeChoice(page, theme);
    await page.goto("/");
    const { background, surface, chip, header, name, brand, text, parties } =
      await resolvedColors(page);
    expect(background).toBe(palettes[theme].background);
    expect(text.body).toBe(palettes[theme].text);
    // A missing token would leave its element with the text colour, which passes on contrast.
    const { heading, ...others } = text;
    expect(heading).toBe(text.body);
    const distinct = [
      ...Object.values(others),
      ...Object.values(parties),
      background,
      surface,
    ];
    expect(new Set(distinct).size).toBe(distinct.length);

    // What each colour may be used for. docs/wiki/page-frame.md says why the brand, green, and
    // amber are not on every background.
    const pairs = [
      ["name", name, "header", header],
      ["brand", brand, "header", header],
      ["brand", brand, "card", surface],
      ["body", text.body, "chip", chip],
      ["muted", text.muted, "chip", chip],
      ...Object.entries({ ...text, ...parties }).flatMap(([what, color]) => [
        [what, color, "page", background],
        [what, color, "card", surface],
      ]),
    ] as [string, string, string, string][];
    for (const [what, color, where, behind] of pairs) {
      const ratio = contrast(color, behind);
      test.info().annotations.push({
        type: `${theme} ${what} on the ${where}`,
        description: `${color} ${ratio.toFixed(2)}`,
      });
      expect(ratio, `${what} ${color} on ${where}`).toBeGreaterThanOrEqual(4.5);
    }
  });
}
