// Takes a full-page screenshot of a mockup: node shot.mjs <file.html> <out.png> <width> [reduce]
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";

const [file, out, width = "1280", motion] = process.argv.slice(2);
if (!file || !out) {
  console.error("usage: node shot.mjs <file.html> <out.png> <width> [reduce]");
  process.exit(1);
}
const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: Number(width), height: Number(width) < 700 ? 844 : 1200 },
  reducedMotion: motion === "reduce" ? "reduce" : "no-preference",
});
const errors = [];
page.on("pageerror", (error) => errors.push(String(error)));
page.on("console", (message) => {
  if (message.type() === "error") errors.push(message.text());
});
await page.goto(pathToFileURL(path.resolve(file)).href, { waitUntil: "load" });
if (motion !== "reduce") {
  // Scroll through the page so that what appears on scroll has appeared.
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < height; y += 400) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await page.waitForTimeout(120);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(600);
}
const overflow = await page.evaluate(
  () => document.documentElement.scrollWidth - window.innerWidth,
);
await page.screenshot({ path: out, fullPage: true });
await browser.close();
console.log(`saved ${out}; sideways overflow: ${overflow}px; errors: ${errors.length}`);
for (const error of errors) console.log(`  ${error}`);
