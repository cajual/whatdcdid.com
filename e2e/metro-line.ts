import type { Page } from "@playwright/test";

/**
 * How many pieces the metro line of a page has, straight and drawn, and every text and chart that
 * one of them touches. `root` selects the body of the page, and `charts` what the line may not
 * cross besides text. `joint` is how many pixels the line may run into a chart from above or below,
 * where it goes into the ground at the chart's edge and has to leave no gap. A test also has to check that `pathsWithoutPoints` is 0, because a drawn
 * piece that is not followed touches nothing.
 */
export function lineAndWhatItTouches(
  page: Page,
  {
    root: rootSelector,
    charts,
    joint = 0,
  }: { root: string; charts: string; joint?: number },
): Promise<{
  lines: [straight: number, drawn: number];
  pathsWithoutPoints: number;
  touched: string[];
}> {
  return page.evaluate(
    ({ rootSelector, charts, joint }) => {
      const isShown = (element: Element) =>
        element.getClientRects().length > 0 &&
        getComputedStyle(element).visibility !== "hidden";
      const root = document.querySelector(rootSelector);
      if (!root) throw new Error(`The page has no ${rootSelector}`);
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
      for (const chart of root.querySelectorAll(charts)) {
        const { x, y, width, height } = chart.getBoundingClientRect();
        things.push({
          box: new DOMRect(x, y + joint, width, height - 2 * joint),
          what: "a chart",
        });
      }
      return {
        lines: [straight, boxes.length - straight] as [number, number],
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
    },
    { rootSelector, charts, joint },
  );
}
