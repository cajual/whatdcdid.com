import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { expect, test } from "vitest";
import { treasuryRecords } from "../../test/treasury";
import type { MoneyPage } from "../queries/money";
import { fromCents } from "../treasury/cents";
import MoneyFigures from "./MoneyFigures.astro";

const container = await AstroContainer.create();

/** The text of the page's figures, with each run of white space as one space. */
async function textOf(page: MoneyPage): Promise<string> {
  const html = await container.renderToString(MoneyFigures, {
    props: { ...page },
  });
  return html
    .replace(/<wbr[^>]*>/g, "")
    .replace(/<style[\s\S]*?<\/style>|<[^>]+>/g, " ")
    .replaceAll("&#39;", "'")
    .replace(/\s+/g, " ")
    .replaceAll(" .", ".")
    .trim();
}

const records = treasuryRecords();
const days = records.days.map(
  ({ recordDate, total, heldByPublic, intragovernmental }) => ({
    recordDate,
    total: fromCents(total),
    heldByPublic: heldByPublic === null ? null : fromCents(heldByPublic),
    intragovernmental:
      intragovernmental === null ? null : fromCents(intragovernmental),
  }),
);
const [first, newest] = [days[0], days.at(-1)];
const yearBefore = days.find(({ recordDate }) => recordDate === "2025-12-12");
if (!first || !newest || !yearBefore) throw new Error("no record");

const full: MoneyPage = {
  debt: { newest, yearBefore, byYear: [first, newest] },
  months: records.months
    .filter(({ statementDate }) => statementDate === "2026-11-30")
    .map(({ receipts, outlays, deficit, ...month }) => ({
      ...month,
      receipts: fromCents(receipts),
      outlays: fromCents(outlays),
      deficit: fromCents(deficit),
    })),
  outlays: {
    statementDate: "2026-09-30",
    lines: records.lines
      .filter(({ statementDate }) => statementDate === "2026-09-30")
      .map(({ line, name, isTotal, yearToDate }) => ({
        line,
        name,
        isTotal,
        fiscalYearToDateAmount: fromCents(yearToDate),
      })),
  },
  updated: new Date("2026-12-15T11:30:00Z"),
};

test("each figure says which day, months, or statement it is of", async () => {
  const text = await textOf(full);
  for (const sentence of [
    "The newest record of the debt is for December 14, 2026. The newest monthly statement is for November 2026. This site last loaded figures from Treasury on December 15, 2026 at 11:30 AM UTC.",
    "National debt $40.81 trillion on December 14, 2026",
    "Deficit in fiscal year 2026 $1.99 trillion from October 2025 to September 2026",
    "Deficit so far in fiscal year 2027 $586.64 billion from October to November 2026",
    "$2.47 trillion more than on December 12, 2025, when it was $38.34 trillion.",
    "December 14, 2026 $40,813,138,718,473.76",
    "December 12, 2025 $38,339,541,810,902.33",
    "From October 1, 2025 to September 30, 2026, the government took in $5.40 trillion and paid out $7.39 trillion, a deficit of $1.99 trillion.",
    "From October to November 2026, the government took in $726.04 billion and paid out $1.31 trillion, a deficit of $586.64 billion. The same months a year earlier had a deficit of $457.61 billion.",
    "Outlays ▲ $114.70 billion more than a year earlier",
    "The 19 purposes and their names are Treasury's. Together they add up to $7.40 trillion.",
    "These amounts are from the statement for September 2026, which closed the year. The outlays of fiscal year 2026 further up, $7.39 trillion, are from the statement for November 2026, after Treasury changed some months. They are $4.15 billion less than this total.",
    "Undistributed Offsetting Receipts −$155.02 billion",
  ]) {
    expect(text).toContain(sentence);
  }
});

test("the page makes none of the claims the records do not support", async () => {
  // The rules are in docs/wiki/money-page.md.
  expect(await textOf(full)).not.toMatch(
    /today|right now|up to date|always|tax|per person|household|because|president|democrat|republican|debt limit|ceiling/i,
  );
});

test("the page says that a correction can come late", async () => {
  expect(await textOf(full)).toContain(
    "Each month is from the newest statement this site has loaded that has it. Treasury can change past figures, and a change can take a day or longer to reach this page.",
  );
});

test("a debt that fell, or is without its parts, is said so", async () => {
  const text = await textOf({
    ...full,
    debt: {
      newest: {
        ...yearBefore,
        recordDate: "2026-12-14",
        heldByPublic: null,
        intragovernmental: null,
      },
      yearBefore: { ...newest, recordDate: "2025-12-12" },
      byYear: [first],
    },
  });
  expect(text).toContain("$2.47 trillion less than on December 12, 2025");
  expect(text).not.toContain("Held by");
});

test("one month is “in” it, and a surplus is not a deficit", async () => {
  const months = full.months
    .filter(({ monthEnd }) => monthEnd !== "2026-11-30")
    .map((month) =>
      month.fiscalYear === 2027
        ? {
            ...month,
            receipts: "3000000.00",
            outlays: "1000000.00",
            deficit: "-2000000.00",
          }
        : month,
    );
  const text = await textOf({ ...full, months });
  expect(text).toContain(
    "In October 2026, the government took in $3.00 million and paid out $1.00 million, a surplus of $2.00 million. The same month a year earlier had a deficit of",
  );
  expect(text).toMatch(/Deficit or surplus \$2\.00 million Surplus/);
  expect(text).toContain("Surplus so far in fiscal year 2027 $2.00 million");
  // A surplus is not more or less than a deficit.
  expect(text).toContain("Deficit or surplus October 2026 $2.00 million");
});

test("after the last month of a fiscal year there is none of the next", async () => {
  const months = full.months.filter(({ fiscalYear }) => fiscalYear === 2026);
  const text = await textOf({ ...full, months });
  expect(text).toContain("No month of fiscal year 2027 has been loaded yet.");
  expect(text).not.toContain("Deficit so far");
});

test("a year with a month missing is not added up", async () => {
  const months = full.months.filter(
    ({ monthEnd }) => monthEnd !== "2026-03-31",
  );
  const text = await textOf({ ...full, months, outlays: null });
  expect(text).toContain(
    "Not every month of a fiscal year has been loaded yet.",
  );
  expect(text).toContain("Deficit so far in fiscal year 2027");
  expect(text).not.toContain("fiscal year 2026");
  expect(text).toContain(
    "The outlays by purpose of a complete fiscal year have not been loaded yet.",
  );
});

test("purposes that match the months need no word on a difference", async () => {
  const total = full.outlays?.lines.find(({ isTotal }) => isTotal);
  const months = full.months.map((month, index) => ({
    ...month,
    receipts: "0.00",
    outlays: index === 0 ? (total?.fiscalYearToDateAmount ?? "") : "0.00",
    deficit: index === 0 ? (total?.fiscalYearToDateAmount ?? "") : "0.00",
  }));
  expect(await textOf({ ...full, months })).not.toContain("further up");
});

test("before anything is loaded the page shows no number", async () => {
  const text = await textOf({
    debt: null,
    months: [],
    outlays: null,
    updated: null,
  });
  expect(text).toContain("No record of the debt has been loaded yet.");
  expect(text).toContain("No monthly statement has been loaded yet.");
  expect(text).not.toMatch(/\d/);
});
