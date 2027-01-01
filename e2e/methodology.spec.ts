import { expect, test } from "@playwright/test";
import { presidentialDocumentKinds } from "../src/db/schema";
import { stateWords } from "../src/lib/nominations";
import { kindDefinitions, kindWords } from "../src/lib/president";
import { displayStages, stageLabel } from "../src/lib/stages";
import { castLabels, voteKindLabels } from "../src/lib/votes";

test("the navigation leads to the methodology page", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "How this works" })
    .click();
  await expect(page).toHaveURL("/methodology");
  await expect(page).toHaveTitle("Methodology | What DC Did");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Methodology",
  );
});

test("it shows no data, so it has no footer to give a time", async ({
  page,
}) => {
  await page.goto("/methodology");
  await expect(page.getByRole("contentinfo")).toHaveCount(0);
});

test("it has a section for stages, which defines every label the site uses", async ({
  page,
}) => {
  await page.goto("/methodology");
  const stages = page.locator("#stages");
  await expect(stages.getByRole("heading").first()).toHaveText(
    "How a bill's stage is worked out",
  );
  const main = page.getByRole("main");
  for (const stage of displayStages) {
    await expect(main, stage).toContainText(stageLabel(stage));
  }
});

test("it has a section for cosponsors, which says who is not counted", async ({
  page,
}) => {
  await page.goto("/methodology");
  const cosponsors = page.locator("#cosponsors");
  await expect(cosponsors.getByRole("heading")).toHaveText("Cosponsors");
  await expect(cosponsors).toContainText("withdrew");
});

test("it has a section for votes, which defines every kind and every cast", async ({
  page,
}) => {
  await page.goto("/methodology");
  const votes = page.locator("#votes");
  await expect(votes.getByRole("heading").first()).toHaveText("Votes");
  for (const label of [
    ...Object.values(voteKindLabels),
    ...Object.values(castLabels),
    "The House's record lists a member only in the votes they took part in or could have",
  ]) {
    await expect(votes, label).toContainText(label);
  }
});

test("it has a section for the president's documents, which defines every kind", async ({
  page,
}) => {
  await page.goto("/methodology");
  const documents = page.locator("#president");
  await expect(documents.getByRole("heading").first()).toHaveText(
    "The president's documents",
  );
  for (const kind of presidentialDocumentKinds) {
    await expect(documents, kind).toContainText(kindWords[kind].one);
    await expect(documents, kind).toContainText(kindDefinitions[kind]);
  }
});

test("it has a section for nominations, which defines every outcome", async ({
  page,
}) => {
  await page.goto("/methodology");
  const nominations = page.locator("#nominations");
  await expect(nominations.getByRole("heading")).toHaveText("Nominations");
  for (const { many } of Object.values(stateWords)) {
    await expect(nominations, many).toContainText(`“${many}”`);
  }
});

test("it has a section for the Supreme Court, and says what of the courts is missing", async ({
  page,
}) => {
  await page.goto("/methodology");
  const courts = page.locator("#courts");
  await expect(courts.getByRole("heading")).toHaveText("The Supreme Court");
  for (const word of ["Signed", "Unsigned", "docket number", "26A560"]) {
    await expect(courts, word).toContainText(word);
  }
  const missing = page.locator("#missing");
  await expect(missing).toContainText("covers only the Supreme Court");
  await expect(missing).toContainText(
    "The site also does not include what federal agencies do.",
  );
});

test("it has a section for money, which says what a correction does", async ({
  page,
}) => {
  await page.goto("/methodology");
  const money = page.locator("#money");
  await expect(money.getByRole("heading")).toHaveText("Money");
  await expect(money).toContainText("total public debt outstanding");
  await expect(money).toContainText(
    "can therefore take a day or longer to reach the site",
  );
});

test("it has a section for topics, which says what is labeled so far", async ({
  page,
}) => {
  await page.goto("/methodology");
  const topics = page.locator("#topics");
  await expect(topics.getByRole("heading")).toHaveText("Topics");
  await expect(topics).toContainText("Only bills and resolutions have a topic");
});

test("it links to its sources", async ({ page }) => {
  await page.goto("/methodology");
  const sources = page.locator("section").filter({
    has: page.getByRole("heading", { name: "Sources", exact: true }),
  });
  const links = await sources
    .getByRole("link")
    .evaluateAll((all) => all.map((link) => link.getAttribute("href")));
  expect(links).toEqual([
    "https://www.congress.gov/",
    "https://api.congress.gov/",
    "https://bioguide.congress.gov/",
    "https://www.senate.gov/",
    "https://www.federalregister.gov/presidential-documents",
    "https://www.supremecourt.gov/",
    "https://fiscaldata.treasury.gov/",
  ]);
});

test("every link to a part of the page leads to a section", async ({
  page,
}) => {
  const targets = new Set<string>();
  // The pages that link to a definition: a bill without a stage and one with cosponsors.
  for (const path of [
    "/",
    "/methodology",
    "/bills/119/hres/9002",
    "/bills/119/hr/139",
    "/votes",
    "/bills/parties",
    "/votes/parties",
    "/votes/members",
    "/president",
    "/nominations",
    "/courts",
    "/topics",
    "/money",
  ]) {
    await page.goto(path);
    const hrefs = await page
      .getByRole("main")
      .locator(
        // A "#" alone is a part of the page it is on.
        path === "/methodology"
          ? 'a[href^="/methodology#"], a[href^="#"]'
          : 'a[href^="/methodology#"]',
      )
      .evaluateAll((all) =>
        all.map((link) => (link as HTMLAnchorElement).hash),
      );
    for (const hash of hrefs) targets.add(hash);
  }
  expect(targets).toContain("#counts");
  expect(targets).toContain("#no-stage");
  expect(targets).toContain("#cosponsors");
  expect(targets).toContain("#votes");
  expect(targets).toContain("#party-bills");
  expect(targets).toContain("#party-votes");
  expect(targets).toContain("#president");
  expect(targets).toContain("#nominations");
  expect(targets).toContain("#courts");
  expect(targets).toContain("#topics");
  expect(targets).toContain("#money");
  await page.goto("/methodology");
  for (const hash of targets) {
    await expect(page.locator(`section${hash}`), hash).toHaveCount(1);
  }
});

test("its headings are in order, and it is not wider than a phone's screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/methodology");
  const levels = await page
    .locator("h1, h2, h3, h4")
    .evaluateAll((all) => all.map(({ tagName }) => Number(tagName[1])));
  expect(levels.filter((level) => level === 1)).toHaveLength(1);
  for (const [index, level] of levels.entries()) {
    expect(level - (levels[index - 1] ?? 0)).toBeLessThanOrEqual(1);
  }
  const overflow = await page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    return scrollWidth - clientWidth;
  });
  expect(overflow).toBe(0);
});

test("the links at the top name every section, in order", async ({ page }) => {
  await page.goto("/methodology");
  const links = await page
    .getByRole("navigation", { name: "On this page" })
    .getByRole("link")
    .evaluateAll((all) =>
      all.map((link) => [link.getAttribute("href"), link.textContent?.trim()]),
    );
  const sections = await page
    .locator("main section[id]")
    .evaluateAll((all) =>
      all.map((section) => [
        `#${section.id}`,
        section.querySelector("h2")?.textContent?.trim(),
      ]),
    );
  expect(links).toEqual(sections);
});
