import { expect, test } from "@playwright/test";
import { pagePaths } from "./pages";

test("every link that leaves the site says so and opens a new tab, and no other link does", async ({
  page,
}) => {
  test.slow();
  await page.goto("/");
  // Every page a reader can reach by links: one visit for each path, whatever its filters.
  const { visited, outside, faults } = await page.evaluate(async (starts) => {
    const queue = [...starts, "/nowhere"];
    const seen = new Set(queue.map((path) => path.replace(/\?.*/, "")));
    const faults: string[] = [];
    let visited = 0;
    let outside = 0;
    for (let path = queue.shift(); path; path = queue.shift()) {
      const response = await fetch(path);
      const html = await response.text();
      if (response.status !== 200 && path !== "/nowhere") {
        faults.push(`${path} answered ${response.status}`);
      }
      visited += 1;
      const parsed = new DOMParser().parseFromString(html, "text/html");
      for (const link of parsed.querySelectorAll("a")) {
        const url = new URL(link.getAttribute("href") ?? "", location.origin);
        const where = `${path}: ${link.outerHTML.slice(0, 200)}`;
        if (url.origin === location.origin) {
          if (link.hasAttribute("target")) faults.push(where);
          if (!seen.has(url.pathname)) {
            seen.add(url.pathname);
            queue.push(url.pathname);
          }
          continue;
        }
        outside += 1;
        const name = link.getAttribute("aria-label") ?? link.textContent;
        const isMarked =
          link.target === "_blank" &&
          link.relList.contains("noopener") &&
          link.relList.contains("noreferrer") &&
          link.querySelector("svg[data-leaves-site]") !== null &&
          name?.trim().endsWith("(opens in a new tab)");
        if (!isMarked) faults.push(where);
      }
    }
    return { visited, outside, faults };
  }, pagePaths);
  expect(faults).toEqual([]);
  expect(visited).toBeGreaterThan(pagePaths.length);
  expect(outside).toBeGreaterThan(pagePaths.length);
});
