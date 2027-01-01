import { expect, type Page, test } from "@playwright/test";
import { e2eNow } from "./fixtures";
import { databaseWithoutRecords } from "./guard";
import { sidewaysScroll } from "./pages";
import { withServer } from "./servers";

// The seed has the recorded lists: 3 opinions and 21 arguments of the term of 2026, and 73
// opinions, a decree, and 58 arguments of the term of 2025.

const opinions = (page: Page) =>
  page.getByRole("list", { name: /^Opinions of / }).locator("> li");
const argued = (page: Page) =>
  page.getByRole("list", { name: /^Arguments with / }).getByRole("listitem");

for (const width of [1280, 390]) {
  test.describe(`at ${width} pixels`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("the page has the current term's opinions and arguments, newest first", async ({
      page,
    }) => {
      const response = await page.goto("/courts");
      expect(response?.status()).toBe(200);
      await expect(page).toHaveTitle("Courts | What DC Did");
      await expect(page.getByRole("main")).toContainText(
        "October Term 2026 is the Court's year that began on October 5, 2026.",
      );
      await expect(
        page
          .getByRole("navigation", { name: "Main" })
          .getByRole("link", { name: "Courts" }),
      ).toHaveAttribute("aria-current", "page");
      await expect(opinions(page)).toHaveCount(3);
      await expect(opinions(page).first()).toContainText(
        "Opinion by Justice Gorsuch",
      );
      await expect(opinions(page).first()).toContainText(
        "Revised December 10, 2026",
      );
      await expect(opinions(page).nth(1)).toContainText(
        "Ruling on an application",
      );
      await expect(argued(page)).toHaveCount(21);
      await expect(argued(page).first()).toContainText("December 9, 2026");
      await expect(page.getByRole("contentinfo")).toContainText(
        "Source: Supreme Court",
      );
    });
  });
}

test("the figures of both terms are the lengths of their lists, and their parts add up", async ({
  page,
}) => {
  for (const [path, total, heard] of [
    ["/courts", 3, 21],
    ["/courts?term=2025", 73, 58],
  ] as const) {
    await page.goto(path);
    await expect(page.locator(".figure b")).toHaveText(String(total));
    await expect(opinions(page)).toHaveCount(total);
    await expect(argued(page)).toHaveCount(heard);
    const [signed, unsigned] = await page
      .locator(".figure strong")
      .allTextContents();
    expect(Number(signed) + Number(unsigned)).toBe(total);
    const [all, decided, waiting] = await page
      .locator("#arguments .stat b")
      .allTextContents();
    expect(Number(all)).toBe(heard);
    expect(Number(decided) + Number(waiting)).toBe(heard);
    await expect(
      argued(page).filter({
        hasText: "No opinion listed under this docket number",
      }),
    ).toHaveCount(Number(waiting));
    await page.locator(".figure a").click();
    await expect(page.locator("#opinions")).toBeInViewport();
  }
});

test("the switch leads to the term before, which also says that a decree is not counted", async ({
  page,
}) => {
  await page.goto("/courts");
  await page.getByRole("link", { name: "2025", exact: true }).click();
  await expect(page).toHaveURL("/courts?term=2025");
  await expect(
    page.getByRole("link", { name: "2025", exact: true }),
  ).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("main")).toContainText(
    "The Court's list also has 1 decree, which is not counted here.",
  );
  // Argued on its own, and decided under the number of another case.
  await expect(
    argued(page).filter({ hasText: "Little v. Hecox" }),
  ).toContainText("No opinion listed under this docket number");
  // A term that is not loaded shows the current one, says so, and points at none of its opinions.
  await page.goto("/courts?term=1999#opinion-1999-3");
  await expect(opinions(page)).toHaveCount(3);
  await expect(page.getByRole("main")).toContainText(
    "This site does not hold October Term 1999. Showing October Term 2026.",
  );
  await expect(page.locator(":target")).toHaveCount(0);
});

test("the bar of a month leads to its opinions, and the bars add up", async ({
  page,
}) => {
  await page.goto("/courts?term=2025");
  const bars = page.getByRole("list", { name: "Opinions by month" });
  await expect(bars.getByRole("listitem")).toHaveCount(12);
  const values = await bars.locator("text").allTextContents();
  expect(values.reduce((sum, value) => sum + Number(value), 0)).toBe(73);
  const signed = page.getByRole("list", { name: "Signed opinions by justice" });
  const counts = await signed.locator("b").allTextContents();
  expect(counts).toHaveLength(9);
  expect(counts.reduce((sum, value) => sum + Number(value), 0)).toBe(56);

  const june = bars.getByRole("link", { name: /^June 2026: / });
  const count = Number(await june.locator("text").textContent());
  await june.click();
  await expect(page).toHaveURL("/courts?term=2025#opinions-2025-2026-06");
  const month = page.locator("#opinions-2025-2026-06");
  await expect(month).toBeInViewport();
  await expect(month.locator("ul > li.opinion")).toHaveCount(count);
});

test("a month shows its numbers to the pointer and the keys", async ({
  page,
}) => {
  await page.goto("/courts?term=2025");
  const june = page.getByRole("link", { name: /^June 2026: / });
  const words = june.getByText(/^June 2026: \d+ opinions, \d+ signed/);
  const width = async () => (await words.boundingBox())?.width ?? 0;
  expect(await width()).toBe(1);
  await june.hover();
  expect(await width()).toBeGreaterThan(100);
  await page.mouse.move(0, 0);
  expect(await width()).toBe(1);
  await page.keyboard.press("Tab");
  await june.focus();
  expect(await width()).toBeGreaterThan(100);
});

test("the earlier term has a way back to the current one", async ({ page }) => {
  await page.goto("/courts?term=2025");
  const steps = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(steps.getByRole("listitem")).toHaveText([
    "Courts",
    "October Term 2025",
  ]);
  await steps.getByRole("link", { name: "Courts" }).click();
  await expect(page).toHaveURL("/courts");
  await expect(steps).toHaveCount(0);
});

test("an argument leads to its opinion", async ({ page }) => {
  await page.goto("/courts");
  await argued(page)
    .filter({ hasText: "Salazar v. Paramount Global" })
    .getByRole("link", { name: "Opinion listed, December 9, 2026" })
    .click();
  await expect(page).toHaveURL("/courts?term=2026#opinion-2026-3");
  await expect(page.locator("#opinion-2026-3")).toBeInViewport();
});

test("the results and the splits of a term each add up to the number they name", async ({
  page,
}) => {
  await page.goto("/courts?term=2025");
  const results = page.getByRole("region", { name: "How the cases came out" });
  // Of the 73, 8 are on applications, and the seed has two without a result.
  await expect(results).toContainText(
    "These are the 63 opinions whose result this site has read, of 73 listed. 8 opinions on applications have no such result. The result of 2 more is not known to this site.",
  );
  await expect(results.locator("dd b")).toHaveText([
    "18",
    "29",
    "11",
    "1",
    "4",
  ]);
  const splits = page.getByRole("region", { name: "How the justices split" });
  await expect(splits).toContainText(
    "These are the 43 opinions with a count of the votes on this site, of 73 listed.",
  );
  await expect(splits.getByRole("img")).toHaveAccessibleName(
    "Opinions by how the justices split: 21 at 9 to 0, 1 at 8 to 0, 6 at 8 to 1, 2 at 7 to 2, 10 at 6 to 3, 3 at 5 to 4.",
  );
  await expect(splits.locator(".stat b")).toHaveText(["22", "13"]);
  // The cards say the same.
  await expect(opinions(page).locator(".votes")).toHaveCount(43);
  await expect(
    opinions(page).getByText("Who won at the Supreme Court"),
  ).toHaveCount(46);
});

for (const width of [1280, 390]) {
  test(`at ${width} pixels, each kind of record has its own words on its card`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/courts?term=2025");
    for (const [rNumber, ...words] of [
      [
        1,
        "This site has no reading of the Court's docket entry for this opinion yet",
      ],
      [2, "This site could not read the result", "on an unsigned opinion"],
      [4, "Vacated, and sent back", "This site names no winner"],
      [5, "Who won at the Supreme Court", "Bost", "7 to 2"],
      [8, "Affirmed", "cannot settle from the docket entry which side"],
      [
        18,
        "Mixed result",
        "This is from the docket of No. 24-1021, whose entry can cover",
      ],
      [25, "8 to 0", "Did not take part"],
      [35, "Dismissed", "did not decide this for either side"],
      [62, "Agreed in part", "This site gives no count"],
      [63, "does not show where the justices stood on an application"],
      [64, "could not read from the docket where every justice stood"],
    ] as const) {
      const card = page.locator(`#opinion-2025-${rNumber}`);
      for (const text of words) await expect(card).toContainText(text);
    }
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
  });
}

test("the callouts of a whole term count its opinions, and the current term has too few", async ({
  page,
}) => {
  await page.goto("/courts?term=2025");
  await expect(page.locator(".sticker")).toHaveText([
    /9 to 0\s+was the most common split, in 21 of the 43 opinions/,
    /28\s+of the 73 opinions in October Term 2025 came in June 2026\./,
  ]);
  await expect(page.getByLabel("Important to know")).toContainText(
    "Reversed: 29 of the 63 results this site has read",
  );
  const norm = page.getByRole("region", { name: "In the majority" });
  await expect(norm).toContainText("The record does not say why.");
  await expect(
    norm
      .getByRole("list", { name: /^In the majority, furthest/ })
      .getByRole("listitem"),
  ).toHaveCount(9);
  await page.goto("/courts");
  await expect(page.locator(".sticker")).toHaveCount(0);
  await expect(page.getByLabel("Important to know")).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "In the majority" }),
  ).toHaveCount(0);
});

test("a stored explainer is on its opinion's card with its label, and on no other", async ({
  page,
}) => {
  await page.goto("/courts");
  const label =
    "Plain-language summary written by an AI model from the Court's opinion. It can be wrong: the opinion is the record.";
  await expect(page.getByText(label)).toHaveCount(1);
  const card = page.locator("#opinion-2026-3");
  await expect(card.getByText(label)).toBeVisible();
  const rest = card.getByRole("heading", { name: "What happened" });
  await expect(rest).toBeHidden();
  await card.getByText("Read the whole summary").click();
  await expect(rest).toBeVisible();
  await page.goto("/courts?term=2025");
  await expect(page.getByText(label)).toHaveCount(0);
});

test("a result is a word and a shape of its own on the line", async ({
  page,
}) => {
  await page.goto("/courts?term=2025");
  const drawings = new Set<string>();
  for (const [rNumber, word] of [
    [5, "Reversed"],
    [8, "Affirmed"],
    [4, "Vacated"],
    [35, "Dismissed"],
    [18, "Mixed result"],
  ] as const) {
    const card = page.locator(`#opinion-2025-${rNumber}`);
    await expect(card.locator(".outcome").first()).toHaveText(word);
    await expect(card.locator(".at svg")).toBeVisible();
    drawings.add(await card.locator(".at svg").innerHTML());
  }
  expect(drawings.size).toBe(5);
});

test("the next stops are the other term, nominations, and money", async ({
  page,
}) => {
  await page.goto("/courts?term=2025");
  const next = page.getByRole("navigation", { name: "Keep going" });
  await expect(next.getByRole("link")).toHaveText([
    "October Term 2026",
    "Nominations to the courts",
    "Money",
  ]);
  await next.getByRole("link", { name: "October Term 2026" }).click();
  await expect(page).toHaveURL("/courts");
});

for (const width of [320, 390, 820, 1280, 2560]) {
  test(`at ${width} pixels the page fits, and its line touches no text or chart`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/courts", "/courts?term=2025"]) {
      await page.goto(path);
      expect(await sidewaysScroll(page), path).toBe(0);
      const { empty, lines, touched } = await page.evaluate(() => {
        const isShown = (element: Element) =>
          element.getClientRects().length > 0 &&
          getComputedStyle(element).visibility !== "hidden";
        const root = document.querySelector(".courts-page") ?? document.body;
        const boxes: {
          left: number;
          right: number;
          top: number;
          bottom: number;
        }[] = [];
        // The straight parts are drawn in CSS, before the content of their block.
        for (const element of root.querySelectorAll(
          ".metro, .keep-going li, .onward",
        )) {
          for (const pseudo of ["::before", "::after"]) {
            const style = getComputedStyle(element, pseudo);
            if (style.content === "none" || style.position !== "absolute")
              continue;
            const parent = (
              element.matches(".onward") ? element.closest("li") : element
            )?.getBoundingClientRect();
            if (!parent) continue;
            const left = parent.left + Number.parseFloat(style.left);
            const top = parent.top + Number.parseFloat(style.top);
            boxes.push({
              left,
              top,
              right: left + Number.parseFloat(style.width),
              bottom: top + Number.parseFloat(style.height),
            });
          }
        }
        for (const level of root.querySelectorAll(".metro-lane > span")) {
          boxes.push(level.getBoundingClientRect());
        }
        const straight = boxes.length;
        let empty = 0;
        for (const path of root.querySelectorAll<SVGGeometryElement>(
          "path.metro-colour",
        )) {
          const matrix = path.getScreenCTM();
          if (!isShown(path) || !matrix) continue;
          const length = path.getTotalLength();
          // A curve can be mirrored or turned, which makes `a` alone negative.
          const scale = Math.hypot(matrix.a, matrix.b);
          const count = Math.ceil((length * scale) / 6);
          if (!(count > 0)) empty++;
          for (let index = 0; index <= count; index++) {
            const at = path.getPointAtLength((length * index) / count);
            const { x, y } = new DOMPoint(at.x, at.y).matrixTransform(matrix);
            boxes.push({ left: x, right: x, top: y, bottom: y });
          }
        }
        const things: { box: DOMRect; what: string }[] = [];
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const parent = node.parentElement;
          if (!node.textContent?.trim() || !parent || !isShown(parent))
            continue;
          if (
            parent.closest(
              "details:not([open]) > :not(summary), .for-screen-readers, .month > .text",
            )
          )
            continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const box of range.getClientRects()) {
            things.push({ box, what: node.textContent.trim().slice(0, 40) });
          }
        }
        for (const chart of root.querySelectorAll(
          ".splits, .band, a.month svg, .justices li svg, .justices ol svg, .opinion dd svg",
        )) {
          // The line goes into the ground at the edge, one pixel over it so that no gap shows.
          const { x, y, width, height } = chart.getBoundingClientRect();
          things.push({
            box: new DOMRect(x, y + 1.5, width, height - 3),
            what: "a chart",
          });
        }
        return {
          empty,
          lines: [straight, boxes.length - straight],
          touched: things
            .filter(({ box }) =>
              boxes.some(
                (line) =>
                  line.right > box.left &&
                  line.left < box.right &&
                  line.bottom > box.top &&
                  line.top < box.bottom,
              ),
            )
            .map(({ what }) => what),
        };
      });
      expect(empty, path).toBe(0);
      expect(lines[0], path).toBeGreaterThan(8);
      expect(lines[1], path).toBeGreaterThan(50);
      expect(touched, path).toEqual([]);
    }
  });
}

test("the line, the charts, and the cards are complete without scripts", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/courts?term=2025");
  const lanes = page.locator(".metro-lane");
  await expect(lanes).toHaveCount(2);
  for (const lane of await lanes.all()) await expect(lane).toBeVisible();
  // Into the ground before each of the three charts and out after it, and out of the title.
  await expect(page.locator(".port.into")).toHaveCount(3);
  await expect(page.locator(".port.out")).toHaveCount(4);
  await expect(page.locator(".splits svg:visible")).toHaveCount(1);
  await expect(page.locator(".opinion .at svg:visible")).toHaveCount(73);
  await context.close();
});

test("with less motion asked for, nothing on the page moves", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/courts?term=2025");
  await page.getByRole("link", { name: /^June 2026: / }).hover();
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
  for (const path of ["/courts", "/courts?term=2025"]) {
    await page.goto(path);
    const small = await page
      .locator(".courts-page, .figure")
      .locator("a, button, summary")
      .evaluateAll((all) =>
        all
          .filter((element) => {
            if (element.getClientRects().length === 0) return false;
            // The cover of a card makes the whole card the target.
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
  for (const path of ["/courts", "/courts?term=2025"]) {
    await page.goto(path);
    const levels = await page
      .getByRole("main")
      .locator("h1, h2, h3, h4, h5, h6")
      .evaluateAll((all) => all.map(({ tagName }) => Number(tagName[1])));
    expect(levels[0]).toBe(1);
    expect(levels.filter((level) => level === 1)).toHaveLength(1);
    for (const [index, level] of levels.entries()) {
      expect(level - (levels[index - 1] ?? 1)).toBeLessThanOrEqual(1);
    }
  }
});

test("without a record the page says so, and has no number", async ({
  page,
}) => {
  await withServer(
    page,
    7,
    {
      DATABASE_URL: databaseWithoutRecords(process.env.E2E_DATABASE_URL ?? ""),
      E2E_NOW: e2eNow,
    },
    async (address) => {
      for (const width of [320, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const response = await page.goto(`${address}/courts`);
        expect(response?.status()).toBe(200);
        await expect(page.locator(".courts-page")).toContainText(
          "This site has not loaded the Court's lists for October Term 2026 yet.",
        );
        await expect(
          page.locator(
            ".figure, .stat, .sticker, .splits, .band, .port.into, #opinions, .sources",
          ),
        ).toHaveCount(0);
        expect(await sidewaysScroll(page)).toBe(0);
      }
    },
  );
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`in ${colorScheme} forced colours every drawing has the colours of the page, and what is hollow stays hollow`, async ({
    page,
  }) => {
    await page.emulateMedia({ forcedColors: "active", colorScheme });
    for (const path of ["/courts", "/courts?term=2025"]) {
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
        const ink = colourOf("CanvasText");
        const paper = colourOf("Canvas");
        const known = new Set(["none", ink, paper, colourOf("LinkText")]);
        const shapes = [
          ...document.querySelectorAll(
            ".courts-page :is(rect, circle, line, path, text)",
          ),
        ];
        const nameOf = (element: Element) =>
          `${element.closest("section, nav")?.className} ${element.closest("svg")?.getAttribute("class")} ${element.tagName}.${element.getAttribute("class")}`;
        const ofAll = (selector: string) => [
          ...new Set(
            [...document.querySelectorAll(selector)].map((element) => {
              const { fill, stroke } = getComputedStyle(element);
              return `${fill === ink ? "ink" : fill === paper ? "paper" : fill} in ${stroke === ink ? "ink" : stroke}`;
            }),
          ),
        ];
        return {
          differ: ink !== paper,
          drawn: shapes.length,
          strange: [
            ...new Set([
              ...shapes.flatMap((shape) => {
                const { fill, stroke } = getComputedStyle(shape);
                return [fill, stroke]
                  .filter((colour) => !known.has(colour))
                  .map((colour) => `${nameOf(shape)} ${colour}`);
              }),
              // The blocks of the band are boxes.
              ...[...document.querySelectorAll(".band > div")]
                .filter(
                  (block) => getComputedStyle(block).backgroundColor !== paper,
                )
                .map((block) => `band ${block.className}`),
            ]),
          ],
          solid: ofAll(".opinion .filled, .splits circle:not(.against)").filter(
            (each) => !each.startsWith("ink in"),
          ),
          hollow: ofAll(
            ".mark .ground, .opinion .outline, .splits .against, .month .unsigned",
          ),
          line: ofAll(".metro-ink"),
        };
      });
      expect(found.differ).toBe(true);
      expect(found.drawn, path).toBeGreaterThan(100);
      expect(found.strange, path).toEqual([]);
      expect(found.solid, path).toEqual([]);
      expect(found.hollow, path).toEqual(["paper in ink"]);
      expect(found.line, path).toEqual(["none in ink"]);
    }
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`in the ${theme} theme what is hollow has the colour behind it`, async ({
    page,
  }) => {
    for (const path of ["/courts", "/courts?term=2025"]) {
      await page.goto(path);
      if (theme === "dark" && path === "/courts") {
        await page.getByRole("button", { name: "Dark theme" }).click();
      }
      const dark = page.locator("html[data-theme=dark]");
      await expect(dark).toHaveCount(theme === "dark" ? 1 : 0);
      const { count, wrong } = await page.evaluate(() => {
        const hollow = [
          ...document.querySelectorAll(
            ".mark :is(.ground, .bare), .seat .outline, .none .seat *, .splits .against, .month .unsigned, .key li + li rect",
          ),
        ];
        const behind = (element: Element) => {
          const block = element.closest(".band > div");
          if (block) return getComputedStyle(block).backgroundColor;
          const chapter = element.closest(".chapter");
          return chapter
            ? getComputedStyle(chapter, "::before").backgroundColor
            : getComputedStyle(document.body).backgroundColor;
        };
        return {
          count: hollow.length,
          wrong: [
            ...new Set(
              hollow
                .filter(
                  (element) =>
                    getComputedStyle(element).fill !== behind(element),
                )
                .map(
                  (element) =>
                    `${element.closest("section")?.className} ${element.closest("svg")?.getAttribute("class")} ${element.getAttribute("class")}`,
                ),
            ),
          ],
        };
      });
      expect(count, path).toBeGreaterThan(5);
      expect(wrong, path).toEqual([]);
    }
  });
}

test("the longest explainer that can be stored stays inside its card", async ({
  page,
}) => {
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/courts");
    await page.getByText("Read the whole summary").click();
    const outside = await page.locator(".explainer").evaluate((explainer) => {
      // One word each, as long as the longest text that the schema lets through.
      for (const element of explainer.querySelectorAll(
        ".lead, details p, details li, details dt, details dd",
      )) {
        element.textContent = "W".repeat(1600);
      }
      const { right } = explainer.getBoundingClientRect();
      return [...explainer.querySelectorAll("*")].filter(
        (element) =>
          element.getBoundingClientRect().right > right + 1 ||
          (element.scrollWidth > element.clientWidth + 1 &&
            element.matches("p, li, dt, dd, section")),
      ).length;
    });
    expect(outside, String(width)).toBe(0);
  }
});

test("at a width between two whole pixels one drawing of the splits is shown", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto("/courts?term=2025");
  const drawings = page.locator(".courts-page .splits svg");
  for (const [width, name] of [
    [699.33, "phone"],
    [700, "tablet"],
    [1099.33, "tablet"],
    [1100, "desktop"],
  ] as const) {
    await page.locator(".courts-page").evaluate((element, width) => {
      (element as HTMLElement).style.width = `${width}px`;
    }, width);
    await expect(
      drawings.and(page.locator(":visible")),
      String(width),
    ).toHaveClass([new RegExp(name)]);
  }
});

test("the look does not depend on whether the page's or the components' styles come last", async ({
  page,
}) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/courts", "/courts?term=2025"]) {
      await page.goto(path);
      const { moved, differ } = await page.evaluate(() => {
        // The sentence of a term without an argument, which the records here do not have.
        const note = document.querySelector("#arguments .note");
        const none = note?.cloneNode(true) as Element;
        none.setAttribute("class", "say none");
        note?.after(none);
        const properties =
          "color background-color display position z-index rotate margin-top margin-right margin-bottom margin-left padding-top padding-right padding-bottom padding-left border-top-width border-bottom-width border-left-width font-size font-weight font-family line-height letter-spacing text-transform text-decoration-line text-decoration-color".split(
            " ",
          );
        const look = () =>
          [...document.querySelectorAll("body *")].flatMap((element) =>
            ["", "::before"].map((pseudo) => {
              const style = getComputedStyle(element, pseudo);
              return properties.map(
                (name) => `${name}: ${style.getPropertyValue(name)}`,
              );
            }),
          );
        const ofPage = [...document.styleSheets].flatMap((sheet) =>
          [...sheet.cssRules]
            .map(({ cssText }) => cssText)
            .filter((text) => /\.(votes|courts)-page/.test(text)),
        );
        // First as the last of all, and then as the first of all.
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(ofPage.join("\n"));
        document.adoptedStyleSheets = [sheet];
        const last = look();
        // The same with the rules of votes.css after those of courts.css.
        sheet.replaceSync(
          ofPage
            .toSorted(
              (a, b) =>
                Number(a.includes(".votes-page")) -
                Number(b.includes(".votes-page")),
            )
            .join("\n"),
        );
        const swapped = look();
        document.adoptedStyleSheets = [];
        for (const sheet of document.styleSheets) {
          for (let at = sheet.cssRules.length - 1; at >= 0; at--) {
            if (/\.(votes|courts)-page/.test(sheet.cssRules[at]?.cssText ?? ""))
              sheet.deleteRule(at);
          }
        }
        const [top] = document.styleSheets;
        for (const text of ofPage.toReversed()) top?.insertRule(text, 0);
        const first = look();
        const names = [...document.querySelectorAll("body *")].map(
          (element) => `${element.tagName}.${element.getAttribute("class")}`,
        );
        return {
          moved: ofPage.length,
          differ: [
            ...new Set(
              [first, swapped].flatMap((other) =>
                last.flatMap((values, at) =>
                  values.flatMap((value, index) =>
                    value === other[at]?.[index]
                      ? []
                      : [
                          `${names[Math.floor(at / 2)]} ${value}, or ${other[at]?.[index]}`,
                        ],
                  ),
                ),
              ),
            ),
          ],
        };
      });
      expect(moved).toBeGreaterThan(40);
      expect(differ, path).toEqual([]);
    }
  }
});

test("every month of a term has its place in the chart, and one without a number says why", async ({
  page,
}) => {
  await page.goto("/courts?term=2025");
  const months = page.getByRole("list", { name: "Opinions by month" });
  await expect(months.getByRole("listitem")).toHaveCount(12);
  await expect(months.locator("text")).toHaveText([
    "0",
    "2",
    "1",
    "8",
    "5",
    "8",
    "6",
    "10",
    "28",
    "0",
    "2",
    "3",
  ]);
  const key = page.getByRole("list", { name: "Key to the bars" });
  await expect(key.getByRole("listitem")).toHaveCount(2);
  await page.goto("/courts");
  await expect(months.getByRole("listitem")).toHaveCount(12);
  await expect(months.locator("text")).toHaveText(["1", "1", "1"]);
  await expect(key).toContainText("Still to come");
  // No month is over another.
  const lefts = await months
    .getByRole("listitem")
    .evaluateAll((all) =>
      all.map((each) => Math.round(each.getBoundingClientRect().left)),
    );
  expect(new Set(lefts).size).toBe(12);
});

test("every part of the built page has its own colour and shape in both themes", async ({
  page,
}) => {
  const looks = {
    light: {
      how: "rgb(255, 123, 46)",
      when: "rgb(27, 23, 16)",
      justices: "rgb(255, 156, 203)",
      argued: "rgb(143, 220, 196)",
      "keep-going": "rgb(220, 203, 244)",
    },
    dark: {
      how: "rgb(33, 35, 39)",
      when: "rgb(12, 13, 14)",
      justices: "rgb(30, 32, 35)",
      argued: "rgb(38, 41, 45)",
      "keep-going": "rgb(38, 41, 45)",
    },
  };
  await page.goto("/courts?term=2025");
  for (const [theme, colours] of Object.entries(looks)) {
    if (theme === "dark") {
      await page.getByRole("button", { name: "Dark theme" }).click();
    }
    const found = await page
      .locator(".courts-page .chapter")
      .evaluateAll((all) =>
        all.map((chapter) => {
          const { backgroundColor, clipPath } = getComputedStyle(
            chapter,
            "::before",
          );
          return [
            [...chapter.classList].find(
              (name) => !["stretch", "chapter"].includes(name),
            ),
            backgroundColor,
            clipPath.startsWith("polygon"),
          ];
        }),
      );
    expect(found, theme).toEqual(
      Object.entries(colours).map(([name, colour]) => [
        name,
        colour,
        ["how", "justices", "argued"].includes(name),
      ]),
    );
  }
});
