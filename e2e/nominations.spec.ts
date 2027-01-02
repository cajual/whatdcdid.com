import { expect, type Page, test } from "@playwright/test";
import { e2eNow } from "./fixtures";
import { databaseWithoutRecords } from "./guard";
import { lineAndWhatItTouches } from "./metro-line";
import { sidewaysScroll, storeThemeChoice } from "./pages";
import { withServer } from "./servers";
import { stylesInTheOtherOrder } from "./stylesheet-order";

const list = (page: Page) => page.locator("#list");
const rows = (page: Page) =>
  list(page).getByRole("list", { name: "Nominations" }).locator(":scope > li");
const outcomes = (page: Page) =>
  page.getByRole("navigation", { name: "Outcomes in numbers" });
const total = (page: Page) => page.locator(".poster .number");

test("the outcomes add up to all civilian nominations, and each leads to its list", async ({
  page,
}) => {
  await page.goto("/nominations");
  await expect(page).toHaveTitle("Nominations, 119th Congress | What DC Did");
  await expect(total(page)).toHaveText("98");
  const parts = (
    await outcomes(page).locator(".count b").allTextContents()
  ).map(Number);
  expect(parts).toEqual([7, 1, 1, 1, 84, 1, 2, 1]);
  expect(parts.reduce((sum, count) => sum + count, 0)).toBe(98);
  await expect(list(page)).toContainText("98 civilian nominations");
  for (const [index, count] of parts.entries()) {
    await outcomes(page).getByRole("link").nth(index).click();
    await expect(list(page)).toContainText(
      `${count} civilian ${count === 1 ? "nomination" : "nominations"}`,
    );
    await expect(rows(page)).toHaveCount(Math.min(count, 50));
  }
  await expect(page.getByRole("main")).not.toContainText(/null|undefined|NaN/);
  await expect(page.getByRole("contentinfo")).toContainText("Congress.gov");
});

test("keeps military nominations apart and out of the list", async ({
  page,
}) => {
  await page.goto("/nominations");
  const military = page.locator("section").filter({
    has: page.getByRole("heading", { name: "Military nominations" }),
  });
  await expect(military.locator(".total")).toHaveText("2");
  await expect(page.getByText("PN90007")).toHaveCount(0);
});

test("a confirmation links to the vote that this site has, and no other", async ({
  page,
}) => {
  await page.goto("/nominations?outcome=rejected");
  await expect(rows(page)).toContainText("Senate vote 90999");
  await expect(rows(page).getByRole("link", { name: /vote/ })).toHaveCount(0);

  await page.goto("/nominations?outcome=confirmed");
  const row = rows(page).filter({ hasText: /PN90001\b/ });
  await expect(row).toContainText("December 10, 2026");
  await row.getByRole("link", { name: "Senate vote 90001" }).click();
  await expect(page).toHaveURL("/votes/119/senate/2/90001");
  await expect(page.getByRole("main")).toContainText("Test Nominee, of Ohio");
});

test("a row has every post, and a list its people", async ({ page }) => {
  await page.goto("/nominations?outcome=returned");
  await expect(rows(page).locator(".title")).toHaveText([
    "Test Governor",
    "Test Alternate Governor",
  ]);
  await page.goto("/nominations?outcome=list");
  await expect(rows(page)).toContainText(
    "The following-named Test Members of the Service: 139 people",
  );
});

test("says how many wait for their details", async ({ page }) => {
  await page.goto("/nominations?outcome=waiting");
  await expect(page.getByRole("main")).toContainText(
    "2 nominations wait for an update",
  );
  // One of them was confirmed when it was last loaded, which can be out of date.
  await expect(rows(page)).toHaveCount(2);
  for (const row of await rows(page).all()) {
    await expect(row).toContainText("Waiting for an update");
    await expect(row).not.toContainText(/after it was received/);
  }
});

test("leads with the figures and a bar of the outcomes that this site has read", async ({
  page,
}) => {
  await page.goto("/nominations");
  await expect(
    page.getByRole("img", {
      name: /^94 civilian nominations whose outcome this site has read\. Confirmed: 7, 7\.4%\./,
    }),
  ).toBeVisible();
  await expect(page.locator(".stat").first()).toContainText(
    "Confirmed, 7.4% of the 94 whose outcome this site has read",
  );
  const main = page.getByRole("main");
  await expect(main).toContainText(
    "The whole bar is the 94 civilian nominations whose outcome this site has read. Not in it: 1 list of people, 2 waiting for an update, and 1 no longer listed.",
  );
  await expect(main).toContainText(
    "In the bar, “Rejected” (1.1%), “Withdrawn” (1.1%), and “Returned” (1.1%) are drawn wider than their shares",
  );
  // No share for those whose outcome this site does not state.
  for (const name of [
    "Lists of people",
    "Waiting for an update",
    "No longer listed",
  ]) {
    await expect(
      outcomes(page).getByRole("listitem").filter({ hasText: name }),
    ).not.toContainText("%");
  }
  await page.goto("/nominations?organization=Test+Bank");
  await expect(main).not.toContainText("drawn wider");
  await expect(main).not.toContainText("Not in it");
});

test("says whose days the chart counts, without a middle for so few", async ({
  page,
}) => {
  await page.goto("/nominations");
  const days = page.locator("section").filter({
    has: page.getByRole("heading", { name: "How long a confirmation took" }),
  });
  await expect(days).toContainText(
    "Counts the 7 civilian nominations that this site has recorded as confirmed; lists of people are not in it, nor are 2 waiting for an update and 1 no longer listed.",
  );
  await expect(days.locator(".stat")).toHaveText(
    /^98 days\s*Half of those recorded as confirmed took this long or less$/,
  );
  await expect(days.locator(".half-label")).toHaveText("Half by day 98");
  await page.goto("/nominations?organization=Test+Commission");
  await expect(days).toContainText("The one confirmation took 60 days.");
  await expect(days).toContainText(
    "Counts the 1 civilian nomination under Test Commission that this site has recorded as confirmed; lists of people are not in it.",
  );
  await expect(page.getByRole("main")).not.toContainText(/\bhalf\b/i);
});

test("the two facts are on the first page of all nominations", async ({
  page,
}) => {
  const facts = page.locator(".sticker");
  await page.goto("/nominations");
  await expect(facts).toHaveText([
    /192 days\s+is the longest that a confirmation recorded here took\. Half took 98 days or less\./,
    /2\s+civilian nominations are recorded here as confirmed in one Senate vote, number 90997 on September 15, 2026\. No other vote here has as many\./,
  ]);
  for (const query of ["page=2", "outcome=confirmed"]) {
    await page.goto(`/nominations?${query}`);
    await expect(rows(page).first()).toBeVisible();
    await expect(facts, query).toHaveCount(0);
  }
});

test("says what the last run could not read, and no more than the page has", async ({
  page,
}) => {
  await page.goto("/nominations");
  const main = page.getByRole("main");
  await expect(main).toContainText(
    "Up to 1 entry in Congress.gov's list could not be read, counted over every Congress on this site",
  );
  await expect(main).toContainText(
    "For up to 1 of those, Congress.gov's details were behind its own list",
  );
  // None of these waits.
  await page.goto("/nominations?organization=Test+Bank");
  await expect(main).not.toContainText("behind its own list");
});

test("keeps what was chosen when nothing matches it", async ({ page }) => {
  await page.goto("/nominations?outcome=rejected&organization=Air+Force");
  await expect(list(page)).toContainText(
    "This site has no civilian nominations that match these filters.",
  );
  await expect(outcomes(page).locator("[aria-current]")).toContainText(
    "Rejected",
  );
  await expect(
    page
      .getByRole("navigation", { name: "Outcome", exact: true })
      .locator("[aria-current]"),
  ).toHaveText("Rejected");
  await expect(
    page
      .getByRole("navigation", { name: "Organization" })
      .locator("[aria-current]"),
  ).toHaveText(/Air Force\s*0/);
  await expect(
    page.getByRole("combobox", { name: /^Organization/ }),
  ).toHaveValue("Air Force");
  await expect(page.getByRole("main")).not.toContainText(/null|undefined|NaN/);
});

test("text that is no organization of the record is not shown as one", async ({
  page,
}) => {
  await page.goto("/nominations?organization=Nobody+At+All");
  const main = page.getByRole("main");
  await expect(main).toContainText("That organization is not in the record.");
  await expect(main).not.toContainText("Nobody At All");
  expect(await page.content()).not.toContain("Nobody");
  await expect(list(page)).toContainText("98 civilian nominations");
  await expect(
    page.getByRole("combobox", { name: /^Organization/ }),
  ).toHaveValue("");
  await page.goto("/nominations");
  await expect(main).not.toContainText("That organization");
});

test("one that left the list while it waited says so, without an outcome", async ({
  page,
}) => {
  await page.goto("/nominations?outcome=unlisted");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("PN90010");
  await expect(rows(page)).toContainText("No longer listed");
  await expect(rows(page)).not.toContainText("Waiting");
  await expect(outcomes(page)).toContainText(
    "No longer in Congress.gov's list. This site shows what it last loaded.",
  );
});

for (const [from, name, to = "/nominations?congress=119"] of [
  // The page on agencies reads no data, so the page it leads to chooses the Congress.
  ["/agencies", "Keep exploring", "/nominations"],
  ["/president", "Keep going"],
  ["/", undefined],
  ["/votes?kind=nomination", "Keep going"],
  ["/members?congress=119", "Congress line"],
] as const) {
  test(`${from} leads to the nominations`, async ({ page }) => {
    await page.goto(from);
    const where = name ? page.getByRole("navigation", { name }) : page;
    await where.getByRole("link", { name: "Nominations", exact: true }).click();
    await expect(page).toHaveURL(to);
  });
}

test("the page stands under the president, and the cards of the party votes do not lead to it", async ({
  page,
}) => {
  await page.goto("/nominations");
  const steps = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(steps.getByRole("listitem")).toHaveText([
    "President",
    "Nominations",
  ]);
  await page.goto("/votes/parties");
  const cards = page.getByRole("navigation", { name: "Keep exploring" });
  await expect(cards.getByRole("link").first()).toBeVisible();
  await expect(
    cards.getByRole("link", { name: "Nominations", exact: true }),
  ).toHaveCount(0);
});

test("a row leads to others with its organization or its outcome", async ({
  page,
}) => {
  await page.goto("/nominations?outcome=returned");
  await rows(page).getByRole("link", { name: "Test Bank" }).click();
  await expect(page).toHaveURL(
    "/nominations?congress=119&outcome=returned&organization=Test+Bank#list",
  );
  await page
    .getByRole("link", { name: "Remove the filter Outcome: Returned" })
    .click();
  await expect(page).toHaveURL(
    "/nominations?congress=119&organization=Test+Bank#list",
  );
});

test("the page leads on to the Senate's votes on nominations", async ({
  page,
}) => {
  await page.goto("/nominations");
  await page.getByRole("link", { name: "Senate votes on nominations" }).click();
  await expect(page).toHaveURL(
    "/votes?congress=119&chamber=senate&kind=nomination",
  );
  await expect(page.getByRole("main")).toContainText("Test Nominee, of Ohio");
});

test("the filter on the organization keeps the outcome", async ({ page }) => {
  await page.goto("/nominations?outcome=returned");
  await page
    .getByRole("combobox", { name: /^Organization/ })
    .selectOption("Test Bank");
  await page.getByRole("button", { name: "Apply filter" }).click();
  await expect(page).toHaveURL(
    "/nominations?congress=119&outcome=returned&organization=Test+Bank#list",
  );
  await expect(rows(page)).toHaveCount(1);
  await expect(outcomes(page).locator(".count b")).toHaveText(["1"]);
});

test("the choices above the list change the outcome and keep the organization", async ({
  page,
}) => {
  await page.goto("/nominations?organization=Test+Bank");
  const choices = page.getByRole("navigation", {
    name: "Outcome",
    exact: true,
  });
  await expect(choices.locator("[aria-current]")).toHaveText("All");
  await choices.getByRole("link", { name: "Returned" }).click();
  await expect(page).toHaveURL(
    "/nominations?congress=119&outcome=returned&organization=Test+Bank#list",
  );
  await expect(choices.locator("[aria-current]")).toHaveText("Returned");
});

test("the keys move through the days of the chart", async ({ page }) => {
  await page.goto("/nominations");
  const chart = page.getByRole("slider", {
    name: "Nominations confirmed, by the days it took",
  });
  await chart.focus();
  await expect(chart).toHaveAttribute(
    "aria-valuetext",
    "180 to 209 days, Confirmed: 1",
  );
  await page.keyboard.press("ArrowLeft");
  await expect(chart).toHaveAttribute(
    "aria-valuetext",
    "150 to 179 days, Confirmed: 0",
  );
});

test("pages through the list, and says when there is no such page", async ({
  page,
}) => {
  await page.goto("/nominations");
  await expect(rows(page)).toHaveCount(50);
  await page.getByRole("link", { name: "Next page" }).click();
  await expect(rows(page)).toHaveCount(48);
  await page.goto("/nominations?page=9");
  await expect(list(page)).toContainText(
    "This list has no page 9. Its last page is page 2.",
  );
  await page.goto("/nominations?organization=Air+Force");
  await expect(list(page)).toContainText(
    "This site has no civilian nominations that match these filters.",
  );
});

// With everything, without a chart or a vote, with nothing found, and past the end of the list.
const states = [
  "/nominations",
  "/nominations?outcome=returned&organization=Test+Bank",
  "/nominations?outcome=rejected&organization=Air+Force",
  "/nominations?organization=Air+Force",
  "/nominations?page=9",
];

for (const width of [320, 390, 820, 1280, 2560]) {
  test(`at ${width} pixels the page fits, and its line touches no text or chart`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const path of states) {
      await page.goto(path);
      if (path === "/nominations") {
        // What only a record with several confirmations has, so that the checks below cover it.
        await expect(page.locator(".sticker")).toHaveCount(2);
        await expect(page.locator(".time-band .half")).toHaveCount(1);
        await expect(
          page.getByRole("list", { name: "Nominations, continued" }),
        ).toHaveCount(1);
      }
      expect(await sidewaysScroll(page), path).toBe(0);
      const { lines, pathsWithoutPoints, touched } = await lineAndWhatItTouches(
        page,
        {
          root: ".nominations-page",
          charts: ".bar, .chart, .organizations svg, .sticker",
          joint: 2,
        },
      );
      expect(pathsWithoutPoints, path).toBe(0);
      expect(lines[0], path).toBeGreaterThan(5);
      expect(lines[1], path).toBeGreaterThan(5);
      expect(touched, path).toEqual([]);
      // Each opening that the line goes into has one that it comes out of, besides the first.
      const into = await page.locator(".port.into").count();
      await expect(page.locator(".port.out"), path).toHaveCount(into + 1);
      // No word of a heading is broken.
      const broken = await page
        .locator(".nominations-page h2")
        .evaluateAll((all) =>
          all.flatMap((heading) => {
            const text = heading.firstChild as Text;
            return [...text.data.matchAll(/\S+/g)]
              .filter(({ 0: word, index }) => {
                const range = document.createRange();
                range.setStart(text, index);
                range.setEnd(text, index + word.length);
                return range.getClientRects().length > 1;
              })
              .map(([word]) => word);
          }),
        );
      expect(broken, path).toEqual([]);
    }
  });
}

/** The lines of the title's text that reach into the box of the picture beside it. */
const textUnderThePicture = (page: Page) =>
  page.locator(".poster").evaluate((head) => {
    const picture = head.querySelector(".dome img")?.getBoundingClientRect();
    if (!picture) throw new Error("The title has no picture");
    const found: string[] = [];
    const walker = document.createTreeWalker(head, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const { left, right, top, bottom } of range.getClientRects()) {
        if (
          right > picture.left &&
          left < picture.right &&
          bottom > picture.top &&
          top < picture.bottom
        )
          found.push(node.textContent.trim().slice(0, 40));
      }
    }
    return found;
  });
// On a narrower page the picture stands beside the number's label, and the number over it.
const widthsBesideThePicture = [700, 820, 1024, 1200, 1280];

test("the picture covers no text of the title", async ({ page }) => {
  for (const width of widthsBesideThePicture) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/nominations");
    expect(await textUnderThePicture(page), `at ${width}`).toEqual([]);
  }
});

test("long numbers stay on a narrow page", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto("/nominations?organization=Test+Bank");
  for (const [selector, text] of [
    [".poster .number", "12,345"],
    [".outcomes .count b", "12,345"],
    [".organizations .row .count", "12,345"],
    [".military .stat b", "12,345"],
    [
      ".organizations .row .label",
      "Federal Retirement Thrift Investment Board of Governors",
    ],
  ] as const) {
    const element = page.locator(selector).last();
    await element.evaluate((node, words) => {
      node.textContent = words;
    }, text);
    const box = await element.boundingBox();
    if (!box) throw new Error(`The page has no ${selector}`);
    expect(box.x, selector).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, selector).toBeLessThanOrEqual(320);
  }
  expect(await sidewaysScroll(page)).toBe(0);
});

test("the line, the charts, and the rows are complete without scripts", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/nominations");
  await expect(page.locator(".port.into")).toHaveCount(2);
  await expect(page.locator(".bar rect").first()).toBeVisible();
  await expect(page.locator(".chart rect").first()).toBeVisible();
  for (const mark of await rows(page).locator(".at").all()) {
    await expect(mark).toBeVisible();
  }
  await page.getByText("Every group in numbers").click();
  await expect(page.getByRole("table")).toBeVisible();
  await context.close();
});

test("with less motion asked for, nothing on the page moves", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/nominations");
  await rows(page).first().hover();
  expect(
    await page.evaluate(
      () =>
        document
          .getAnimations()
          .filter(({ playState }) => playState === "running").length,
    ),
  ).toBe(0);
});

test("on a phone every link and control of the page is at least 44 pixels high", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  for (const path of states) {
    await page.goto(path);
    const small = await page
      .locator(".nominations-page")
      .locator("a, button, summary, select")
      .evaluateAll((all) =>
        all
          .filter((element) => {
            // A link inside a sentence is as high as its line, and WCAG 2.5.8 leaves those out.
            if (
              element.closest("p.note") ||
              element.matches("p > a:only-child")
            )
              return false;
            const target = element.matches(".cover")
              ? element.closest(".linked")
              : element;
            return (target?.getBoundingClientRect().height ?? 0) < 43.5;
          })
          .map((element) => element.outerHTML.slice(0, 120)),
      );
    expect(small, path).toEqual([]);
  }
});

test("the headings of the page are in order", async ({ page }) => {
  for (const path of states) {
    await page.goto(path);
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
});

test("without a nomination the page says so, and has no number, chart, or filter", async ({
  page,
}) => {
  await withServer(
    page,
    11,
    {
      DATABASE_URL: databaseWithoutRecords(process.env.E2E_DATABASE_URL ?? ""),
      E2E_NOW: e2eNow,
    },
    async (address) => {
      for (const width of [320, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const response = await page.goto(`${address}/nominations`);
        expect(response?.status()).toBe(200);
        await expect(page.locator(".nominations-page")).toContainText(
          "The 119th Congress began on January 3, 2025, and this site has no records from it yet.",
        );
        await expect(
          page.locator(".number, .bar, .chart, .sticker, .port.into, #list"),
        ).toHaveCount(0);
        await expect(page.locator(".port.out")).toHaveCount(1);
        // Nothing here comes from a source yet, and the Senate has no vote to lead to.
        await expect(
          page.getByRole("heading", { name: "Sources" }),
        ).toHaveCount(0);
        await expect(page.getByRole("contentinfo")).not.toContainText(
          "Congress.gov",
        );
        await expect(
          page
            .getByRole("navigation", { name: "Keep going" })
            .getByRole("link"),
        ).toHaveText(["President", "Agencies", "Roll-call votes"]);
        expect(await sidewaysScroll(page)).toBe(0);
      }
      // Without the number the picture stands higher.
      for (const width of widthsBesideThePicture) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`${address}/nominations`);
        expect(await textUnderThePicture(page), `at ${width}`).toEqual([]);
      }
    },
  );
});

for (const theme of ["light", "dark"] as const) {
  test(`in the ${theme} theme each part has its colour, and what is hollow shows it`, async ({
    page,
  }) => {
    await storeThemeChoice(page, theme);
    await page.goto("/nominations?outcome=no-final-action");
    const colours = await page.evaluate(() => {
      const of = (selector: string, pseudo?: string) => {
        const element = document.querySelector(selector);
        if (!element) throw new Error(`The page has no ${selector}`);
        return getComputedStyle(element, pseudo);
      };
      return {
        parts: [...document.querySelectorAll(".nominations-page .chapter")].map(
          (part) => getComputedStyle(part, "::before").backgroundColor,
        ),
        page: of("body").backgroundColor,
        inRow: of("#list .at .nomination-ground").fill,
        inBar: of('.bar [data-nomination="no-final-action"] rect').fill,
        inLink: of(".outcomes li:not([data-chosen]) .nomination-ground").fill,
        chosen: of(".outcomes [data-chosen]").backgroundColor,
        inChosen: of(".outcomes [data-chosen] .nomination-ground").fill,
      };
    });
    const [outcomes] = colours.parts;
    expect(colours.parts).toHaveLength(4);
    // In the dark theme the last has the grey of the one before it.
    expect(new Set(colours.parts.slice(0, 3)).size).toBe(3);
    if (theme === "light") {
      expect(colours.parts).toEqual([
        "rgb(255, 182, 148)",
        "rgb(74, 26, 80)",
        "rgb(143, 220, 196)",
        "rgb(220, 203, 244)",
      ]);
    }
    expect(colours.inRow).toBe(colours.page);
    expect(colours.inBar).toBe(outcomes);
    expect(colours.inLink).toBe(outcomes);
    expect(colours.inChosen).toBe(colours.chosen);
  });
}

for (const colorScheme of ["light", "dark"] as const) {
  // The system's colours do not follow the theme that the reader chose for the site.
  for (const theme of ["light", "dark"] as const) {
    test(`in ${colorScheme} forced colours with the ${theme} theme every drawing has the colours of the system`, async ({
      page,
    }) => {
      await storeThemeChoice(page, theme);
      await page.emulateMedia({ forcedColors: "active", colorScheme });
      await page.goto("/nominations?outcome=confirmed");
      const { ink, paper, drawn, strange } = await page.evaluate(() => {
        const colourOf = (colour: string) => {
          const probe = document.createElement("i");
          probe.style.cssText = `forced-color-adjust: none; color: ${colour}`;
          document.body.append(probe);
          const { color } = getComputedStyle(probe);
          probe.remove();
          return color;
        };
        const ink = colourOf("CanvasText");
        const paper = colourOf("Canvas");
        // The arrow on a button has the colour of the link.
        const known = new Set(["none", ink, paper, colourOf("LinkText")]);
        const shapes = [
          ...document.querySelectorAll(
            ".nominations-page :is(rect, circle, line, path, text)",
          ),
        ];
        return {
          ink,
          paper,
          drawn: shapes.length,
          strange: [
            ...new Set(
              shapes.flatMap((shape) => {
                const { fill, stroke } = getComputedStyle(shape);
                return [fill, stroke]
                  .filter(
                    (colour) =>
                      !known.has(colour) && !colour.startsWith("url("),
                  )
                  .map(
                    (colour) =>
                      `${shape.tagName}.${shape.getAttribute("class")} ${colour}`,
                  );
              }),
            ),
          ],
        };
      });
      expect(ink).not.toBe(paper);
      expect(drawn).toBeGreaterThan(30);
      expect(strange).toEqual([]);
      const bar = page.locator(".bar");
      await expect(bar).toHaveCSS("background-color", paper);
      await expect(bar).toHaveCSS("border-top-color", ink);
      // The chosen outcome keeps an edge, and no other has one that shows.
      const edge = (selector: string) =>
        page
          .locator(`.outcomes ${selector}`)
          .first()
          .evaluate((item) => getComputedStyle(item).borderTopColor);
      expect(await edge("[data-chosen]")).toBe(ink);
      expect(await edge("li:not([data-chosen])")).toBe(paper);
    });
  }
}

test("no style of the page depends on the order in which the built site loads its stylesheets", async ({
  page,
}) => {
  // Reads every computed style of every element eight times, which takes GitHub's runner
  // longer than the usual limit.
  test.slow();
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ["light", "dark"] as const) {
      await storeThemeChoice(page, theme);
      for (const [path, selector] of [
        // Few rows, and every part of the page but the facts.
        [
          "/nominations?outcome=confirmed",
          ".poster *, .nominations-page, .nominations-page *",
        ],
        ["/nominations", ".with-fact, .fact, .fact *"],
      ] as const) {
        await page.goto(path);
        const { sheets, changed } = await stylesInTheOtherOrder(page, selector);
        expect(sheets).toBeGreaterThan(3);
        expect(changed, `${path}, ${theme} at ${width}`).toEqual([]);
      }
    }
  }
});
