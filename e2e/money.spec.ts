import { expect, type Page, test } from "@playwright/test";
import { e2eNow } from "./fixtures";
import { databaseWithoutRecords } from "./guard";
import { sidewaysScroll, storeThemeChoice } from "./pages";
import { withServer } from "./servers";

test("the page shows the newest record, its date, and when it was loaded", async ({
  page,
}) => {
  await page.goto("/money");
  await expect(page).toHaveTitle(
    "The federal government's money | What DC Did",
  );
  const main = page.getByRole("main");
  await expect(main).toContainText("$40.81 trillion");
  await expect(main).toContainText(
    "$2.47 trillion more than on December 12, 2025",
  );
  await expect(main).not.toContainText(/null|undefined|NaN/);
  const foot = page.getByRole("contentinfo");
  await expect(foot).toContainText(
    "Data last updated December 15, 2026 at 11:30 AM UTC",
  );
  await expect(foot).toContainText("Source: US Treasury");
});

test("the page leads with three figures, each a way to its section", async ({
  page,
}) => {
  await page.goto("/money");
  const figures = page
    .getByRole("navigation", { name: "The main figures" })
    .getByRole("link");
  await expect(figures).toHaveCount(3);
  await figures.nth(2).click();
  await expect(
    page.getByRole("heading", {
      name: /^The first 2 months of fiscal year 2027/,
    }),
  ).toBeInViewport();
});

test("the months since the last full year have a bar for each figure and for each year", async ({
  page,
}) => {
  await page.goto("/money");
  const bars = page.locator("#so-far svg rect");
  await expect(bars).toHaveCount(6);
  const widthOf = async (index: number) =>
    (await bars.nth(index).boundingBox())?.width ?? 0;
  // Receipts, outlays, deficit: this year and the year before.
  expect(await widthOf(2)).toBeGreaterThan(await widthOf(3));
  expect(await widthOf(2)).toBeGreaterThan(await widthOf(0));
});

test("the line of each tip goes through the point that it tells of", async ({
  page,
}) => {
  await page.goto("/money");
  const offsets = await page.locator("#debt .chart").evaluate((box) => {
    const middle = (element?: Element) => {
      const { left = 0, width = 0 } = element?.getBoundingClientRect() ?? {};
      return left + width / 2;
    };
    const points = [...box.querySelectorAll("circle")];
    return [...box.querySelectorAll<HTMLElement>(".slot")].map(
      (slot, index) => {
        // Where the browser draws the line, which is the left border of a box after this margin.
        const { marginLeft } = getComputedStyle(slot, "::before");
        const line =
          slot.getBoundingClientRect().left +
          Number.parseFloat(marginLeft) +
          0.5;
        return Math.abs(line - middle(points[index]));
      },
    );
  });
  expect(offsets).toHaveLength(34);
  expect(Math.max(...offsets)).toBeLessThan(1);
});

test("without scripts the chart of the debt shows no tip, which could name another point", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/money");
  const chart = page.locator("#debt .chart");
  await chart.hover();
  await expect(chart.locator(".tip")).toHaveCount(34);
  await expect(chart.locator(".tip:visible")).toHaveCount(0);
  await context.close();
});

test("in forced colours the deficit and the line at zero have the colour of text", async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: "active", colorScheme: "dark" });
  await page.goto("/money");
  const ink = await page
    .locator("h1")
    .evaluate((heading) => getComputedStyle(heading).color);
  await expect(page.locator("#so-far .gap .now")).toHaveCSS("fill", ink);
  await expect(page.locator("#purposes line").first()).toHaveCSS("stroke", ink);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`in ${colorScheme} forced colours the text and the marks of both wide charts have the colours of the page`, async ({
    page,
  }) => {
    await page.emulateMedia({ forcedColors: "active", colorScheme });
    await page.goto("/money");
    const { ink, paper } = await page.evaluate(() => {
      const probe = document.createElement("i");
      probe.style.cssText = "color: CanvasText; background: Canvas";
      document.body.append(probe);
      const { color, backgroundColor } = getComputedStyle(probe);
      probe.remove();
      return { ink: color, paper: backgroundColor };
    });
    expect(ink).not.toBe(paper);
    const colours = (selector: string, property: "fill" | "stroke") =>
      page
        .locator(selector)
        .evaluateAll(
          (all, name) => [
            ...new Set(all.map((element) => getComputedStyle(element)[name])),
          ],
          property,
        );
    // Chapters lose their colour there, so the text stands on the colour of the page.
    for (const selector of [
      "#debt .chart svg text",
      "#debt .chart circle:not(.named)",
      ".years svg text",
      ".years rect.in",
      ".years rect.deficit",
    ]) {
      expect(await colours(selector, "fill"), selector).toEqual([ink]);
    }
    for (const selector of [
      "#debt .chart .ridge",
      "#debt .chart circle.named",
      ".years rect.out",
      ".years .zero",
    ]) {
      expect(await colours(selector, "stroke"), selector).toEqual([ink]);
    }
    expect(await colours("#debt .chart .label text", "stroke")).toEqual([
      paper,
    ]);
    expect(await colours(".years rect.out", "fill")).not.toContain(paper);
  });
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`in ${colorScheme} forced colours every drawing has the colours of the page, and what is hollow stays hollow`, async ({
    page,
  }) => {
    await page.emulateMedia({ forcedColors: "active", colorScheme });
    await page.goto("/money");
    const { ink, paper, strange, drawn } = await page.evaluate(() => {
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
      const known = new Set([
        "none",
        ink,
        paper,
        colourOf("GrayText"),
        colourOf("LinkText"),
        colourOf("color-mix(in srgb, CanvasText 45%, Canvas)"),
      ]);
      const shapes = [
        ...document.querySelectorAll(
          ".money-page :is(rect, circle, line, path, text)",
        ),
      ];
      const swatches = [...document.querySelectorAll(".money-page dt > i")];
      const nameOf = (element: Element) =>
        `${element.closest("section, .keep-going, .beside-norm, .sources")?.id} ${element.tagName}.${element.getAttribute("class")}`;
      return {
        ink,
        paper,
        drawn: shapes.length,
        strange: [
          ...new Set([
            ...shapes.flatMap((shape) => {
              const { fill, stroke } = getComputedStyle(shape);
              return [fill, stroke]
                .filter((colour) => !known.has(colour))
                .map((colour) => `${nameOf(shape)} ${colour}`);
            }),
            ...swatches
              .filter(
                (swatch) =>
                  !known.has(getComputedStyle(swatch).backgroundColor),
              )
              .map(nameOf),
          ]),
        ],
      };
    });
    expect(ink).not.toBe(paper);
    expect(drawn).toBeGreaterThan(150);
    expect(strange).toEqual([]);
    const purposes = page.locator("#purposes rect");
    await expect(purposes.and(page.locator(":not(.below)")).first()).toHaveCSS(
      "fill",
      ink,
    );
    for (const hollow of [
      page.locator("#purposes rect.below").first(),
      page.locator("#year li rect.gap"),
    ]) {
      await expect(hollow).toHaveCSS("fill", paper);
      await expect(hollow).toHaveCSS("stroke", ink);
    }
    for (const solid of [
      "#year li rect.in",
      "#debt rect.public",
      "#so-far .in .now",
      "#so-far .out .now",
    ]) {
      await expect(page.locator(solid), solid).toHaveCSS("fill", ink);
    }
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`in the ${theme} theme what is hollow has the colour behind it`, async ({
    page,
  }) => {
    await storeThemeChoice(page, theme);
    await page.goto("/money");
    const colours = await page.evaluate(() => {
      const of = (selector: string, pseudo?: string) => {
        const element = document.querySelector(selector);
        if (!element) throw new Error(`The page has no ${selector}`);
        return getComputedStyle(element, pseudo);
      };
      return {
        year: of("#year", "::before").backgroundColor,
        gap: of("#year li rect.gap").fill,
        // The mark of a surplus in the key has the fill of a surplus in the chart.
        surplus: of("#year .key .surplus", "::before").backgroundColor,
        purposes: of("#purposes", "::before").backgroundColor,
        below: of("#purposes rect.below").fill,
      };
    });
    expect(colours.gap).toBe(colours.year);
    expect(colours.surplus).toBe(colours.year);
    expect(colours.below).toBe(colours.purposes);
  });
}

for (const width of [699.33, 1099.33]) {
  test(`a page ${width} pixels wide, as a zoomed one can be, has the labels of both wide charts`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: Math.ceil(width) + 20, height: 900 });
    await page.goto("/money");
    const measured = await page
      .locator(".money-page")
      .evaluate((element, wide) => {
        if (!(element instanceof HTMLElement)) throw new Error("No page");
        element.style.width = `${wide}px`;
        return element.getBoundingClientRect().width;
      }, width);
    // Between two whole numbers, where `max-width: 699px` and `min-width: 700px` both fail.
    expect(measured).toBeGreaterThan(Math.floor(width));
    expect(measured).toBeLessThan(Math.ceil(width));
    for (const label of [
      "#debt .chart .label",
      ".years .year",
      ".years .balance",
    ]) {
      const shown = page.locator(`${label}:visible`);
      await expect(shown.first(), label).toBeVisible();
    }
    await expect(page.locator("#debt .chart .label:visible")).toHaveCount(
      await page
        .locator(width < 700 ? ".label.on-phone" : ".label.named")
        .count(),
    );
  });
}

test("the type of the page and that of its parts hold in any order of the stylesheets", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/money");
  const sizes = await page.evaluate(() => {
    const rem = Number.parseFloat(
      getComputedStyle(document.documentElement).fontSize,
    );
    const of = (element: Element | null, property: string) => {
      if (!element) throw new Error("Not on the page");
      const size = getComputedStyle(element).getPropertyValue(property);
      return Math.round((100 * Number.parseFloat(size)) / rem) / 100;
    };
    const onward = document.querySelector(".keep-going h3");
    // The fixtures have too few years for the scale of the norm, so this has the page's rules alone.
    const norm = document.createElement("div");
    norm.className = "norm";
    norm.append(document.createElement("h3"));
    document.querySelector(".beside-norm")?.append(norm);
    const part = document.querySelector("#debt .with-facts h3 ~ h3");
    return {
      onward: [of(onward, "font-size"), of(onward, "margin-top")],
      norm: [
        of(norm.firstElementChild, "font-size"),
        of(norm.firstElementChild, "margin-top"),
      ],
      part: of(part, "margin-top"),
      sticker: of(document.querySelector(".money-page .sticker"), "width"),
    };
  });
  // For the norm, the size of the whole site, which its own style then changes.
  expect(sizes).toEqual({
    onward: [2.2, 0],
    norm: [1.5, 0],
    part: 1.6,
    sticker: 22,
  });
});

test("the table under the chart has every point of it", async ({ page }) => {
  await page.goto("/money");
  const chart = page.getByRole("img", {
    name: /^Line chart of the national debt/,
  });
  await expect(chart.locator("circle")).toHaveCount(34);
  await page.getByText("Every point in numbers").click();
  const rows = page
    .getByRole("table")
    .filter({ hasText: "Exact amount" })
    .getByRole("row");
  // And the heads of the columns.
  await expect(rows).toHaveCount(35);
  await expect(rows.nth(1)).toContainText("December 14, 2026");
});

test("every purpose has a bar inside the list, and one below zero ends where the others start", async ({
  page,
}) => {
  await page.goto("/money");
  const bars = page.locator("#purposes").getByRole("listitem");
  await expect(bars).toHaveCount(19);
  const box = async (name: string) => {
    const rect = await bars
      .filter({ hasText: name })
      .locator("rect")
      .boundingBox();
    if (!rect) throw new Error(`no bar for ${name}`);
    return rect;
  };
  const [most, below] = [
    await box("Social Security"),
    await box("Undistributed Offsetting Receipts"),
  ];
  expect(Math.abs(below.x + below.width - most.x)).toBeLessThan(2);
  const list = await bars.first().boundingBox();
  expect(most.x + most.width).toBeLessThanOrEqual(
    (list?.x ?? 0) + (list?.width ?? 0),
  );
});

test("the header, the home page, the president, and the budget topic lead to the page", async ({
  page,
}) => {
  for (const [path, where] of [
    ["/votes", page.getByRole("navigation", { name: "Main" })],
    ["/president", page.getByRole("navigation", { name: "Keep exploring" })],
    [
      "/topics/budget-and-the-economy",
      page.getByRole("navigation", { name: "Keep exploring" }),
    ],
  ] as const) {
    await page.goto(path);
    await where.getByRole("link", { name: "Money", exact: true }).click();
    await expect(page, path).toHaveURL("/money");
  }
});

test("the home page has the debt with its date and the last full year's deficit", async ({
  page,
}) => {
  const section = page.locator("section#money");
  for (const [name, text, hash] of [
    ["$40.81 trillion", "National debt on December 14, 2026", "#debt"],
    [
      "$1.99 trillion Deficit in fiscal year 2026",
      "$1.99 trillion Deficit in fiscal year 2026",
      "#year",
    ],
  ] as const) {
    await page.goto("/");
    await expect(section).toContainText(text);
    await section.getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(`/money${hash}`);
    await expect(page.locator(hash)).toContainText(
      hash === "#year" ? "$1.99 trillion" : "December 14, 2026",
    );
  }
});

test("the chart of fiscal years has three bars for each, with the word for the difference", async ({
  page,
}) => {
  await page.goto("/money");
  const chart = page.getByRole("img", { name: /^Bar chart of receipts/ });
  await expect(chart).toHaveAccessibleName(
    /2 fiscal years, from 2025 to 2026\. Each of them has a deficit\./,
  );
  for (const kind of ["in", "out", "deficit"]) {
    await expect(chart.locator(`rect.${kind}`)).toHaveCount(2);
  }
  await expect(chart.locator(".balance").last()).toContainText("Deficit");
  await expect(chart.locator(".balance").last()).toContainText("$1.99 tn");
  await page.getByText("Every fiscal year in numbers").click();
  await expect(
    page.getByRole("row", { name: /^2026/ }).filter({ hasText: "Deficit" }),
  ).toContainText("$1.99 trillion");
});

test("the callouts name the dates they compare and say that amounts are not adjusted", async ({
  page,
}) => {
  await page.goto("/money");
  const stickers = page.locator(".sticker");
  // Two complete years have no middle one, so nothing here is far from the norm.
  await expect(page.locator(".norm")).toHaveCount(0);
  await expect(stickers).toHaveCount(3);
  await expect(stickers.nth(0)).toContainText(
    "from December 11, 2026 to December 14, 2026",
  );
  await expect(stickers.nth(1)).toContainText("on December 31, 1993");
  await expect(stickers.nth(2)).toContainText("2025 to 2026");
  for (const sticker of await stickers.all()) {
    await expect(sticker).toContainText(
      "Amounts are not adjusted for inflation.",
    );
  }
});

/** What the page's line runs through: each piece of text and each chart that it touches. */
const touchedByLine = (page: Page) =>
  page.evaluate(() => {
    const isShown = (element: Element) =>
      element.getClientRects().length > 0 &&
      getComputedStyle(element).visibility !== "hidden";
    const root = document.querySelector(".money-page") ?? document.body;
    type Box = { left: number; right: number; top: number; bottom: number };
    const boxes: Box[] = [];
    // The straight parts are drawn in CSS, before the content of their block.
    for (const element of root.querySelectorAll(
      ".metro, .keep-going li, .onward",
    )) {
      for (const pseudo of ["::before", "::after"]) {
        const style = getComputedStyle(element, pseudo);
        if (style.content === "none" || style.position !== "absolute") continue;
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
    let pathsWithoutPoints = 0;
    for (const path of root.querySelectorAll<SVGGeometryElement>(
      "path.metro-colour",
    )) {
      const matrix = path.getScreenCTM();
      if (!isShown(path) || !matrix) continue;
      const length = path.getTotalLength();
      // Not `matrix.a`, which is below zero in a mirrored or turned drawing.
      const scale = Math.hypot(matrix.a, matrix.b);
      const count = Math.ceil((length * scale) / 6);
      if (!(count > 0)) pathsWithoutPoints++;
      for (let index = 0; index <= count; index++) {
        const at = path.getPointAtLength((length * index) / count);
        const { x, y } = new DOMPoint(at.x, at.y).matrixTransform(matrix);
        boxes.push({ left: x, right: x, top: y, bottom: y });
      }
    }
    const things: { box: Box; what: string }[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!node.textContent?.trim() || !parent || !isShown(parent)) continue;
      // A closed table has places for its text too, although nothing of it is drawn.
      if (parent.closest("details:not([open]) > :not(summary)")) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const box of range.getClientRects()) {
        things.push({ box, what: node.textContent.trim().slice(0, 40) });
      }
    }
    for (const chart of root.querySelectorAll(
      ".chart, .years, #year li svg, #so-far dd svg, #purposes li svg, .sticker",
    )) {
      things.push({ box: chart.getBoundingClientRect(), what: "a chart" });
    }
    return {
      lines: [straight, boxes.length - straight] as const,
      pathsWithoutPoints,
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

for (const width of [320, 390, 820, 1280, 2560]) {
  test(`at ${width} pixels the page fits, also with its tables open, and its line touches no text or chart`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/money");
    for (const isOpen of [false, true]) {
      if (isOpen) {
        for (const summary of await page.locator("main summary").all()) {
          await summary.click();
        }
      }
      expect(await sidewaysScroll(page)).toBe(0);
      const { lines, pathsWithoutPoints, touched } = await touchedByLine(page);
      expect(lines[0]).toBeGreaterThan(8);
      expect(lines[1]).toBeGreaterThan(50);
      expect(pathsWithoutPoints).toBe(0);
      expect(touched).toEqual([]);
    }
  });
}

test("the line, its stops, and both charts are complete without scripts", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/money");
  const lanes = page.locator(".metro-lane");
  await expect(lanes).toHaveCount(4);
  for (const lane of await lanes.all()) await expect(lane).toBeVisible();
  for (const id of ["debt", "year", "so-far", "purposes"]) {
    await expect(page.locator(`#${id} h2 .metro-station`)).toBeVisible();
  }
  // In and out of the ground at each chart as wide as the page, and out of the title.
  await expect(page.locator(".port")).toHaveCount(5);
  await expect(page.locator("#debt .chart .ridge")).toBeVisible();
  const years = page.locator(".years");
  await years.hover();
  await expect(years.locator(".tip:visible")).toHaveCount(1);
  await context.close();
});

test("with less motion asked for, nothing on the page moves", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/money");
  await page.locator(".keep-going li").first().hover();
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
  await page.goto("/money");
  const small = await page
    .getByRole("main")
    .locator("a, button, summary")
    .evaluateAll((all) =>
      all
        .filter((element) => {
          // The cover of a figure or a stop makes all of it the target.
          const target = element.matches(".cover")
            ? element.closest(".linked")
            : element;
          return (target?.getBoundingClientRect().height ?? 0) < 43.5;
        })
        .map((element) => element.outerHTML.slice(0, 120)),
    );
  expect(small).toEqual([]);
});

test("the headings of the page are in order", async ({ page }) => {
  await page.goto("/money");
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

for (const theme of ["light", "dark"] as const) {
  test(`in the ${theme} theme the text of each part can be read on its colour`, async ({
    page,
  }) => {
    await storeThemeChoice(page, theme);
    await page.goto("/money");
    const weak = await page.locator(".money-page").evaluate((root) => {
      const canvas = document.createElement("canvas").getContext("2d", {
        willReadFrequently: true,
      });
      if (!canvas) throw new Error("no canvas");
      const luminance = (colour: string) => {
        canvas.fillStyle = colour;
        canvas.fillRect(0, 0, 1, 1);
        const [red = 0, green = 0, blue = 0] = [
          ...canvas.getImageData(0, 0, 1, 1).data,
        ].map((value) => {
          const part = value / 255;
          return part <= 0.04045
            ? part / 12.92
            : ((part + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
      };
      return [
        ...root.querySelectorAll(
          "h2, h3, p, dt, dd, li, th, td, a, text, small, summary",
        ),
      ]
        .filter((element) => !element.closest(".sticker, .slab, .tips"))
        .flatMap((element) => {
          const chapter = element.closest(".chapter");
          const back = chapter
            ? getComputedStyle(chapter, "::before").backgroundColor
            : getComputedStyle(document.body).backgroundColor;
          const style = getComputedStyle(element);
          const colour =
            element instanceof SVGElement ? style.fill : style.color;
          const [low = 0, high = 0] = [
            luminance(colour),
            luminance(back),
          ].toSorted((a, b) => a - b);
          const ratio = (high + 0.05) / (low + 0.05);
          return ratio < 4.5
            ? `${element.tagName} ${element.textContent?.trim().slice(0, 30)} ${ratio.toFixed(2)}`
            : [];
        });
    });
    expect(weak).toEqual([]);
  });
}

test("the next stops are the bills on the budget, every bill, and the next part of the home page", async ({
  page,
}) => {
  await page.goto("/money");
  const next = page.getByRole("navigation", { name: "Keep going" });
  await expect(next.getByRole("link")).toHaveText([
    "Budget and the economy",
    "All bills",
    "Who is in Congress",
  ]);
  await next.getByRole("link", { name: "Who is in Congress" }).click();
  await expect(page).toHaveURL("/#who");
  await expect(
    page.getByRole("heading", { name: "Who is in Congress" }),
  ).toBeInViewport();
});

test("before anything is loaded the page says so, and has no number, chart, or callout", async ({
  page,
}) => {
  await withServer(
    page,
    5,
    {
      DATABASE_URL: databaseWithoutRecords(process.env.E2E_DATABASE_URL ?? ""),
      E2E_NOW: e2eNow,
    },
    async (address) => {
      for (const width of [320, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const response = await page.goto(`${address}/money`);
        expect(response?.status()).toBe(200);
        const body = page.locator(".money-page");
        await expect(body).toContainText(
          "No record of the debt has been loaded yet.",
        );
        await expect(body).toContainText(
          "No monthly statement has been loaded yet.",
        );
        await expect(
          page.locator(
            ".money-head nav, .sticker, .norm, .chart, .years, .port.into",
          ),
        ).toHaveCount(0);
        expect(await sidewaysScroll(page)).toBe(0);
        expect((await touchedByLine(page)).touched).toEqual([]);
      }
    },
  );
});
