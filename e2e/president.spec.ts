import { expect, type Page, test } from "@playwright/test";
import { e2eNow } from "./fixtures";
import { databaseWithoutRecords } from "./guard";
import { lineAndWhatItTouches } from "./metro-line";
import { sidewaysScroll, storeThemeChoice } from "./pages";
import { withServer } from "./servers";

// The seed has 11 recorded documents: 10 of the current president, of which 4 are executive
// orders, and an order that the president before signed the day before the term began.

const rows = (page: Page) =>
  page.getByRole("list", { name: "Documents" }).getByRole("listitem");
const kinds = (page: Page) =>
  page.getByRole("navigation", { name: "Kind of document" });

for (const width of [1280, 390]) {
  test.describe(`at ${width} pixels`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("the page has the president's documents, newest first, with their links and notes", async ({
      page,
    }) => {
      const response = await page.goto("/president");
      expect(response?.status()).toBe(200);
      await expect(page).toHaveTitle("President | What DC Did");
      await expect(page.getByRole("main")).toContainText(
        "This page lists the documents that President Donald Trump has signed since the term began on January 20, 2025 and that the Federal Register, the government's daily journal of official documents, has published. It also counts the bills of one Congress that became law or were vetoed.",
      );
      await expect(rows(page)).toHaveCount(10);
      // One without a signing date goes by the day it was published.
      await expect(rows(page).first()).toHaveText(
        /Published\s+December 16, 2026\s+\(no signing date on this site\)\s*Memorandum/,
      );
      await expect(rows(page).nth(1)).toHaveText(
        /Signed\s+December 11, 2026\s*Executive Order 14444\s+Providing for the Closing/,
      );
      await expect(
        rows(page)
          .nth(1)
          .getByRole("link", { name: /^PDF on GovInfo\.gov: Providing/ }),
      ).toHaveAttribute("href", /^https:\/\/www\.govinfo\.gov\//);
      // The reprint of this order and the order of the president before are not there.
      await expect(
        rows(page).filter({ hasText: "Executive Order 14388" }),
      ).toHaveCount(1);
      await expect(
        rows(page).filter({ hasText: "Partial Revocation" }),
      ).toHaveCount(0);
      const notes = rows(page).last().getByText("Revokes: EO 13985");
      await expect(notes).toBeHidden();
      await rows(page).last().locator("summary").click();
      await expect(notes).toBeVisible();
      await expect(page.getByRole("contentinfo")).toContainText(
        "Sources: Congress.gov, Federal Register",
      );
    });
  });
}

test("each kind's count is the total of its list", async ({ page }) => {
  await page.goto("/president");
  const links = kinds(page).getByRole("link");
  await expect(links).toHaveText([
    /All kinds\s+10/,
    /Executive orders\s+4/,
    /Proclamations\s+1/,
    /Memorandums\s+1/,
    /Determinations\s+1/,
    /Notices\s+1/,
    /Presidential orders\s+1/,
    /Other documents\s+1/,
  ]);
  await links.nth(1).click();
  await expect(page).toHaveURL("/president?kind=executive-order#list");
  await expect(links.nth(1)).toHaveAttribute("aria-current", "true");
  await expect(rows(page)).toHaveCount(4);
  await expect(page.locator("#list .total")).toHaveText("4 executive orders");
  // An unknown kind is no filter.
  await page.goto("/president?kind=decree");
  await expect(rows(page)).toHaveCount(10);
});

test("the chart is described in words and in a table with every month", async ({
  page,
}) => {
  await page.goto("/president");
  await expect(
    page.getByRole("img", { name: /^Bar chart of the documents/ }),
  ).toHaveAttribute(
    "aria-label",
    /from January 2025 to December 2026\. .* The month with the most was December 2026, with 4: executive orders 1, proclamations 1, all other kinds 2\.$/,
  );
  await page.getByText("Every month in numbers").first().click();
  const months = page.getByRole("table").locator("tbody tr");
  await expect(months).toHaveCount(24);
  await expect(months.first()).toHaveText(
    /December 2026\s*4\s*1\s*1\s*1\s*1\s*0\s*0\s*0\s*$/,
  );
});

test("the numbers of bills lead to lists of as many", async ({ page }) => {
  for (const name of ["Became law", "Vetoed"]) {
    await page.goto("/president");
    const link = page.getByRole("main").getByRole("link", { name });
    const count = await link.locator("b").textContent();
    await link.click();
    if (count === "0") {
      await expect(page.locator("#list")).toContainText(
        "This site has no bills or resolutions",
      );
    } else {
      await expect(page.locator("#list .total")).toHaveText(
        new RegExp(`^${count} `),
      );
    }
  }
});

for (const [name, options] of [
  ["the light theme", {}],
  ["the dark theme", { dark: true }],
  ["forced colours", { forced: true }],
] as const) {
  test(`in ${name} the parts of a bar differ in fill, and the legend has the same`, async ({
    page,
  }) => {
    if ("forced" in options) {
      await page.emulateMedia({ forcedColors: "active", colorScheme: "dark" });
    }
    await page.goto("/president");
    if ("dark" in options) {
      await page.getByRole("button", { name: "Dark theme" }).click();
    }
    const styleOf = (selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((element) => {
          const { fill, stroke } = getComputedStyle(element);
          return { fill, stroke };
        });
    const chart = page.locator("svg.chart");
    await expect(chart).toBeVisible();
    const parts = ["orders", "proclamations", "others"];
    const inChart = await Promise.all(
      parts.map((part) => styleOf(`svg.chart .part.${part}`)),
    );
    const inLegend = await Promise.all(
      parts.map((part) => styleOf(`[aria-label^="Parts of"] .part.${part}`)),
    );
    expect(inLegend).toEqual(inChart);
    expect(new Set(inChart.map(({ fill }) => fill)).size).toBe(3);
    const [solid, hatched, empty] = inChart;
    expect(hatched?.fill).toContain("#hatch");
    // All have the one outline, which shows on the band where a part is empty.
    expect(new Set(inChart.map(({ stroke }) => stroke)).size).toBe(1);
    expect(empty?.stroke).toBe(solid?.fill);
    expect(empty?.stroke).not.toBe(empty?.fill);
    // The hatching is made of the other two.
    expect((await styleOf("#hatch .stripe")).fill).toBe(solid?.fill);
    expect((await styleOf("#hatch .paper")).fill).toBe(empty?.fill);
    const band = await page
      .locator(".month-band")
      .evaluate(
        (element) => getComputedStyle(element, "::before").backgroundColor,
      );
    expect(empty?.fill).toBe(band);
  });
}

const region = (page: Page, name: string) =>
  page.getByRole("region", { name, exact: true });
const wholeTerm = ["Documents in a month", "What gets signed"];

test("the large number is that of the executive orders, and leads to them", async ({
  page,
}) => {
  await page.goto("/president?kind=notice");
  // Whatever the filter.
  const number = page.getByRole("link", { name: "4 executive orders" });
  await expect(number).toHaveText("4");
  await number.click();
  await expect(page).toHaveURL("/president?kind=executive-order#list");
  await expect(rows(page)).toHaveCount(4);
  // As every link of the list does, it keeps a Congress that the address has.
  await page.goto("/president?congress=119");
  await expect(number).toHaveAttribute(
    "href",
    "/president?kind=executive-order&congress=119#list",
  );
});

test("a kind changes the chart too, and its table keeps every kind", async ({
  page,
}) => {
  await page.goto("/president?kind=executive-order");
  await expect(
    page.getByRole("img", { name: /^Bar chart of the executive orders/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("slider", { name: "Executive orders by month" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Executive orders by month" }),
  ).toBeVisible();
  await page.getByText("Every month in numbers").click();
  await expect(page.getByRole("columnheader")).toHaveCount(9);
});

test("a row is a stop with the kind as a word and a shape, and all of it leads to the document", async ({
  page,
}) => {
  await page.goto("/president");
  const row = rows(page).nth(1);
  await expect(row.locator(".label")).toHaveText("Executive Order 14444");
  await expect(row.locator(".mark .executive-order")).toBeVisible();
  const link = row.getByRole("link", { name: /^Federal Register page of/ });
  const href = await link.getAttribute("href");
  expect(href).toMatch(/^https:\/\/www\.federalregister\.gov\//);
  // On the title, which is not a link of its own.
  const box = await row.getByRole("heading").boundingBox();
  if (!box) throw new Error("no title");
  await row.getByRole("heading").scrollIntoViewIfNeeded();
  const leadsTo = await row.getByRole("heading").evaluate((title) => {
    const { x, y, width, height } = title.getBoundingClientRect();
    return document
      .elementFromPoint(x + width / 2, y + height / 2)
      ?.closest("a")?.href;
  });
  expect(leadsTo).toBe(href);
});

test("the parts about the whole term are on the first page without a filter, and give no reason", async ({
  page,
}) => {
  await page.goto("/president");
  const norm = region(page, "Documents in a month");
  await expect(norm).toContainText("The record does not say why.");
  await expect(norm).toContainText("This month so far");
  const shares = region(page, "What gets signed");
  await expect(shares.getByRole("listitem")).toHaveCount(7);
  await expect(shares.getByRole("listitem").first()).toContainText(
    /Executive orders\s*40%\s*4/,
  );
  await expect(page.locator(".sticker")).not.toHaveCount(0);
  for (const query of ["kind=notice", "page=5"]) {
    await page.goto(`/president?${query}`);
    for (const name of wholeTerm) {
      await expect(region(page, name), query).toHaveCount(0);
    }
    await expect(page.locator(".sticker"), query).toHaveCount(0);
    await page.getByText("What each kind is").click();
    await expect(page.getByText(/^Often records a decision/)).toBeVisible();
  }
  // The last of them is past the end of the list.
  await expect(page.locator("#list")).toContainText(
    "This list has no page 5. Its last page is page 1.",
  );
  await page.getByRole("link", { name: "Go to page 1" }).click();
  await expect(page).toHaveURL("/president#list");
});

for (const width of [320, 390, 820, 1280, 2560]) {
  test(`at ${width} pixels the page fits, and its line touches no text or chart`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    // With a filter there is no callout, and so no band in which the line changes sides.
    for (const [path, drawn] of [
      ["/president", 50],
      ["/president?kind=determination", 20],
    ] as const) {
      await page.goto(path);
      expect(await sidewaysScroll(page), path).toBe(0);
      const { lines, pathsWithoutPoints, touched } = await lineAndWhatItTouches(
        page,
        {
          root: ".president-page",
          charts: ".chart, .band, .month-norm li svg, .sticker",
        },
      );
      expect(pathsWithoutPoints, path).toBe(0);
      expect(lines[0]).toBeGreaterThan(6);
      expect(lines[1], path).toBeGreaterThan(drawn);
      expect(touched, path).toEqual([]);
    }
    // No word of a heading is broken.
    const broken = await page.locator(".president-page h2").evaluateAll((all) =>
      all
        .filter((heading) => {
          const words = heading.textContent?.trim().split(/\s+/) ?? [];
          const text = heading.firstChild;
          if (!(text instanceof Text)) return true;
          return words.some((word) => {
            const range = document.createRange();
            const from = text.data.indexOf(word);
            if (from < 0) return false;
            range.setStart(text, from);
            range.setEnd(text, from + word.length);
            return range.getClientRects().length > 1;
          });
        })
        .map(({ textContent }) => textContent),
    );
    expect(broken).toEqual([]);
  });
}

test("the line, the chart, and the rows are complete without scripts", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/president");
  const lanes = page.locator(".metro-lane");
  await expect(lanes).toHaveCount(2);
  for (const lane of await lanes.all()) await expect(lane).toBeVisible();
  // Out of the title, and around the chart and the shares.
  await expect(page.locator(".port.out")).toHaveCount(3);
  await expect(page.locator(".port.into")).toHaveCount(2);
  for (const row of await rows(page).all()) {
    await expect(row.locator(".mark")).toBeVisible();
  }
  await expect(page.locator(".month-band .part").first()).toBeVisible();
  await page.getByText("Every month in numbers").click();
  await expect(page.getByRole("table")).toBeVisible();
  await context.close();
});

test("with less motion asked for, nothing on the page moves", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/president");
  await rows(page).first().hover();
  expect(
    await page.evaluate(
      () =>
        document
          .getAnimations()
          .filter(({ playState }) => playState === "running").length,
    ),
  ).toBe(0);
  await expect(page.locator(".mark").first()).toHaveCSS("scale", "none");
});

test("on a phone every link and control of the page is at least 44 pixels high", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  for (const path of ["/president", "/president?kind=notice"]) {
    await page.goto(path);
    const small = await page
      .locator(".president-page")
      .locator("a, button, summary")
      .evaluateAll((all) =>
        all
          .filter((element) => {
            if (element.getClientRects().length === 0) return false;
            // A link inside a sentence is as high as its line, and WCAG 2.5.8 leaves those out.
            if (element.closest("p.note")) return false;
            return (
              element.getBoundingClientRect().height < 43.5 &&
              // The cover of a card or a row makes all of it the target.
              !(
                element.matches(".cover") &&
                (element.closest(".linked")?.getBoundingClientRect().height ??
                  0) >= 43.5
              )
            );
          })
          .map((element) => element.outerHTML.slice(0, 120)),
      );
    expect(small, path).toEqual([]);
  }
});

test("the headings of the page are in order", async ({ page }) => {
  for (const path of ["/president", "/president?kind=notice"]) {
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

test("the page ends with the next stations", async ({ page }) => {
  await page.goto("/president");
  const next = page.getByRole("navigation", { name: "Keep going" });
  await expect(next.getByRole("link")).toHaveText([
    "Nominations",
    "Agencies",
    "Courts",
  ]);
  for (const [name, url] of [
    ["Agencies", "/agencies"],
    ["Courts", "/courts"],
  ] as const) {
    await page.goto("/president");
    await next.getByRole("link", { name }).click();
    await expect(page).toHaveURL(url);
  }
});

test("without a document the page says so, and has no number, chart, or filter", async ({
  page,
}) => {
  await withServer(
    page,
    6,
    {
      DATABASE_URL: databaseWithoutRecords(process.env.E2E_DATABASE_URL ?? ""),
      E2E_NOW: e2eNow,
    },
    async (address) => {
      for (const width of [320, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const response = await page.goto(`${address}/president`);
        expect(response?.status()).toBe(200);
        await expect(page.locator(".president-page")).toContainText(
          "This site has no presidential documents from the current term yet.",
        );
        await expect(
          page.locator(".orders, .sticker, .month-band, .port.into"),
        ).toHaveCount(0);
        await expect(kinds(page)).toHaveCount(0);
        // Nothing here comes from a source yet.
        await expect(
          page.getByRole("heading", { name: "Sources" }),
        ).toHaveCount(0);
        await expect(page.getByRole("contentinfo")).not.toContainText(
          "Congress.gov",
        );
        await expect(
          page.getByRole("navigation", { name: "Keep going" }),
        ).toBeVisible();
        expect(await sidewaysScroll(page)).toBe(0);
      }
    },
  );
});

test("each chapter has its own colour in the built site", async ({ page }) => {
  await storeThemeChoice(page, "light");
  await page.goto("/president");
  const colours = await page
    .locator(".president-page .chapter")
    .evaluateAll((all) =>
      all.map(
        (chapter) => getComputedStyle(chapter, "::before").backgroundColor,
      ),
    );
  expect(colours).toEqual([
    "rgb(74, 26, 80)",
    "rgb(255, 156, 203)",
    "rgb(255, 182, 148)",
    "rgb(143, 220, 196)",
    "rgb(220, 203, 244)",
  ]);
});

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
      await page.goto("/president");
      const { sheets, changed } = await page.evaluate(async () => {
        const links = [
          ...document.querySelectorAll<HTMLLinkElement>(
            'link[rel="stylesheet"]',
          ),
        ];
        const styles = () =>
          [
            ...document.querySelectorAll(
              ".poster *, .president-page, .president-page *",
            ),
          ].flatMap((element) =>
            [undefined, "::before", "::after"].map((pseudo) => {
              const style = getComputedStyle(element, pseudo);
              return {
                name: `${element.tagName}.${element.getAttribute("class")}${pseudo ?? ""}`,
                values: new Map(
                  [...style].map((name) => [
                    name,
                    style.getPropertyValue(name),
                  ]),
                ),
              };
            }),
          );
        const before = styles();
        // Moving a link would load it again, so the files are copied in the other order.
        const texts = await Promise.all(
          links.map(async ({ href }) => (await fetch(href)).text()),
        );
        for (const link of links) link.disabled = true;
        document.adoptedStyleSheets = texts.toReversed().map((text) => {
          const sheet = new CSSStyleSheet();
          sheet.replaceSync(text);
          return sheet;
        });
        const after = styles();
        return {
          sheets: links.length,
          changed: [
            ...new Set(
              before.flatMap(({ name, values }, index) =>
                [...values]
                  .filter(
                    ([property, value]) =>
                      after[index]?.values.get(property) !== value,
                  )
                  .map(
                    ([property, value]) =>
                      `${name} ${property}: ${value} or ${after[index]?.values.get(property)}`,
                  ),
              ),
            ),
          ],
        };
      });
      expect(sheets).toBeGreaterThan(3);
      expect(changed, `${theme} at ${width}`).toEqual([]);
    }
  }
});

test("a rule of the page and one of its parts do not decide by their order", async ({
  page,
}) => {
  await page.goto("/president");
  // Each of these has two rules from different files, which the build can join in any order.
  const sizes = await page.evaluate(() => {
    const rem = Number.parseFloat(
      getComputedStyle(document.documentElement).fontSize,
    );
    const of = (selector: string, property: string) => {
      const element = document.querySelector(selector);
      if (!element) throw new Error(`The page has no ${selector}`);
      const size = getComputedStyle(element).getPropertyValue(property);
      return Math.round((100 * Number.parseFloat(size)) / rem) / 100;
    };
    return [
      of(".president-page .metro", "padding-top"),
      of(".president-page .sources h2", "font-size"),
    ];
  });
  expect(sizes).toEqual([2.6, 1.6]);
});

test("a page 699.33 pixels wide, as a zoomed one can be, has the chart of a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 720, height: 900 });
  await page.goto("/president");
  const numbers = page.locator(".month-band .count:visible");
  for (const [width, count] of [
    [699.33, 1],
    // All but that of the newest month, if it has no document yet.
    [700, await page.locator(".month-band .count").count()],
  ] as const) {
    const measured = await page
      .locator(".president-page")
      .evaluate((element, wide) => {
        if (!(element instanceof HTMLElement)) throw new Error("No page");
        element.style.width = `${wide}px`;
        return element.getBoundingClientRect().width;
      }, width);
    expect(measured).toBeCloseTo(width, 1);
    await expect(numbers).toHaveCount(count);
  }
});

test("later in the term the years under the chart stay on the page and apart", async ({
  page,
}) => {
  for (const clock of ["2027-03-15", "2028-06-15"]) {
    await withServer(
      page,
      7,
      {
        DATABASE_URL: process.env.E2E_DATABASE_URL ?? "",
        E2E_NOW: `${clock}T12:00:00Z`,
      },
      async (address) => {
        for (const width of [320, 390, 699, 700, 1280]) {
          await page.setViewportSize({ width, height: 900 });
          await page.goto(`${address}/president`);
          const years = await page
            .locator(".month-band .year:visible")
            .evaluateAll((all) =>
              all.map((year) => {
                const { left, right } = year.getBoundingClientRect();
                return { year: year.textContent, left, right };
              }),
            );
          const at = `${clock} at ${width}`;
          expect(years.at(-1)?.year, at).toBe(clock.slice(0, 4));
          expect(years.length, at).toBe(Number(clock.slice(0, 4)) - 2024);
          for (const [index, { left, right }] of years.entries()) {
            expect(left, at).toBeGreaterThan(years[index - 1]?.right ?? 0);
            expect(right, at).toBeLessThanOrEqual(width);
          }
        }
      },
    );
  }
});

test("on a phone the chart has one number, also where several months have the most documents", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto("/president?kind=executive-order");
  // The seed has months that share the largest number.
  expect(await page.locator(".month-band .tower.most").count()).toBeGreaterThan(
    1,
  );
  await expect(page.locator(".month-band .count:visible")).toHaveCount(1);
});

for (const width of [320, 390, 1280]) {
  test(`at ${width} pixels a month with three digits has room for its number beside the median`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/president");
    const norm = region(page, "Documents in a month");
    const room = await norm.locator("ul").boundingBox();
    if (!room) throw new Error("not on the page");
    // The largest month is at this place on the scale, whatever its number.
    const number = norm.locator('li svg text[x="82%"]').first();
    await number.evaluate((text) => {
      text.textContent = "888";
    });
    const largest = await number.boundingBox();
    if (!largest) throw new Error("not on the page");
    expect(largest.x + largest.width).toBeLessThanOrEqual(room.x + room.width);
    // And a small one below the median is near the start of it.
    await number.evaluate((text) => {
      text.textContent = "88";
      text.setAttribute("x", "17%");
      text.setAttribute("dx", "-24");
      text.classList.add("below");
    });
    const least = await norm.locator('li svg text[x="17%"]').boundingBox();
    expect(least?.x).toBeGreaterThanOrEqual(0);
    await page.goto("/president");
    await number.evaluate((text) => {
      text.textContent = "888";
    });
    const { touched } = await lineAndWhatItTouches(page, {
      root: ".president-page",
      charts: ".month-norm li svg",
    });
    expect(touched).toEqual([]);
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
      for (const path of ["/president", "/president?kind=proclamation"]) {
        await page.goto(path);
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
          // The mark of an outside link has the colour of the link.
          const known = new Set(["none", ink, paper, colourOf("LinkText")]);
          const shapes = [
            ...document.querySelectorAll(
              ".president-page :is(rect, circle, line, path, text)",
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
                        `${shape.closest("section, nav, .month-band")?.className} ${shape.tagName}.${shape.parentElement?.getAttribute("class")} ${colour}`,
                    );
                }),
              ),
            ],
          };
        });
        expect(ink).not.toBe(paper);
        expect(drawn, path).toBeGreaterThan(70);
        expect(strange, path).toEqual([]);
        // The shape of an executive order is solid, and that of a proclamation is not.
        const chips = kinds(page);
        for (const [kind, fill] of [
          ["executive-order", ink],
          ["proclamation", paper],
        ] as const) {
          const shape = chips.locator(`.${kind} path`);
          await expect(shape).toHaveCSS("fill", fill);
          await expect(shape).toHaveCSS("stroke", ink);
        }
      }
    });
  }
}

for (const theme of ["light", "dark"] as const) {
  test(`in the ${theme} theme what is hollow has the colour behind it`, async ({
    page,
  }) => {
    await storeThemeChoice(page, theme);
    await page.goto("/president?kind=proclamation");
    const chip = kinds(page).locator("a[aria-current]");
    const behind = await chip.evaluate(
      (link) => getComputedStyle(link).backgroundColor,
    );
    await expect(chip.locator("path")).toHaveCSS("fill", behind);
    await page.goto("/president");
    const colours = await page.evaluate(() => {
      const of = (selector: string, pseudo?: string) => {
        const element = document.querySelector(selector);
        if (!element) throw new Error(`The page has no ${selector}`);
        return getComputedStyle(element, pseudo);
      };
      return {
        page: of("body").backgroundColor,
        row: of('ul[aria-label^="Documents"] .kind-mark.proclamation path')
          .fill,
        chip: of('nav[aria-label="Kind of document"] a:has(.proclamation)')
          .backgroundColor,
        inChip: of('nav[aria-label="Kind of document"] .proclamation path')
          .fill,
        shares: of(".shares", "::before").backgroundColor,
        inShares: of(".shares .proclamation path").fill,
        norm: of(".month-norm", "::before").backgroundColor,
        middle: of(".month-norm circle.middle").fill,
        key: of(".month-norm .median i").backgroundColor,
        bills: of(".bills", "::before").backgroundColor,
        branch: of(".bills li circle").fill,
      };
    });
    expect(colours.row).toBe(colours.page);
    expect(colours.inChip).toBe(colours.chip);
    expect(colours.inShares).toBe(colours.shares);
    expect(colours.middle).toBe(colours.norm);
    expect(colours.key).toBe(colours.norm);
    expect(colours.branch).toBe(colours.bills);
  });
}
