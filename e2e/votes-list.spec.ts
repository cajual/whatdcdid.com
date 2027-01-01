import { expect, type Page, test } from "@playwright/test";
import { e2eNow } from "./fixtures";
import { databaseWithoutRecords } from "./guard";
import { sidewaysScroll } from "./pages";
import { withServer } from "./servers";

// The parts of the list of votes around its rows. The rows and the filters are in votes.spec.ts.

const region = (page: Page, name: string) =>
  page.getByRole("region", { name, exact: true });

const overviewParts = [
  "Votes missed",
  "Votes with own party",
  "Party-line votes",
];

test("the band has a block for each kind, which filters the list", async ({
  page,
}) => {
  await page.goto("/votes");
  await expect(page.locator(".matching")).toHaveText(/^\s*9\s+votes\s*$/);
  const band = page.getByRole("list", { name: "By kind", exact: true });
  await band.getByRole("link", { name: /Nomination/ }).click();
  await expect(page).toHaveURL("/votes?congress=119&kind=nomination");
  await expect(page.locator(".matching")).toHaveText(/^\s*2\s+votes\s*$/);
});

test("each row is a stop with its outcome as a word and a shape, and leads to its vote", async ({
  page,
}) => {
  await page.goto("/votes");
  const row = page
    .getByRole("list", { name: "Votes", exact: true })
    .getByRole("listitem")
    .first();
  await expect(row.locator(".outcome")).toHaveText("Passed");
  await expect(row.locator(".mark.passed")).toBeVisible();
  // Anywhere on the row, not only on its heading.
  await row.locator(".numbers").click({ force: true });
  await expect(page).toHaveURL("/votes/119/house/2/90001");
});

test("the callouts and the months are about the chamber shown, and give no reason", async ({
  page,
}) => {
  await page.goto("/votes");
  // No member of the seed has the ten votes that a share needs, so the page has one callout.
  await expect(region(page, "Votes with own party")).toHaveCount(0);
  const both = region(page, "Votes missed");
  await expect(both).toContainText("The record does not say why.");
  await expect(both).toContainText(
    "The median is the middle member when all of them are put in order, or halfway between the two in the middle.",
  );
  await expect(both).toContainText("Median for the House");
  await expect(both).toContainText("Median for the Senate");
  await page.goto("/votes?chamber=house");
  const missed = region(page, "Votes missed");
  await expect(missed).toContainText("Median for the House");
  await expect(missed).not.toContainText("Senate");
  const months = region(page, "Party-line votes");
  await months.getByText("Every month in numbers").click();
  await expect(months.getByRole("columnheader")).toHaveText(["Month", "House"]);
  await months.getByRole("link", { name: "How the parties voted" }).click();
  await expect(page).toHaveURL("/votes/parties?congress=119&chamber=house");
});

test("beside votes of one kind, outcome, bill, or member, and on a later page, nothing is about all votes", async ({
  page,
}) => {
  for (const query of [
    "kind=passage",
    "outcome=passed",
    "bill=119-s-90103",
    "member=H001082",
    "page=5",
  ]) {
    await page.goto(`/votes?${query}`);
    await expect(
      page.getByRole("heading", { name: "Votes", exact: true }),
    ).toBeVisible();
    for (const name of overviewParts) {
      await expect(region(page, name), query).toHaveCount(0);
    }
    await expect(page.locator(".sticker"), query).toHaveCount(0);
  }
  // The last of them is past the end of the list.
  await expect(page.locator("#list")).toContainText(
    "This list has no page 5. Its last page is page 1.",
  );
  await page.getByRole("link", { name: "Go to page 1" }).click();
  await expect(page).toHaveURL("/votes?congress=119#list");
});

test("on a phone the kinds are behind one control that needs no script", async ({
  browser,
}) => {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 390, height: 900 },
  });
  const page = await context.newPage();
  await page.goto("/votes");
  const kinds = page.getByRole("navigation", { name: "Kind of vote" });
  await expect(kinds.getByRole("link")).toHaveCount(0);
  await kinds.locator("summary").click();
  await kinds.getByRole("link", { name: "Nomination 2" }).click();
  await expect(page).toHaveURL("/votes?congress=119&kind=nomination");
  await expect(kinds.locator("summary")).toContainText("Nomination");
  await context.close();
});

for (const width of [320, 390, 820, 1280, 2560]) {
  test(`at ${width} pixels the list fits, and its line touches no text or chart`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/votes");
    expect(await sidewaysScroll(page)).toBe(0);
    const { lines, pathsWithoutPoints, touched } = await page.evaluate(() => {
      const isShown = (element: Element) =>
        element.getClientRects().length > 0 &&
        getComputedStyle(element).visibility !== "hidden";
      const root = document.querySelector(".votes-page") ?? document.body;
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
      const things: { box: DOMRect; what: string }[] = [];
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement;
        if (!node.textContent?.trim() || !parent || !isShown(parent)) continue;
        if (
          parent.closest(
            "details:not([open]) > :not(summary), .for-screen-readers",
          )
        )
          continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        // A long title is cut after two lines, and the rest of it is not drawn.
        const cut = parent.closest(".title")?.getBoundingClientRect().bottom;
        for (const box of range.getClientRects()) {
          if (cut !== undefined && box.top >= cut - 1) continue;
          things.push({ box, what: node.textContent.trim().slice(0, 40) });
        }
      }
      for (const chart of root.querySelectorAll(".cells, .bar, .group svg")) {
        things.push({ box: chart.getBoundingClientRect(), what: "a chart" });
      }
      return {
        lines: [straight, boxes.length - straight],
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
    expect(lines[0]).toBeGreaterThan(6);
    expect(lines[1]).toBeGreaterThan(50);
    expect(pathsWithoutPoints).toBe(0);
    expect(touched).toEqual([]);
  });
}

test("the line, the rows, and the months are complete without scripts", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/votes");
  const lanes = page.locator(".metro-lane");
  await expect(lanes).toHaveCount(2);
  for (const lane of await lanes.all()) await expect(lane).toBeVisible();
  for (const row of await page.locator("li:has(.headline)").all()) {
    await expect(row.locator(".mark")).toBeVisible();
  }
  const months = region(page, "Party-line votes");
  await expect(months.locator(".port")).toHaveCount(2);
  await months.getByText("Every month in numbers").click();
  await expect(months.getByRole("table")).toBeVisible();
  await context.close();
});

test("with less motion asked for, nothing on the page moves", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/votes");
  await page.locator("li:has(.headline)").first().hover();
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

test("on a phone every link and control of the list is at least 44 pixels high", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/votes");
  await page.locator(".kinds summary").click();
  const small = await page
    .locator(".votes-page")
    .locator("a, button, summary")
    .evaluateAll((all) =>
      all
        .filter((element) => {
          if (element.getClientRects().length === 0) return false;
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
  expect(small).toEqual([]);
});

test("the headings of the list are in order", async ({ page }) => {
  await page.goto("/votes");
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

test("the next stops keep the Congress and the chamber", async ({ page }) => {
  await page.goto("/votes?chamber=senate");
  const next = page.getByRole("navigation", { name: "Keep going" });
  await expect(next.getByRole("link")).toHaveText([
    "How the parties voted",
    "How each member voted",
    "Nominations",
  ]);
  await next.getByRole("link", { name: "How each member voted" }).click();
  await expect(page).toHaveURL("/votes/members?congress=119&chamber=senate");
});

test("without a vote the page says so, and has no number", async ({ page }) => {
  await withServer(
    page,
    4,
    {
      DATABASE_URL: databaseWithoutRecords(process.env.E2E_DATABASE_URL ?? ""),
      E2E_NOW: e2eNow,
    },
    async (address) => {
      for (const width of [320, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const response = await page.goto(`${address}/votes`);
        expect(response?.status()).toBe(200);
        await expect(page.locator(".votes-page")).toContainText(
          "This site has no roll-call votes from the 119th Congress yet.",
        );
        await expect(
          page.locator(".matching, .sticker, .port.into, .numbers"),
        ).toHaveCount(0);
        for (const name of overviewParts) {
          await expect(region(page, name)).toHaveCount(0);
        }
        expect(await sidewaysScroll(page)).toBe(0);
      }
    },
  );
});
