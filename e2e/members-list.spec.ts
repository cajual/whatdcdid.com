import { expect, type Page, test } from "@playwright/test";
import { e2eNow } from "./fixtures";
import { databaseWithoutRecords } from "./guard";
import { lineAndWhatItTouches } from "./metro-line";
import { sidewaysScroll, storeThemeChoice } from "./pages";
import { withServer } from "./servers";
import { stylesInTheOtherOrder } from "./stylesheet-order";

// The look of the members list and the parts around its rows. The rows, the figures, and the
// filters are in members.spec.ts.

const paths = [
  "/members",
  "/members?state=WY",
  "/members?chamber=senate&state=GU",
];

// A week after the 119th Congress ended. None of its members can be missing then, so the page has
// its callouts.
const afterTheEnd = {
  DATABASE_URL: process.env.E2E_DATABASE_URL ?? "",
  E2E_NOW: "2027-01-10T12:00:00Z",
};

const charts = ".chambers svg, .sticker, .group .stop, nav li a";

async function expectFreeLine(page: Page, at: string) {
  const { lines, pathsWithoutPoints, touched } = await lineAndWhatItTouches(
    page,
    { root: ".members-page", charts },
  );
  expect(pathsWithoutPoints, at).toBe(0);
  expect(lines[0], at).toBeGreaterThan(5);
  expect(touched, at).toEqual([]);
}

test("the number in the title is that of the list, and follows the filters", async ({
  page,
}) => {
  for (const [query, text] of [
    [
      "",
      /^\s*14\s+members loaded so far\s+1 of them no longer holds the seat shown\.\s*$/,
    ],
    ["?chamber=house", /^\s*13\s+members loaded so far\s+2 of them/],
    ["?state=PA", /^\s*2\s+members loaded so far\s*$/],
    ["?state=GU", /^\s*0\s+members loaded so far\s*$/],
  ] as const) {
    await page.goto(`/members${query}`);
    await expect(page.locator(".matching"), query).toHaveText(text);
  }
});

test("a letter leads to the members whose last name starts with it", async ({
  page,
}) => {
  await page.goto("/members");
  const letters = page.getByRole("navigation", {
    name: "First letter of the last name",
  });
  await expect(letters.getByRole("link")).toHaveText([
    "A",
    "B",
    "F",
    "G",
    "H",
    "J",
    "M",
    "N",
    "S",
  ]);
  await letters.getByRole("link", { name: "S", exact: true }).click();
  await expect(page).toHaveURL("/members#letter-S");
  const list = page.getByRole("list", { name: "Members, S" });
  await expect(list.getByRole("link")).toHaveText([
    "Test Senator",
    "Darren Soto",
    "Thomas R. Suozzi",
  ]);
  await expect(list).toBeInViewport();
});

for (const width of [320, 390, 820, 1280, 2560]) {
  test(`at ${width} pixels the page fits, and its line touches no text or chart`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const path of paths) {
      await page.goto(path);
      expect(await sidewaysScroll(page), path).toBe(0);
      await expectFreeLine(page, path);
    }
  });
}

test("after the Congress the page has its callout and the switch, and still fits", async ({
  page,
}) => {
  test.slow();
  await withServer(page, 9, afterTheEnd, async (address) => {
    for (const width of [320, 390, 820, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      // The Congress in session has no member yet, so the page shows the one before.
      await page.goto(`${address}/members`);
      await expect(page.locator(".earlier")).toContainText(
        "This site has no members from it yet, so these are from the 119th Congress.",
      );
      await expect(page.locator(".matching")).toHaveText(
        /^\s*14\s+members\s*$/,
      );
      await expect(page.locator(".sticker")).toHaveText(
        /Did you know\s+1\s+member served in both the House and the Senate during the 119th Congress: Kevin Hern\./,
      );
      expect(await sidewaysScroll(page)).toBe(0);
      await expectFreeLine(page, `${width}`);
    }
    // Every link of the page keeps the Congress that it is about.
    await page.goto(`${address}/members?congress=119&state=WY`);
    const hrefs = await page
      .locator('.members-page a[href*="?"]:not([target])')
      .evaluateAll((all) => all.map((link) => link.getAttribute("href") ?? ""));
    expect(hrefs.length).toBeGreaterThan(5);
    expect(hrefs.filter((href) => !/congress=119\b/.test(href))).toEqual([
      "?congress=120&state=WY",
    ]);
    await page.goto(`${address}/members?congress=120&state=WY`);
    await expect(page.locator(".members-page")).toContainText(
      "The 120th Congress began on January 3, 2027, and this site has no records from it yet.",
    );
    await expect(page.locator(".port.into, .matching, .sticker")).toHaveCount(
      0,
    );
  });
});

test("long numbers and the longest state stay on a narrow page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto("/members?state=MP");
  await page.evaluate(() => {
    for (const number of document.querySelectorAll(".number, .count b")) {
      number.textContent = "8,888";
    }
    for (const number of document.querySelectorAll(".chambers li b")) {
      number.textContent = "8,888";
    }
  });
  const wide = await page
    .locator(".matching *, .chambers *, .in-force *, #list p")
    .evaluateAll((all) =>
      all
        .filter((element) => {
          const { left, right } = element.getBoundingClientRect();
          return left < 0 || right > window.innerWidth;
        })
        .map((element) => element.outerHTML.slice(0, 100)),
    );
  expect(wide).toEqual([]);
  expect(await sidewaysScroll(page)).toBe(0);
});

test("the line, the bars, and the letters are complete without scripts", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/members");
  await expect(page.locator(".members-page .port.out")).toHaveCount(2);
  await expect(page.locator(".members-page .port.into")).toHaveCount(1);
  const stations = page.locator(".group .metro-station");
  await expect(stations).toHaveCount(9);
  for (const station of await stations.all()) {
    await expect(station).toBeVisible();
  }
  await expect(page.locator(".chambers svg").first()).toBeVisible();
  await context.close();
});

test("with less motion asked for, nothing on the page moves", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/members");
  await page.locator(".group li").first().hover();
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
  for (const path of paths) {
    await page.goto(path);
    const small = await page
      .locator(".members-page")
      .locator("a, button, select")
      .evaluateAll((all) =>
        all
          .filter((element) => {
            // The cover of a row makes the whole row the target.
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

test("the next stops keep the Congress", async ({ page }) => {
  await page.goto("/members?chamber=senate");
  const next = page.getByRole("navigation", { name: "Keep going" });
  await expect(next.getByRole("link")).toHaveText([
    "How each member voted",
    "All bills",
    "Nominations",
  ]);
  for (const link of await next.getByRole("link").all()) {
    await expect(link).toHaveAttribute("href", /\?congress=119$/);
  }
});

test("without a member the page says so, and has no number, figure, or filter", async ({
  page,
}) => {
  await withServer(
    page,
    9,
    {
      DATABASE_URL: databaseWithoutRecords(process.env.E2E_DATABASE_URL ?? ""),
      E2E_NOW: e2eNow,
    },
    async (address) => {
      for (const width of [320, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const response = await page.goto(`${address}/members`);
        expect(response?.status()).toBe(200);
        await expect(page.locator(".members-page")).toContainText(
          "The 119th Congress began on January 3, 2025, and this site has no records from it yet.",
        );
        await expect(
          page.locator(
            ".matching, .sticker, .chambers, .group, .port.into, .members-page form",
          ),
        ).toHaveCount(0);
        await expect(page.locator(".members-page .port.out")).toHaveCount(1);
        expect(await sidewaysScroll(page)).toBe(0);
      }
    },
  );
});

test("no style of the page depends on the order in which the built site loads its stylesheets", async ({
  page,
}) => {
  test.slow();
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ["light", "dark"] as const) {
      await storeThemeChoice(page, theme);
      await page.goto("/members?chamber=house");
      const { sheets, changed } = await stylesInTheOtherOrder(
        page,
        ".poster *, .members-page, .members-page *",
      );
      expect(sheets).toBeGreaterThan(3);
      expect(changed, `${theme} at ${width}`).toEqual([]);
    }
  }
});

/** How wide the stroke around each text of the title's number is. */
const strokes = (page: Page, selector: string) =>
  page
    .locator(selector)
    .evaluateAll((all) =>
      all.map((element) =>
        getComputedStyle(element).getPropertyValue("-webkit-text-stroke-width"),
      ),
    );

test("in forced colours the number and its words have no stroke, which would fill the letters", async ({
  page,
}) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ forcedColors: "active", colorScheme });
    await page.goto("/members");
    // The number, its words, and the line under them.
    expect(
      await strokes(page, ".matching .number, .matching .of, .matching small"),
      colorScheme,
    ).toEqual(["0px", "0px", "0px"]);
  }
});

test("the words beside the number are readable in a browser that ignores paint-order", async ({
  page,
}) => {
  await page.goto("/members");
  // Such a browser draws a stroke in the ground's colour over the letters.
  expect(await strokes(page, ".matching .of, .matching small")).toEqual([
    "0px",
    "0px",
  ]);
  // What keeps them apart from the picture instead is drawn behind them in every browser.
  for (const words of [".matching .of", ".matching small"]) {
    await expect(page.locator(words)).not.toHaveCSS("text-shadow", "none");
  }
});

for (const colorScheme of ["light", "dark"] as const) {
  for (const theme of ["light", "dark"] as const) {
    test(`in ${colorScheme} forced colours with the ${theme} theme the bars have the colours of the system`, async ({
      page,
    }) => {
      await storeThemeChoice(page, theme);
      await page.emulateMedia({ forcedColors: "active", colorScheme });
      await page.goto("/members");
      const { ink, paper, bars, tracks, edges } = await page.evaluate(() => {
        const colourOf = (colour: string) => {
          const probe = document.createElement("i");
          probe.style.cssText = `forced-color-adjust: none; color: ${colour}`;
          document.body.append(probe);
          const { color } = getComputedStyle(probe);
          probe.remove();
          return color;
        };
        const all = (selector: string, property: string) => [
          ...new Set(
            [...document.querySelectorAll(selector)].map((element) =>
              getComputedStyle(element).getPropertyValue(property),
            ),
          ),
        ];
        return {
          ink: colourOf("CanvasText"),
          paper: colourOf("Canvas"),
          bars: all(".chambers rect", "fill"),
          tracks: all(".chambers svg", "background-color"),
          edges: all(".chambers svg", "border-top-color"),
        };
      });
      expect(ink).not.toBe(paper);
      expect(bars).toEqual([ink]);
      expect(tracks).toEqual([paper]);
      expect(edges).toEqual([ink]);
    });
  }
}
