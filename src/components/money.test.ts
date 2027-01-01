import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { expect, test } from "vitest";
import { treasuryRecords } from "../../test/treasury";
import { completeYears } from "../lib/money";
import type { MoneyPage } from "../queries/money";
import { fromCents } from "../treasury/cents";
import { fiscalMonths } from "../treasury/schemas";
import DebtChart from "./DebtChart.astro";
import MoneyFigures from "./MoneyFigures.astro";
import MoneyHead from "./money/MoneyHead.astro";
import YearsChart from "./money/YearsChart.astro";

const container = await AstroContainer.create();

/** What the page has under its title and below it. */
async function htmlOf(page: MoneyPage): Promise<string> {
  const props = { ...page };
  return (
    (await container.renderToString(MoneyHead, { props })) +
    (await container.renderToString(MoneyFigures, { props }))
  );
}

/** Its text, with each run of white space as one space. */
async function textOf(page: MoneyPage): Promise<string> {
  return (await htmlOf(page))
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
const previous = days.at(-2) ?? null;
const yearBefore = days.find(({ recordDate }) => recordDate === "2025-12-12");
if (!first || !newest || !yearBefore) throw new Error("no record");

const full: MoneyPage = {
  debt: { newest, previous, yearBefore, byYear: [first, newest] },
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

const definitions = [
  "The national debt is what the federal government has borrowed and not yet paid back, including from its own accounts.",
  "Receipts are taxes and other money the government took in, not counting money it borrowed.",
  "Outlays are the money it paid out, less some money it took in that Treasury counts against spending, and not counting repayment of debt.",
] as const;

test("each figure says which day, months, or statement it is of", async () => {
  const text = await textOf(full);
  for (const sentence of [
    "The newest record of the debt is for December 14, 2026. The newest monthly statement is for November 2026. This site last loaded figures from Treasury on December 15, 2026 at 11:30 AM UTC.",
    "National debt $40.81 trillion on December 14, 2026",
    "Deficit in fiscal year 2026 $1.99 trillion from October 2025 to September 2026",
    "Deficit in the first 2 months of fiscal year 2027 $586.64 billion from October to November 2026",
    "$2.47 trillion more than on December 12, 2025, when it was $38.34 trillion.",
    "December 14, 2026 $40,813,138,718,473.76",
    "December 12, 2025 $38,339,541,810,902.33",
    "From October 1, 2025 to September 30, 2026, the government had receipts of $5.40 trillion and outlays of $7.39 trillion, a deficit of $1.99 trillion.",
    "From October to November 2026, the government had receipts of $726.04 billion and outlays of $1.31 trillion, a deficit of $586.64 billion. The same months a year earlier had a deficit of $457.61 billion.",
    "Outlays ▲ $114.70 billion more than a year earlier",
    "The 19 purposes and their names are as Treasury's statement lists them. Together they add up to $7.40 trillion.",
    "These amounts are from the statement for September 2026, which closed the year. The outlays of fiscal year 2026 further up, $7.39 trillion, are from the statement for November 2026, after Treasury changed some months. They are $4.15 billion less than this total.",
    "Undistributed Offsetting Receipts −$155.02 billion",
  ]) {
    expect(text).toContain(sentence);
  }
});

test("the page makes none of the claims the records do not support", async () => {
  // The rules are in docs/wiki/money-page.md. Receipts are called taxes in their definition alone.
  const html = await htmlOf(full);
  const attributes = [
    ...html.matchAll(/\s(?:aria-label|data-name|title)="([^"]*)"/g),
  ]
    .map(([, words]) => words)
    .join(" ");
  expect(attributes).toContain("Line chart of the national debt");
  const text = (await textOf(full)).replace(definitions[1], "");
  expect(`${text} ${attributes}`).not.toMatch(
    /today|right now|up to date|always|tax|per person|household|because|president|democrat|republican|debt limit|ceiling|so far|\b(?:only|soared|current|latest)\b/i,
  );
});

test("the words are defined as Treasury's statement uses them", async () => {
  const text = await textOf(full);
  for (const definition of definitions) expect(text).toContain(definition);
});

test("the page says at all times that a correction can come late", async () => {
  const late =
    "Treasury can change past figures, and a change can take a day or longer to reach this page.";
  const text = await textOf(full);
  expect(text).toContain(late);
  // Above the sections, so that it covers the debt too.
  expect(text.indexOf(late)).toBeLessThan(text.indexOf("Who it is owed to"));
  expect(await textOf({ ...full, months: [], outlays: null })).toContain(late);
});

test("a year that lacks its last month is not called unfinished", async () => {
  const months = full.months.filter(
    ({ fiscalYear, monthEnd }) =>
      fiscalYear === 2026 && monthEnd !== "2026-09-30",
  );
  const text = await textOf({ ...full, months, outlays: null });
  expect(text).toContain("Deficit in the first 11 months of fiscal year 2026");
  expect(text).toContain("from October 2025 to August 2026");
  expect(text).not.toContain("so far");
});

test("one record of the debt is a point without an area under it", async () => {
  const areasOf = async (records: (typeof days)[number][]) =>
    (await container.renderToString(DebtChart, { props: { records } })).split(
      'class="area"',
    ).length - 1;
  expect(await areasOf([newest])).toBe(0);
  expect(await areasOf([first, newest])).toBe(1);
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
      previous: { ...newest, recordDate: "2026-12-11" },
      yearBefore: { ...newest, recordDate: "2025-12-12" },
      byYear: [first],
    },
  });
  expect(text).toContain("$2.47 trillion less than on December 12, 2025");
  expect(text).not.toContain("Held by");
  expect(text).toContain(
    "$824.53 billion a day is how much the debt fell on average from December 11, 2026 to December 14, 2026, the two newest records. Amounts are not adjusted for inflation.",
  );
});

test("two parts of nothing are not drawn", async () => {
  const text = await textOf({
    ...full,
    debt: {
      newest: { ...newest, heldByPublic: "0.00", intragovernmental: "0.00" },
      previous,
      yearBefore,
      byYear: [first, newest],
    },
  });
  expect(text).toContain("National debt $40.81 trillion");
  expect(text).not.toContain("Who it is owed to");
});

test("the note under the chart says what the last point is, and which record has none", async () => {
  const noteOf = async (records: { recordDate: string; total: string }[]) =>
    (await container.renderToString(DebtChart, { props: { records } })).replace(
      /\s+/g,
      " ",
    );
  const total = "40000000000000.00";
  const years = ["2024-12-31", "2025-12-31"].map((recordDate) => ({
    recordDate,
    total,
  }));
  const early = await noteOf([...years, { recordDate: "2026-01-05", total }]);
  expect(early).toContain(
    "The last point is the newest record, of January 5, 2026.",
  );
  expect(early).toContain(
    "The record of December 31, 2025 has no point while the newest one is at most 60 days later.",
  );
  const late = await noteOf([...years, { recordDate: "2026-12-14", total }]);
  expect(late).toContain(
    "The last point is the newest record, of December 14, 2026.",
  );
  expect(late).not.toContain("has no point");
});

test("no attribute of a drawing needs calc(), which only Chromium reads there", async () => {
  const html = await htmlOf(full);
  expect(html).toContain("<rect");
  expect(html).not.toMatch(/="[^"]*calc\(/);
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
    "In October 2026, the government had receipts of $3.00 million and outlays of $1.00 million, a surplus of $2.00 million. The same month a year earlier had a deficit of",
  );
  expect(text).toMatch(/Deficit or surplus \$2\.00 million Surplus/);
  expect(text).toContain(
    "Surplus in the first month of fiscal year 2027 $2.00 million",
  );
  // A surplus is not more or less than a deficit.
  expect(text).toContain("Deficit or surplus October 2026 $2.00 million");
});

test("after the last month of a fiscal year there is none of the next", async () => {
  const months = full.months.filter(({ fiscalYear }) => fiscalYear === 2026);
  const text = await textOf({ ...full, months });
  expect(text).toContain("No month of fiscal year 2027 has been loaded yet.");
  expect(text).not.toContain("Deficit in the first");
});

test("a year with a month missing is not added up", async () => {
  const months = full.months.filter(
    ({ monthEnd }) => monthEnd !== "2026-03-31",
  );
  const text = await textOf({ ...full, months, outlays: null });
  expect(text).toContain(
    "Not every month of a fiscal year has been loaded yet.",
  );
  expect(text).toContain("Deficit in the first 2 months of fiscal year 2027");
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

/** Complete fiscal years from 2020 on, with these deficits in trillions and receipts of 4. */
const yearsWith = (...deficits: number[]) =>
  deficits.flatMap((deficit, index) =>
    fiscalMonths(2020 + index).map(({ end }, month) => {
      const inFirst = (trillions: number) =>
        `${month === 0 ? trillions : 0}000000000000.00`;
      return {
        monthEnd: end,
        fiscalYear: 2020 + index,
        receipts: inFirst(4),
        outlays: inFirst(4 + deficit),
        deficit:
          deficit < 0 && month === 0
            ? `-${-deficit}000000000000.00`
            : inFirst(deficit),
        statementDate: end,
      };
    }),
  );

test("a surplus stands on the line with its word, and a deficit hangs from it with its own", async () => {
  const years = completeYears(yearsWith(1, -1, 2));
  const html = await container.renderToString(YearsChart, { props: { years } });
  const numbersOf = (kind: string) =>
    [
      ...html.matchAll(
        new RegExp(
          `<rect class="${kind}"[^>]* y="([^%]*)%"[^>]* height="([^%]*)%"`,
          "g",
        ),
      ),
    ].map(([, y, height]) => [Number(y), Number(height)] as const);
  const line = Number(/class="zero"[^>]* y1="([^%]*)%"/.exec(html)?.[1]);
  const [surplus] = numbersOf("surplus");
  const deficits = numbersOf("deficit");
  expect(numbersOf("surplus")).toHaveLength(1);
  expect((surplus?.[0] ?? 0) + (surplus?.[1] ?? 0)).toBeCloseTo(line, 5);
  expect(deficits.map(([y]) => y)).toEqual([line, line]);
  expect(deficits[1]?.[1]).toBeCloseTo(2 * (deficits[0]?.[1] ?? 0), 1);
  const words = [...html.matchAll(/>(Deficit|Surplus)<\/text>/g)].map(
    ([, word]) => word,
  );
  expect(words).toEqual(["Deficit", "Surplus", "Deficit"]);
  expect(html).toContain("1 of them has a surplus.");
});

test("a year with a month missing has an empty place, and the chart, its tip, and the table say so", async () => {
  const months = yearsWith(1, 1, 2, 3).filter(
    ({ fiscalYear, monthEnd }) =>
      fiscalYear !== 2021 || monthEnd <= "2020-12-31",
  );
  const page = { ...full, months, outlays: null };
  const html = await htmlOf(page);
  const [chart = ""] =
    /<div class="years"[\s\S]*?<\/svg>\s*<div[\s\S]*$/.exec(html) ?? [];
  expect(chart.match(/<rect class="in"/g)).toHaveLength(3);
  // Four places, and the second of them has the year but no bar.
  expect(chart).toMatch(/<text x="37\.5%"[^>]*>2021<\/text>/);
  expect(chart).toContain("2021: 3 months loaded</text>");
  expect(chart).toContain(
    "of 3 fiscal years, from 2020 to 2023. Each of them has a deficit. Fiscal year 2021 has no bars, with 3 months loaded.",
  );
  const text = await textOf(page);
  expect(text).toContain("Each complete fiscal year from 2020 to 2023");
  expect(text).toContain(
    "A year between them without all 12 has an empty place.",
  );
  expect(text).toContain(
    "2021 Not complete: 3 months loaded 2020 $4.00 trillion",
  );
  expect(text).toContain("Fiscal year 2021 Not complete: 3 months loaded");
  const whole = await textOf({ ...page, months: yearsWith(1, 1, 2, 3) });
  expect(whole).toContain("Each fiscal year from 2020 to 2023");
  expect(whole).not.toMatch(/empty place|Not complete/);
});

test("the years are compared with each other, and a surplus is named if one is stored", async () => {
  const text = await textOf({
    ...full,
    months: yearsWith(1, -1, 2, 1, 3),
    outlays: null,
  });
  for (const sentence of [
    "Far from the norm Fiscal year 2024 Deficit of the fiscal year",
    "Median for the 5 complete fiscal years this site has loaded, 2020 to 2024 $1.00 trillion",
    "The median is the middle year when all of them are put in order, or halfway between the two in the middle.",
    "2024 is the fiscal year with the largest deficit of the 5 complete ones this site has loaded, 2020 to 2024: $3.00 trillion. Amounts are not adjusted for inflation.",
    "2021 is the last fiscal year with a surplus of the 5 complete ones this site has loaded, 2020 to 2024: $1.00 trillion. Amounts are not adjusted for inflation.",
  ]) {
    expect(text).toContain(sentence);
  }
});

test("with one complete year there is no chart of years and nothing to compare it with", async () => {
  const text = await textOf({
    ...full,
    months: full.months.filter(({ fiscalYear }) => fiscalYear === 2026),
  });
  expect(text).toContain("a deficit of $1.99 trillion");
  expect(text).not.toMatch(/Each fiscal year|largest deficit|Median|norm/);
});

test("the line that goes into the ground above the chart of years comes out below it, also without a callout", async () => {
  const portsIn = async (months: MoneyPage["months"]) => {
    const html = await htmlOf({ ...full, debt: null, months, outlays: null });
    expect(html).toContain('class="years"');
    return [...html.matchAll(/class="port (into|out)"/g)].map(
      ([, kind]) => kind,
    );
  };
  // Out of the title, into the ground above the chart, and out below it.
  const ports = ["out", "into", "out"];
  expect(await portsIn(yearsWith(1, 2))).toEqual(ports);
  // Two equal deficits have no largest, and two years no middle one.
  expect(await portsIn(yearsWith(1, 1))).toEqual(ports);
});
