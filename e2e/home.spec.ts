import { expect, type Page, test } from "@playwright/test";
import { dataUpdatedAt, e2eNow, e2eNowInThe120th } from "./fixtures";
import { databaseInThe120th, databaseWithoutRecords } from "./guard";
import { sidewaysScroll, storeThemeChoice } from "./pages";
import { withServer } from "./servers";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });

/** One chapter of the page. */
const chapter = (page: Page, id: string) => page.locator(`section#${id}`);

/** The sentence above the rows of a list that says how many there are. */
const listTotal = (page: Page) => page.locator("#list .total");

test("the home page has its parts in order and says when the data was last updated", async ({
  page,
}) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle("What DC Did");
  await expect(heading(page)).toHaveText(/^\s*What\s+DC\s+Did\s*$/);
  await expect(
    page.getByRole("main").getByRole("heading", { level: 2 }),
  ).toHaveText([
    "From the record",
    "Top headlines",
    "Congress",
    "Bills by topic",
    "Far from the norm",
    "President",
    "Courts",
    "Money",
    "Who is in Congress",
    "Where to go next",
  ]);
  // Only one covered Congress has started, so there is nothing to choose between.
  await expect(
    page.getByRole("navigation", { name: "Choose a Congress" }),
  ).toHaveCount(0);

  const footer = page.getByRole("contentinfo");
  const updated = footer.getByText("Data last updated");
  await expect(updated).toHaveText(
    "Data last updated December 15, 2026 at 11:30 AM UTC",
  );
  await expect(updated.locator("time")).toHaveAttribute(
    "datetime",
    dataUpdatedAt.toISOString(),
  );
  await expect(footer).toContainText(
    "Sources: Congress.gov, Senate.gov, Federal Register",
  );
  await expect(footer).toContainText(
    "Photographs: Carol M. Highsmith Archive, Library of Congress",
  );
});

test("a Congress that the site does not have shows the current one", async ({
  page,
}) => {
  for (const value of ["120", "118", "nonsense", ""]) {
    await page.goto(`/?congress=${value}`);
    await expect(chapter(page, "congress")).toContainText("the 119th Congress");
  }
});

test("the newest law has a badge and a banner that leads to it", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".opening")).toContainText(
    /Newest law\s+H\.R\. 90104\s+became law on December 10, 2026\./,
  );
  const record = chapter(page, "record");
  await expect(record).toContainText("H.R. 90104 became law.");
  await record.getByRole("link", { name: "Read about H.R. 90104" }).click();
  await expect(page).toHaveURL("/bills/119/hr/90104");
});

test("the newest votes are those of the list of votes, each with its result as a word and a shape", async ({
  page,
}) => {
  await page.goto("/votes");
  const listed = await page
    .getByRole("list", { name: "Votes" })
    .locator('a[href^="/votes/119/"]')
    .evaluateAll((all) => all.map((link) => link.getAttribute("href")));
  for (const [width, shown] of [
    [1280, 6],
    [390, 3],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const cards = page
      .getByRole("list", { name: "Newest roll-call votes" })
      .getByRole("listitem");
    await expect(cards).toHaveCount(shown);
    expect(
      await cards
        .locator('a[href^="/votes/119/"]')
        .evaluateAll((all) => all.map((link) => link.getAttribute("href"))),
    ).toEqual([...new Set(listed)].slice(0, shown));
    for (const card of await cards.filter({ hasText: /\d yes/ }).all()) {
      await expect(card).toContainText(/Passed|Failed|Agreed|Confirmed/);
      expect(await card.locator("svg").count()).toBeGreaterThan(0);
    }
  }
  await chapter(page, "record")
    .getByRole("link", { name: "All roll-call votes" })
    .click();
  await expect(page).toHaveURL("/votes?congress=119");
});

test("the chart of 30 days is described in words and in a table, and its list has as many bills", async ({
  page,
}) => {
  await page.goto("/");
  const congress = chapter(page, "congress");
  await expect(
    page.getByRole("img", { name: /^Bar chart of “Bills with an action”/ }),
  ).toHaveAttribute(
    "aria-label",
    /The busiest day was December 10, 2026: House bills 3, Senate bills 1\.$/,
  );
  await congress.getByText("Every day in numbers").click();
  const rows = congress.getByRole("table").locator("tbody tr");
  await expect(rows).toHaveCount(30);
  await expect(rows.first()).toHaveText(/November 16, 2026\s*1\s*0/);
  await expect(rows.nth(1)).toHaveText(/November 17, 2026\s*0\s*0/);
  await expect(rows.last()).toHaveText(/December 15, 2026\s*0\s*1/);
  // H.R. 90104 had an action on two earlier days too, two of them on December 2.
  await expect(rows.nth(4)).toHaveText(/November 20, 2026\s*1\s*0/);
  await expect(rows.nth(16)).toHaveText(/December 2, 2026\s*1\s*0/);
  await expect(congress).toContainText(
    "“Bills with an action” leaves out 1 bill still loading.",
  );

  await congress
    .getByRole("link", { name: "List the bills in this chart" })
    .click();
  await expect(page).toHaveURL(
    "/bills?congress=119&event=moved&from=2026-11-16&to=2026-12-15#list",
  );
  await expect(listTotal(page)).toHaveText(
    "10 bills and resolutions in the 119th Congress within the dates of this list.",
  );
});

test("each large number is the total of the list that it opens", async ({
  page,
}) => {
  for (const [part, name, url] of [
    ["congress", /^4$/, "/bills?congress=119&stage=became-law#list"],
    [
      "congress",
      /^4 Halfway there$/,
      "/bills?congress=119&stage=passed-one-chamber#list",
    ],
  ] as const) {
    await page.goto("/");
    await chapter(page, part).getByRole("link", { name }).click();
    await expect(page).toHaveURL(url);
    await expect(listTotal(page)).toHaveText(
      /^4 bills and resolutions in the 119th Congress listed as/,
    );
  }

  await page.goto("/");
  await chapter(page, "president")
    .getByRole("link", { name: "4", exact: true })
    .click();
  await expect(page).toHaveURL("/president?kind=executive-order#list");
  await expect(listTotal(page)).toHaveText("4 executive orders");

  await page.goto("/");
  await chapter(page, "courts")
    .getByRole("link", { name: "3 Opinions this term" })
    .click();
  await expect(page).toHaveURL("/courts#opinions");
  await expect(page.locator("li.opinion")).toHaveCount(3);
});

test("the topics are those of the topics page, the one with the most bills first", async ({
  page,
}) => {
  await page.goto("/");
  const tiles = page
    .getByRole("list", { name: "Topics" })
    .getByRole("listitem");
  const counts = await tiles
    .locator("b")
    .evaluateAll((all) => all.map(({ textContent }) => Number(textContent)));
  expect(counts.length).toBeGreaterThan(0);
  expect(counts).toEqual(counts.toSorted((a, b) => b - a));
  await expect(tiles.last()).toHaveText("All 32 topics");
  await tiles.first().getByRole("link").click();
  await expect(page).toHaveURL(/\/topics\/[a-z-]+\?congress=119$/);
  await expect(listTotal(page)).toContainText(new RegExp(`^${counts[0]} `));
});

test("in forced colours both marks on the scale of the norm can be told from the page", async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: "active", colorScheme: "dark" });
  await page.goto("/");
  const { color: ink, backgroundColor: paper } = await page
    .locator("h1")
    .first()
    .evaluate((heading) => {
      const { color } = getComputedStyle(heading);
      const { backgroundColor } = getComputedStyle(document.body);
      return { color, backgroundColor };
    });
  const norm = page.locator(".norm:not(:has(.norm))").first();
  await expect(norm.locator("rect.gap")).toHaveCSS("fill", ink);
  await expect(norm.locator("circle.value")).toHaveCSS("fill", ink);
  await expect(norm.locator("circle.median")).toHaveCSS("fill", paper);
  await expect(norm.locator("circle.median")).toHaveCSS("stroke", ink);
});

test("the members far from the norm stand beside the median, and the page gives no reason", async ({
  page,
}) => {
  await page.goto("/");
  const norm = chapter(page, "norm");
  const members = norm
    .getByRole("list", { name: "Members furthest from the median" })
    .getByRole("listitem");
  expect(await members.count()).toBeGreaterThan(0);
  for (const member of await members.all()) {
    await expect(member).toContainText(/Median for the (House|Senate)/);
  }
  await expect(norm).toContainText(
    "The record does not say why a member missed a vote, or why they voted as they did.",
  );
});

test("the seats have one dot for each member the members list counts", async ({
  page,
}) => {
  await page.goto("/");
  const house = page.getByRole("img", { name: /^House members by party: / });
  const count = await house.locator("circle").count();
  await chapter(page, "who")
    .getByRole("link", { name: "House", exact: true })
    .click();
  await expect(page).toHaveURL("/members?congress=119&chamber=house#list");
  await expect(page.locator(".chamber .count").first()).toHaveText(
    `${count} members loaded so far`,
  );

  // The branch to the members has the same total, and not everyone who served.
  await page.goto("/");
  await expect(
    page
      .getByRole("list", { name: "More on Congress" })
      .getByRole("listitem")
      .filter({
        has: page.getByRole("link", { name: "Members", exact: true }),
      }),
  ).toContainText(`House: ${count} members loaded so far`);
});

test("the headlines say that they are not built, and nothing else", async ({
  page,
}) => {
  await page.goto("/");
  const headlines = chapter(page, "headlines");
  await expect(headlines).toContainText(
    "This part of the site is not built yet. It will show:",
  );
  expect(await headlines.textContent()).not.toMatch(/[\d—–]|example/i);
  await expect(headlines.getByRole("link")).toHaveCount(0);
});

test("the search at the foot finds the same as the one in the header", async ({
  page,
}) => {
  await page.goto("/");
  const doors = chapter(page, "doors");
  await doors.getByRole("searchbox").fill("H.R. 1");
  await doors.getByRole("button", { name: "Search" }).click();
  await expect(page).toHaveURL("/search?q=H.R.+1");
});

test("without a record the page says so in every part, and has no number", async ({
  page,
}) => {
  await withServer(
    page,
    3,
    {
      DATABASE_URL: databaseWithoutRecords(process.env.E2E_DATABASE_URL ?? ""),
      E2E_NOW: e2eNow,
    },
    async (address) => {
      for (const width of [320, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const response = await page.goto(address);
        expect(response?.status()).toBe(200);
        for (const [id, sentence] of [
          ["record", "this site has no records from it yet"],
          ["congress", "this site has no bills from it yet"],
          ["president", "none of the president's documents"],
          ["courts", "has not loaded the Court's lists"],
          ["money", "has loaded no figures from the US Treasury yet"],
        ] as const) {
          await expect(chapter(page, id), id).toContainText(sentence);
        }
        await expect(page.locator(".num, .strip, .fact")).toHaveCount(0);
        await expect(page.getByRole("main").getByRole("slider")).toHaveCount(0);
        expect(await sidewaysScroll(page)).toBe(0);
      }
    },
  );
});

test("a week into a new Congress the chart counts both, with a list for each, the votes on a bill are of its own Congress, and a bill without votes says that some may be missing", async ({
  page,
}) => {
  const env = {
    DATABASE_URL: databaseInThe120th(process.env.E2E_DATABASE_URL ?? ""),
    E2E_NOW: e2eNowInThe120th,
  };
  await withServer(page, 2, env, async (address) => {
    const congress = chapter(page, "congress");
    const lists = congress.getByRole("link", { name: /^List .* bills? / });
    const marked = page
      .getByRole("navigation", { name: "Choose a Congress" })
      .locator("[aria-current]");

    await page.goto(address);
    await expect(congress).toContainText(
      "Last 30 days in Congress, December 12, 2026 to January 10, 2027.",
    );
    await expect(congress).toContainText(
      "The chart counts bills from two Congresses: the 119th ended and the 120th began on January 3, 2027.",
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

    // What the 120th has is shown, and the rest stays with the 119th, which the top says once.
    await page.goto(address);
    await expect(page.locator(".earlier")).toHaveText([
      "The 120th Congress began on January 3, 2027. This site has no laws, bills with a topic, members, or civilian nominations from it yet, so those on this page are from the 119th Congress.",
    ]);
    await expect(congress).toContainText("in the 119th Congress");
    for (const [path, shown, sentence] of [
      ["/bills", "120th", null],
      ["/votes", "120th", null],
      ["/members", "119th", "members"],
      ["/nominations", "119th", "civilian nominations"],
      ["/topics", "119th", "bills with a topic"],
      ["/president", "119th", "laws"],
    ] as const) {
      await page.goto(`${address}${path}`);
      await expect(marked, path).toHaveText([`${shown} Congress`]);
      await expect(page.locator(".earlier"), path).toHaveText(
        sentence
          ? [
              `The 120th Congress began on January 3, 2027. This site has no ${sentence} from it yet, so these are from the 119th Congress.`,
            ]
          : [],
      );
    }
    // A Congress that the reader chose is shown, even without records.
    await page.goto(`${address}/nominations?congress=120`);
    await expect(marked).toHaveText(["120th Congress"]);
    await expect(page.locator(".earlier")).toHaveCount(0);

    // Choosing the new Congress counts it alone.
    await page.goto(address);
    await page
      .getByRole("link", { name: "120th Congress", exact: true })
      .click();
    await expect(marked).toHaveText(["120th Congress"]);
    await expect(congress).toContainText("Last 30 days in the 120th Congress");
    await expect(congress).toContainText(
      "The 120th Congress began on January 3, 2027.",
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

    // No nomination of the 120th Congress is stored yet, so its vote leads to those before.
    await page.goto(`${address}/votes/120/senate/1/90001`);
    await expect(
      page
        .getByRole("navigation", { name: "Keep going" })
        .getByRole("link", { name: "Nominations" }),
    ).toHaveAttribute("href", "/nominations?congress=119");

    // No bill of the 120th Congress is law yet, and the page on the president counts only that one.
    for (const [congress, number] of [
      [119, /^[1-9]\d*$/],
      [120, /^0$/],
    ] as const) {
      await page.goto(`${address}/president?congress=${congress}`);
      await expect(
        page
          .getByRole("region", { name: `Bills of the ${congress}th Congress` })
          .getByRole("link", { name: "Became law" })
          .locator("b"),
      ).toHaveText(number);
    }

    // The last run stopped before it had all of the House's votes.
    await page.goto(`${address}/bills/120/hr/90108`);
    await expect(
      page.locator("section", {
        has: page.getByRole("heading", { name: "How they voted" }),
      }),
    ).toHaveText(
      /^\s*How they voted\s*This site has no roll-call votes on H\.R\. 90108\.\s*House votes may be behind\.\s*$/,
    );
    await expect(page.getByRole("contentinfo")).toContainText(
      "House votes may be behind.",
    );
    await expect(page.getByRole("contentinfo")).not.toContainText("Senate");
  });
});

for (const width of [320, 390, 820, 1280, 2560]) {
  test(`at ${width} pixels the page fits, and no line touches text or a chart`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    expect(await sidewaysScroll(page)).toBe(0);
    const { drawn, pathsWithoutPoints, touched } = await page.evaluate(() => {
      let pathsWithoutPoints = 0;
      const isShown = (element: Element) =>
        element.getClientRects().length > 0 &&
        getComputedStyle(element).visibility !== "hidden";
      // Points along each coloured line, as they stand on the page.
      const points = [
        ...document.querySelectorAll<SVGGeometryElement>(
          ":is(.lane, .rail, .branches) .line",
        ),
      ]
        .filter(isShown)
        .flatMap((line) => {
          const matrix = line.getScreenCTM();
          if (!matrix) return [];
          const length = line.getTotalLength();
          // In screen pixels, a point for every 6 of them.
          // Not `matrix.a`, which is below zero in a mirrored or turned drawing.
          const scale = Math.hypot(matrix.a, matrix.b);
          const count = Math.ceil((length * scale) / 6);
          if (!(count > 0)) pathsWithoutPoints++;
          return Array.from({ length: count + 1 }, (_, index) => {
            const at = line.getPointAtLength((length * index) / count);
            return new DOMPoint(at.x, at.y).matrixTransform(matrix);
          });
        });
      const texts: { box: DOMRect; what: string }[] = [];
      const walker = document.createTreeWalker(
        document.querySelector(".home") ?? document.body,
        NodeFilter.SHOW_TEXT,
      );
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement;
        if (!node.textContent?.trim() || !parent || !isShown(parent)) continue;
        // The strip is a solid band over the lines, as if they went under it.
        if (parent.closest("details:not([open]) > :not(summary), .tip, .strip"))
          continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const box of range.getClientRects()) {
          texts.push({ box, what: node.textContent.trim().slice(0, 40) });
        }
      }
      for (const chart of document.querySelectorAll('.home [role="slider"]')) {
        texts.push({ box: chart.getBoundingClientRect(), what: "a chart" });
      }
      return {
        drawn: points.length,
        pathsWithoutPoints,
        touched: texts
          .filter(({ box }) =>
            points.some(
              ({ x, y }) =>
                x > box.left && x < box.right && y > box.top && y < box.bottom,
            ),
          )
          .map(({ what }) => what),
      };
    });
    expect(drawn).toBeGreaterThan(5000);
    expect(pathsWithoutPoints).toBe(0);
    expect(touched).toEqual([]);
  });
}

test("the lines and the charts are complete without scripts", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");
  const lanes = page.locator(".lane");
  expect(await lanes.count()).toBeGreaterThanOrEqual(6);
  for (const lane of await lanes.all()) {
    await expect(lane.locator("svg:visible")).toHaveCount(1);
    await expect(lane.locator("svg:visible .line").first()).toBeVisible();
  }
  await expect(
    page.getByRole("img", { name: /^Bar chart of “Bills with an action”/ }),
  ).toBeVisible();
  await context.close();
});

test("the strip of facts moves, stops under the pointer and the focus, and stands still for less motion", async ({
  page,
}) => {
  await page.goto("/");
  const list = page.locator(".strip ul").first();
  await expect(list).toHaveCSS("animation-play-state", "running");
  await list.getByRole("link").first().focus();
  await expect(list).toHaveCSS("animation-play-state", "paused");
  await list.getByRole("link").first().blur();
  await expect(list).toHaveCSS("animation-play-state", "running");
  await page.locator(".strip").hover();
  await expect(list).toHaveCSS("animation-play-state", "paused");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(list).toHaveCSS("animation-name", "none");
  await expect(page.locator(".strip ul:visible")).toHaveCount(1);
  const moving = await page.evaluate(
    () =>
      document
        .getAnimations()
        .filter(({ playState }) => playState === "running").length,
  );
  expect(moving).toBe(0);
  expect(await sidewaysScroll(page)).toBe(0);
});

test("on a phone every link and button of the page is at least 44 pixels high", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/");
  const small = await page
    .locator(".home")
    .locator("a, button, input, summary")
    .evaluateAll((all) =>
      all
        .filter((element) => {
          if (element.getClientRects().length === 0) return false;
          // A link inside a sentence is as high as its line, and WCAG 2.5.8 leaves those out.
          if (element.closest("p.note, small")) return false;
          // The cover of a card makes the whole card the target.
          const target = element.matches(".cover")
            ? element.closest(".linked")
            : element;
          return (target?.getBoundingClientRect().height ?? 0) < 43.5;
        })
        .map((element) => element.outerHTML.slice(0, 120)),
    );
  expect(small).toEqual([]);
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

test("the headings are in order", async ({ page }) => {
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
