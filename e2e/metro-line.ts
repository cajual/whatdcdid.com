import type { Page } from "@playwright/test";

/**
 * How many pieces the metro line of a page has, straight and drawn, and every text and chart that
 * one of them touches. `charts` selects what the line may not cross besides text.
 */
export function lineAndWhatItTouches(
  page: Page,
  charts: string,
): Promise<{ lines: number[]; touched: string[] }> {
  return page.evaluate((charts) => {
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
    for (const path of root.querySelectorAll<SVGGeometryElement>(
      "path.metro-colour",
    )) {
      const matrix = path.getScreenCTM();
      if (!isShown(path) || !matrix) continue;
      const length = path.getTotalLength();
      const count = Math.ceil((length * matrix.a) / 6);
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
      for (const box of range.getClientRects()) {
        things.push({ box, what: node.textContent.trim().slice(0, 40) });
      }
    }
    for (const chart of root.querySelectorAll(charts)) {
      things.push({ box: chart.getBoundingClientRect(), what: "a chart" });
    }
    return {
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
  }, charts);
}
