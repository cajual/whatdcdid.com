import { expect, type Page, test } from "@playwright/test";
import { e2eNowInThe120th } from "./fixtures";
import { databaseWithoutRecords } from "./guard";
import { lineAndWhatItTouches } from "./metro-line";
import { sidewaysScroll, storeThemeChoice } from "./pages";
import { withServer } from "./servers";
import { stylesInTheOtherOrder } from "./stylesheet-order";

// The look of the list of bills, and the parts around its rows. The rows and the filters are in
// bills.spec.ts.

/** With both facts, filtered, without a bill that matches, past the end, and without a chart. */
const states = [
  "/bills",
  "/bills?type=hres",
  "/bills?stage=vetoed&type=s",
  "/bills?page=9",
  "/bills?type=sconres",
];

const callout = (page: Page) =>
  page.getByRole("region", { name: "The most cosponsors" });

test("the page has its count, a fact, and the bill with the most cosponsors", async ({
  page,
}) => {
  await page.goto("/bills");
  await expect(page.locator(".matching")).toHaveText(
    /^\s*87\s+bills and resolutions of the 119th Congress on this site\s*$/,
  );
  await expect(page.locator(".sticker")).toHaveText(
    /Did you know\s+4\s+of the 86 bills and resolutions that this site has loaded from the 119th Congress have become law\./,
  );
  await expect(callout(page)).toContainText("of the 86 whose details");
  await expect(callout(page)).toContainText("The record does not say why.");
  await callout(page).getByRole("link", { name: "H.R. 139" }).click();
  await expect(page).toHaveURL("/bills/119/hr/139");
});

test("beside a filtered list, an empty one, or a later page nothing is about all bills", async ({
  page,
}) => {
  for (const path of [...states.slice(1), "/bills?party=D", "/bills?page=2"]) {
    await page.goto(path);
    await expect(page.locator("#list"), path).toBeVisible();
    await expect(callout(page), path).toHaveCount(0);
    await expect(page.locator(".sticker"), path).toHaveCount(0);
  }
  await page.goto("/bills?type=hr");
  await expect(page.locator(".matching")).toHaveText(
    /^\s*72\s+House bills of the 119th Congress match the filters\s*$/,
  );
  await page.goto("/bills?stage=vetoed&type=s");
  await expect(page.locator(".matching")).toHaveCount(0);
});

for (const width of [320, 390, 820, 1280, 2560]) {
  test(`at ${width} pixels the page fits, and its line touches no text or chart`, async ({
    page,
  }) => {
    test.slow();
    await page.setViewportSize({ width, height: 900 });
    for (const path of states) {
      await page.goto(path);
      expect(await sidewaysScroll(page), path).toBe(0);
      const { lines, pathsWithoutPoints, touched } = await lineAndWhatItTouches(
        page,
        { root: ".bills-page", charts: ".stages .row svg, .norm svg" },
      );
      expect(lines[0], path).toBeGreaterThan(3);
      if (path === "/bills") expect(lines[1]).toBeGreaterThan(50);
      expect(pathsWithoutPoints, path).toBe(0);
      expect(touched, path).toEqual([]);
      // The line comes out once, under the title, and goes into the ground nowhere.
      await expect(page.locator(".port.out"), path).toHaveCount(1);
      await expect(page.locator(".port.into"), path).toHaveCount(0);
    }
  });
}

for (const width of [320, 390, 820, 1280, 2560]) {
  test(`at ${width} pixels the line is whole without the bill with the most cosponsors`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/bills");
    // The seed has no tie for the most. Without the callout the page has the same markup but for
    // these three parts, which components.test.ts checks.
    await page.evaluate(() => {
      for (const part of document.querySelectorAll(
        ".cosponsored, .stretch:has(> .metro-lane)",
      ))
        part.remove();
    });
    await expect(page.locator(".bills-page li .mark")).toHaveCount(50);
    const { pathsWithoutPoints, touched } = await lineAndWhatItTouches(page, {
      root: ".bills-page",
      charts: ".stages .row svg",
    });
    expect(pathsWithoutPoints).toBe(0);
    expect(touched).toEqual([]);
    await expect(page.locator(".port.out")).toHaveCount(1);
    await expect(page.locator(".port.into")).toHaveCount(0);
    expect(await sidewaysScroll(page)).toBe(0);
    const { gaps, sticker, ninth } = await page.evaluate(() => {
      const blocks = [
        ...document.querySelectorAll(".bills-page .metro:not(.keep-going *)"),
      ].map((block) => block.getBoundingClientRect());
      const topOf = (selector: string) =>
        document.querySelector(selector)?.getBoundingClientRect().top ?? 0;
      return {
        gaps: blocks
          .slice(1)
          .map(({ top }, index) =>
            Math.abs(top - (blocks[index]?.bottom ?? 0)),
          ),
        sticker: topOf(".sticker"),
        ninth: topOf("#list + section li"),
      };
    });
    // The chart, the first rows, and the other rows, each from where the one before ends.
    expect(gaps).toHaveLength(2);
    expect(Math.max(...gaps)).toBeLessThan(1);
    expect(sticker).toBeLessThan(ninth);
  });
}

test("the words under the large number stand clear of the picture", async ({
  page,
}) => {
  for (const width of [320, 390, 699, 700, 1280, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/bills?type=hconres");
    const overlaps = await page.evaluate(() => {
      const words = document.querySelector(".matching .words");
      const picture = document.querySelector(".rotunda");
      if (!words || !picture) throw new Error("The title has no words");
      // The longest that the page can have.
      words.textContent =
        "House concurrent resolutions of the 119th Congress match the filters";
      const range = document.createRange();
      range.selectNodeContents(words);
      const box = picture.getBoundingClientRect();
      return [...range.getClientRects()].some(
        ({ right, top, bottom }) =>
          right > box.left && bottom > box.top && top < box.bottom,
      );
    });
    expect(overlaps, `${width} pixels`).toBe(false);
  }
});

for (const count of ["21,060", "8,888"]) {
  test(`the large number ${count} covers neither its words nor the picture`, async ({
    page,
  }) => {
    for (const width of [320, 390, 699, 700, 820, 1280, 1600, 2560]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/bills");
      const { lines, number, words, picture } = await page.evaluate((text) => {
        const element =
          document.querySelector<HTMLElement>(".matching .number");
        const caption = document.querySelector(".matching .words");
        const photo = document.querySelector(".rotunda");
        const context = document.createElement("canvas").getContext("2d");
        if (!element || !caption || !photo || !context) {
          throw new Error("The title has no number, words, or picture");
        }
        element.textContent = text;
        const textBox = (node: Element) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          return range.getBoundingClientRect();
        };
        const { left, right, height } = textBox(element);
        // A comma hangs below the box of its line, so what is painted is measured from the
        // baseline, where an empty inline block stands.
        const style = getComputedStyle(element);
        context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const ink = context.measureText(text);
        const mark = document.createElement("span");
        mark.style.display = "inline-block";
        element.append(mark);
        const baseline = mark.getBoundingClientRect().bottom;
        mark.remove();
        const sides = ({ left, right, top, bottom }: DOMRect) => ({
          left,
          right,
          top,
          bottom,
        });
        return {
          lines: Math.round(
            height / (ink.fontBoundingBoxAscent + ink.fontBoundingBoxDescent),
          ),
          number: {
            left,
            right,
            top: baseline - ink.actualBoundingBoxAscent,
            bottom: baseline + ink.actualBoundingBoxDescent,
          },
          words: sides(textBox(caption)),
          picture: sides(photo.getBoundingClientRect()),
        };
      }, count);
      const meets = (other: typeof number) =>
        number.left < other.right &&
        number.right > other.left &&
        number.top < other.bottom &&
        number.bottom > other.top;
      expect.soft(lines, `${width} pixels`).toBe(1);
      expect.soft(meets(words), `the words at ${width} pixels`).toBe(false);
      expect.soft(meets(picture), `the picture at ${width} pixels`).toBe(false);
      expect.soft(number.left, `${width} pixels`).toBeGreaterThanOrEqual(0);
      expect.soft(number.right, `${width} pixels`).toBeLessThanOrEqual(width);
    }
  });
}

test("long numbers and names stay inside a screen 320 pixels wide", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto("/bills");
  const outside = await page.evaluate(() => {
    const put = (selector: string, text: string) => {
      for (const element of document.querySelectorAll(selector)) {
        element.textContent = text;
      }
    };
    put(".matching .number", "21,060");
    put(".stages .count", "18,149");
    put(".sticker b", "1,204");
    put(".norm dd", "435");
    put("a.name", "H.Con.Res. 11624");
    return [
      ...document.querySelectorAll(
        ".matching .number, .stages .count, .stages .label, .sticker span, .norm dd, a.name, .stage, h2",
      ),
    ]
      .filter((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const { left, right } = range.getBoundingClientRect();
        return left < 0 || right > document.documentElement.clientWidth;
      })
      .map((element) => element.outerHTML.slice(0, 100));
  });
  expect(outside).toEqual([]);
  expect(await sidewaysScroll(page)).toBe(0);
});

test("the stations of the chart and the marks of the rows are on the line, without scripts", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/bills");
  await expect(page.locator(".metro-lane")).toHaveCount(2);
  const marks = page.locator("#list li .mark");
  await expect(marks).toHaveCount(8);
  await expect(marks.first()).toBeVisible();
  const away = await page.evaluate(() => {
    const middleOf = (element: Element, pseudo?: string) => {
      const { left } = element.getBoundingClientRect();
      const style = getComputedStyle(element, pseudo);
      const x = pseudo
        ? left + Number.parseFloat(style.left)
        : left + element.getBoundingClientRect().width / 2;
      return x;
    };
    const metro = document.querySelector(".stages .metro");
    if (!metro) throw new Error("The chart has no line");
    const line = getComputedStyle(metro, "::before");
    const middle =
      metro.getBoundingClientRect().left +
      Number.parseFloat(line.left) +
      Number.parseFloat(line.width) / 2;
    return [
      ...[...document.querySelectorAll(".stages .path li")].map((stage) =>
        middleOf(stage, "::before"),
      ),
      ...[...document.querySelectorAll("#list li .mark")].map((mark) =>
        middleOf(mark),
      ),
    ].map((x) => Math.abs(x - middle));
  });
  expect(away).toHaveLength(15);
  expect(Math.max(...away)).toBeLessThan(1);
  await context.close();
});

test("with less motion asked for, nothing on the page moves", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/bills");
  await page.locator("#list li").first().hover();
  expect(
    await page.evaluate(
      () =>
        document
          .getAnimations()
          .filter(({ playState }) => playState === "running").length,
    ),
  ).toBe(0);
  await expect(page.locator("#list .mark").first()).toHaveCSS("scale", "none");
});

test("on a phone every link and control is at least 44 pixels high", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  for (const path of ["/bills", "/bills?stage=in-committee&type=hr"]) {
    await page.goto(path);
    const small = await page
      .locator(".bills-page")
      .locator("a, button, select")
      .evaluateAll((all) =>
        all
          .filter((element) => {
            // A link inside a sentence is as high as its line, and WCAG 2.5.8 leaves those out.
            if (element.closest("p.note, .about p")) return false;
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

for (const colorScheme of ["light", "dark"] as const) {
  for (const theme of ["light", "dark"] as const) {
    test(`in ${colorScheme} forced colours with the ${theme} theme every drawing has the colours of the system`, async ({
      page,
    }) => {
      await storeThemeChoice(page, theme);
      await page.emulateMedia({ forcedColors: "active", colorScheme });
      await page.goto("/bills?stage=law");
      const chosen = page.locator(".stages [aria-current]");
      await expect(chosen).toHaveCSS("outline-style", "solid");
      await page.goto("/bills");
      const { drawn, strange } = await page.evaluate(() => {
        const colourOf = (colour: string) => {
          const probe = document.createElement("i");
          probe.style.cssText = `forced-color-adjust: none; color: ${colour}`;
          document.body.append(probe);
          const { color } = getComputedStyle(probe);
          probe.remove();
          return color;
        };
        const known = new Set([
          "none",
          ...["CanvasText", "Canvas", "LinkText", "GrayText"].map(colourOf),
        ]);
        const shapes = [
          ...document.querySelectorAll(
            ".bills-page :is(rect, circle, line, path, text)",
          ),
        ];
        return {
          drawn: shapes.length,
          strange: shapes.flatMap((shape) => {
            const { fill, stroke } = getComputedStyle(shape);
            return [fill, stroke]
              .filter((colour) => !known.has(colour))
              .map(
                (colour) =>
                  `${shape.closest("section, nav")?.className} ${shape.tagName} ${colour}`,
              );
          }),
        };
      });
      expect(drawn).toBeGreaterThan(70);
      expect([...new Set(strange)]).toEqual([]);
      const law = page.locator("#list .mark.law circle").first();
      const open = page.locator("#list .mark:not(.law, .stopped) circle");
      const fillOf = (shape: typeof law) =>
        shape.first().evaluate((element) => getComputedStyle(element).fill);
      expect(await fillOf(law)).not.toBe(await fillOf(open));
    });
  }
}

for (const theme of ["light", "dark"] as const) {
  test(`in the ${theme} theme what is hollow has the colour behind it`, async ({
    page,
  }) => {
    await storeThemeChoice(page, theme);
    await page.goto("/bills");
    const colours = await page.evaluate(() => {
      const of = (selector: string, pseudo?: string) => {
        const element = document.querySelector(selector);
        if (!element) throw new Error(`The page has no ${selector}`);
        return getComputedStyle(element, pseudo);
      };
      return {
        page: of("body").backgroundColor,
        row: of("#list .mark:not(.law, .stopped) circle").fill,
        stages: of(".stages", "::before").backgroundColor,
        station: of(".stages .path li", "::before").backgroundColor,
        norm: of(".cosponsored", "::before").backgroundColor,
        median: of(".cosponsored circle.median").fill,
      };
    });
    expect(colours.row).toBe(colours.page);
    expect(colours.station).toBe(colours.stages);
    expect(colours.median).toBe(colours.norm);
  });
}

test("the order in which the stylesheets load changes nothing", async ({
  page,
}) => {
  test.slow();
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ["light", "dark"] as const) {
      await storeThemeChoice(page, theme);
      await page.goto("/bills");
      const { sheets, changed } = await stylesInTheOtherOrder(
        page,
        ".poster *, .bills-page, .bills-page *",
      );
      expect(sheets).toBeGreaterThan(3);
      expect(changed, `${theme} at ${width}`).toEqual([]);
    }
  }
});

test("without a bill the page says so, and has no number, chart, or source", async ({
  page,
}) => {
  test.slow();
  await withServer(
    page,
    10,
    {
      DATABASE_URL: databaseWithoutRecords(process.env.E2E_DATABASE_URL ?? ""),
      E2E_NOW: e2eNowInThe120th,
    },
    async (address) => {
      for (const width of [320, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const response = await page.goto(`${address}/bills?congress=119`);
        expect(response?.status()).toBe(200);
        await expect(page.locator(".bills-page")).toContainText(
          "This site has no records from the 119th Congress, which ended on January 3, 2027.",
        );
        // The reader can still go to the other Congress.
        await expect(
          page
            .getByRole("navigation", { name: "Choose a Congress" })
            .getByRole("link"),
        ).toHaveCount(2);
        await expect(
          page.locator(
            ".matching, .sticker, .port.into, .stages, .bills-page form",
          ),
        ).toHaveCount(0);
        await expect(page.locator(".port.out")).toHaveCount(1);
        await expect(
          page.getByRole("heading", { name: "Sources" }),
        ).toHaveCount(0);
        await expect(page.getByRole("contentinfo")).not.toContainText(
          "Congress.gov",
        );
        expect(await sidewaysScroll(page)).toBe(0);
      }
    },
  );
});
