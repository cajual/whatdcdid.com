import { expect, type Page, test } from "@playwright/test";
import { lineAndWhatItTouches } from "./metro-line";
import { sidewaysScroll, storeThemeChoice } from "./pages";
import { stylesInTheOtherOrder } from "./stylesheet-order";

// The look of the page of one vote, its line, and its highlights. Its numbers, names, and filters
// are in votes.spec.ts.

const passage = "/votes/119/house/2/90001";
const election = "/votes/119/house/2/90005";
const attendance = "/votes/119/house/2/90004";
const cloture = "/votes/119/senate/2/90002";
const longTitle = "/votes/119/senate/2/90004";
/** No Democrat was recorded as present in it. */
const empty = `${passage}?party=D&cast=present`;
const everyKind = [passage, election, attendance, cloture, longTitle, empty];

const byParty = (page: Page) =>
  page.getByRole("region", { name: "By party", exact: true });

test("a party-line vote says so, and counts those who left their party", async ({
  page,
}) => {
  await page.goto(passage);
  await expect(byParty(page)).toContainText(
    "This was a party-line vote: more than half of the Democrats who voted yes or no voted no, and more than half of the Republicans who voted yes or no voted yes.",
  );
  // The one whose letter is "ID" is neither, and did not vote yes or no.
  await expect(byParty(page).locator(".sticker")).toHaveText(
    /1\s+of the 10 Democrats and Republicans who voted yes or no voted differently from more than half of those in their party\./,
  );
  // Nobody left their party in this one.
  await page.goto("/votes/119/house/2/90002");
  await expect(byParty(page)).toContainText("This was a party-line vote:");
  await expect(page.locator(".sticker")).toHaveCount(0);
  for (const path of [election, attendance]) {
    await page.goto(path);
    await expect(byParty(page)).not.toContainText("party-line");
    await expect(page.locator(".sticker")).toHaveCount(0);
  }
});

test("the line goes under the bar and comes out again, and only where there is a bar", async ({
  page,
}) => {
  for (const path of everyKind) {
    await page.goto(path);
    const bars = path === election || path === attendance ? 0 : 1;
    await expect(page.locator(".result-bar"), path).toHaveCount(bars);
    await expect(page.locator(".port.into"), path).toHaveCount(bars);
    // One more out of the title.
    await expect(page.locator(".port.out"), path).toHaveCount(bars + 1);
  }
});

test("filters that nobody matches leave the vote and say that nobody is shown", async ({
  page,
}) => {
  await page.goto(empty);
  await expect(page.locator("#members")).toContainText(
    "Showing 0 of 12 members.",
  );
  await expect(page.locator("#members h3")).toHaveCount(0);
  await expect(page.locator(".numbers dd").first()).toHaveText("7");
});

for (const width of [320, 390, 820, 1280, 2560]) {
  test(`at ${width} pixels the page fits, and its line touches no text or chart`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const path of everyKind) {
      await page.goto(path);
      expect(await sidewaysScroll(page), path).toBe(0);
      const { lines, pathsWithoutPoints, touched } = await lineAndWhatItTouches(
        page,
        {
          root: ".vote-page",
          charts: ".result-bar, .bars svg, table",
          joint: 1.5,
        },
      );
      expect(pathsWithoutPoints, path).toBe(0);
      expect(lines[0], path).toBeGreaterThan(6);
      expect(lines[1], path).toBeGreaterThan(50);
      expect(touched, path).toEqual([]);
    }
  });
}

test("large numbers, long names, and long words stay inside the page", async ({
  page,
}) => {
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of [passage, election]) {
      await page.goto(path);
      const outside = await page.evaluate(() => {
        const fill = (selector: string, text: string) => {
          for (const element of document.querySelectorAll(selector)) {
            element.textContent = text;
          }
        };
        fill(".numbers dd, .vote-page table a, .vote-page tfoot td", "4,444");
        fill(".bars .total, .sticker b", "4,444");
        fill(
          ".names a, .numbers dt a, .bars .label",
          "Wolfeschlegelsteinhausen-Bergerdorff",
        );
        return [...document.querySelectorAll(".poster *, .vote-page *")]
          .filter((element) => {
            if (element.closest("svg, .dome, [aria-hidden]")) return false;
            const { left, right } = element.getBoundingClientRect();
            return right > window.innerWidth + 1 || left < -1;
          })
          .map((element) => element.outerHTML.slice(0, 80));
      });
      expect(outside, `${path} at ${width}`).toEqual([]);
      expect(await sidewaysScroll(page), `${path} at ${width}`).toBe(0);
      const { touched } = await lineAndWhatItTouches(page, {
        root: ".vote-page",
        charts: ".result-bar, .bars svg, table",
        joint: 1.5,
      });
      expect(touched, `${path} at ${width}`).toEqual([]);
    }
  }
});

test("the title's picture covers no word of it", async ({ page }) => {
  for (const width of [320, 390, 820, 1280, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of [passage, cloture, longTitle]) {
      await page.goto(path);
      const covered = await page.evaluate(() => {
        const picture = document
          .querySelector(".dome img")
          ?.getBoundingClientRect();
        if (!picture) throw new Error("The page has no picture");
        return [...document.querySelectorAll(".poster :is(h1, p), .strip a")]
          .filter((element) => {
            const range = document.createRange();
            range.selectNodeContents(element);
            return [...range.getClientRects()].some(
              (box) =>
                box.right > picture.left &&
                box.left < picture.right &&
                box.bottom > picture.top &&
                box.top < picture.bottom,
            );
          })
          .map(({ textContent }) => textContent);
      });
      expect(covered, `${path} at ${width}`).toEqual([]);
    }
  }
});

test("the line and the charts are complete without scripts", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(passage);
  const lanes = page.locator(".metro-lane");
  await expect(lanes).toHaveCount(2);
  for (const lane of await lanes.all()) await expect(lane).toBeVisible();
  await expect(page.locator(".result-bar .bar")).toBeVisible();
  // Four headings, and a group of names for each of the four casts.
  await expect(
    page.locator(".vote-page :is(h2, .stop) > .metro-station:visible"),
  ).toHaveCount(8);
  await page
    .getByRole("navigation", { name: "Vote", exact: true })
    .getByRole("link", { name: "Yes" })
    .click();
  await expect(page).toHaveURL(`${passage}?cast=yea#members`);
  await context.close();
});

test("every station stands on the line and above it", async ({ page }) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(passage);
    const stations = page.locator(".vote-page :is(h2, .stop) > .metro-station");
    expect(await stations.count()).toBe(8);
    for (const station of await stations.all()) {
      await station.scrollIntoViewIfNeeded();
      const found = await station.evaluate((element) => {
        const metro = element.closest(".metro");
        if (!metro) throw new Error("A station is on no line");
        const line = getComputedStyle(metro, "::before");
        const box = element.getBoundingClientRect();
        const middle =
          metro.getBoundingClientRect().left +
          Number.parseFloat(line.left) +
          Number.parseFloat(line.width) / 2;
        return {
          off: Math.abs(box.left + box.width / 2 - middle),
          above: Number(getComputedStyle(element).zIndex) > Number(line.zIndex),
        };
      });
      expect(found.off).toBeLessThan(1.5);
      expect(found.above).toBe(true);
    }
  }
});

test("with less motion asked for, nothing on the page moves", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(passage);
  await page.locator(".names li").first().hover();
  expect(
    await page.evaluate(
      () =>
        document
          .getAnimations()
          .filter(({ playState }) => playState === "running").length,
    ),
  ).toBe(0);
});

test("on a phone every link and control is at least 44 pixels high", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  for (const path of [...everyKind, `${passage}?party=R`]) {
    await page.goto(path);
    const small = await page
      .locator(".vote-page")
      .locator("a, button, summary, select")
      .evaluateAll((all) =>
        all
          .filter((element) => {
            if (element.getClientRects().length === 0) return false;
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

test("the headings are in order", async ({ page }) => {
  for (const path of everyKind) {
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

test("the next stops are the bill or the members, the day, and nominations", async ({
  page,
}) => {
  const next = page
    .getByRole("navigation", { name: "Keep going" })
    .getByRole("link");
  await page.goto(passage);
  await expect(next).toHaveText([
    "H.R. 90103",
    "Votes on the same day",
    "Nominations",
  ]);
  await page.goto(cloture);
  await expect(next).toHaveText([
    "How each member voted",
    "Votes on the same day",
    "Nominations",
  ]);
  await next.first().click();
  await expect(page).toHaveURL("/votes/members?congress=119&chamber=senate");
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`in ${colorScheme} forced colours every drawing has the colours of the system`, async ({
    page,
  }) => {
    await page.emulateMedia({ forcedColors: "active", colorScheme });
    for (const path of [passage, cloture, election]) {
      await page.goto(path);
      const found = await page.evaluate(() => {
        const colourOf = (colour: string) => {
          const probe = document.createElement("i");
          probe.style.cssText = `forced-color-adjust: none; color: ${colour}`;
          document.body.append(probe);
          const { color } = getComputedStyle(probe);
          probe.remove();
          return color;
        };
        const [ink, paper, grey, link] = [
          "CanvasText",
          "Canvas",
          "GrayText",
          "LinkText",
        ].map(colourOf);
        const known = new Set(["none", ink, paper, grey, link]);
        const fillsOf = (selector: string) => [
          ...new Set(
            [...document.querySelectorAll(selector)].map(
              (element) => getComputedStyle(element).fill,
            ),
          ),
        ];
        const shapes = [
          ...document.querySelectorAll(
            ".vote-page :is(rect, circle, line, path, text)",
          ),
        ];
        return {
          differ: new Set([ink, paper, grey]).size,
          drawn: shapes.length,
          strange: shapes.flatMap((shape) => {
            const { fill, stroke } = getComputedStyle(shape);
            return [fill, stroke]
              .filter((colour) => !known.has(colour))
              .map((colour) => `${shape.outerHTML.slice(0, 60)} ${colour}`);
          }),
          sides: [...fillsOf(".bar .yes"), ...fillsOf(".bar .no")],
          parties: [
            ...fillsOf(".bars .democrat rect"),
            ...fillsOf(".bars .republican rect"),
          ],
          expected: [ink, paper],
        };
      });
      expect(found.differ).toBe(3);
      expect(found.drawn, path).toBeGreaterThan(15);
      expect(found.strange, path).toEqual([]);
      expect(found.parties, path).toEqual(found.expected);
      if (path !== election) {
        expect(found.sides, path).toEqual(found.expected);
      }
    }
  });
}

test("the part on the parties has its own colour in the built site", async ({
  page,
}) => {
  for (const [theme, colour] of [
    ["light", "rgb(143, 220, 196)"],
    ["dark", "rgb(30, 32, 35)"],
  ] as const) {
    await storeThemeChoice(page, theme);
    await page.goto(passage);
    expect(
      await byParty(page).evaluate(
        (part) => getComputedStyle(part, "::before").backgroundColor,
      ),
    ).toBe(colour);
  }
});

test("no style of the page depends on the order in which the built site loads its stylesheets", async ({
  page,
}) => {
  // Reads every computed style of every element twelve times, which takes GitHub's runner
  // longer than the usual limit.
  test.slow();
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ["light", "dark"] as const) {
      await storeThemeChoice(page, theme);
      for (const path of [passage, election, longTitle]) {
        await page.goto(path);
        const { sheets, changed } = await stylesInTheOtherOrder(
          page,
          ".poster *, .vote-page, .vote-page *",
        );
        expect(sheets).toBeGreaterThan(3);
        expect(changed, `${path}, ${theme} at ${width}`).toEqual([]);
      }
    }
  }
});
