import { z } from "zod";
import { sumOf, toCents } from "./cents";

// The Treasury's Fiscal Data API: the debt by day, and two tables of the Monthly Treasury
// Statement. See docs/wiki/integration-treasury.md.

const root = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/";

/** Every row of a dataset, or those of `from` and later, on one page of the most rows it allows. */
const urlOf = (dataset: string, sort: string) => (from: string | null) =>
  `${root}${dataset}?${from === null ? "" : `filter=record_date:gte:${from}&`}sort=${sort}&page[size]=10000`;

export const debtUrl = urlOf("v2/accounting/od/debt_to_penny", "record_date");
export const table1Url = urlOf(
  "v1/accounting/mts/mts_table_1",
  "record_date,src_line_nbr",
);
export const table9Url = urlOf(
  "v1/accounting/mts/mts_table_9",
  "record_date,src_line_nbr",
);

// Postgres text cannot hold a NUL.
const text = z.string().regex(/^[^\0]+$/);

/** An amount in cents. The column holds 18 digits before the point. */
const amount = z
  .string()
  .regex(/^-?\d{1,18}(\.\d{1,2})?$/)
  .transform(toCents);

/** The API gives a missing value as the text "null". Any other text that is no amount is a fault. */
const noValue = z.literal("null").transform(() => null);
const optionalAmount = z.union([noValue, amount]);

const answer = <T>(row: z.ZodType<T>) =>
  z
    .object({
      data: z.array(row),
      meta: z.object({ "total-count": z.number().int() }),
    })
    .transform(({ data, meta }) => ({
      rows: data,
      /** How many rows the API says match, on every page. */
      total: meta["total-count"],
    }));

// Every day from this one on has both parts. Before it, 45 days have them and 2,958 do not.
const firstDayWithParts = "2005-03-31";
// In cents. The parts of February 1, 2011 are three cents over the total, and no others are off.
const partsTolerance = 10n;

export const debtAnswer = answer(
  z
    .object({
      record_date: z.iso.date(),
      tot_pub_debt_out_amt: amount,
      debt_held_public_amt: optionalAmount,
      intragov_hold_amt: optionalAmount,
    })
    .transform((row) => ({
      recordDate: row.record_date,
      total: row.tot_pub_debt_out_amt,
      heldByPublic: row.debt_held_public_amt,
      intragovernmental: row.intragov_hold_amt,
    }))
    .superRefine((row, { addIssue }) => {
      const { recordDate, total, heldByPublic, intragovernmental } = row;
      const fail = (problem: string) =>
        addIssue({
          code: "custom",
          message: `the debt of ${recordDate} ${problem}`,
        });
      if (total <= 0n) fail("is not above zero");
      if (heldByPublic === null && intragovernmental === null) {
        if (recordDate >= firstDayWithParts) fail("has no parts");
      } else if (heldByPublic === null || intragovernmental === null) {
        fail("has one part without the other");
      } else {
        const difference = heldByPublic + intragovernmental - total;
        if (difference > partsTolerance || difference < -partsTolerance) {
          fail("is not the sum of its parts");
        }
      }
    }),
);

const lineFields = {
  /** The last day of the month that the statement is for, on each of its lines. */
  record_date: z.iso.date(),
  src_line_nbr: z
    .string()
    .regex(/^\d{1,6}$/)
    .transform(Number),
  // These two are new in every statement, so they only tell which lines belong together.
  classification_id: text,
  parent_id: z.union([noValue, text]),
  classification_desc: text,
};

const lineOf = (row: {
  record_date: string;
  src_line_nbr: number;
  classification_id: string;
  parent_id: string | null;
  classification_desc: string;
}) => ({
  statementDate: row.record_date,
  line: row.src_line_nbr,
  id: row.classification_id,
  parentId: row.parent_id,
  name: row.classification_desc,
});

export const table1Answer = answer(
  z
    .object({
      ...lineFields,
      current_month_gross_rcpt_amt: optionalAmount,
      current_month_gross_outly_amt: optionalAmount,
      current_month_dfct_sur_amt: optionalAmount,
    })
    .transform((row) => ({
      ...lineOf(row),
      amounts: {
        receipts: row.current_month_gross_rcpt_amt,
        outlays: row.current_month_gross_outly_amt,
        deficit: row.current_month_dfct_sur_amt,
      },
    })),
);

export const table9Answer = answer(
  z
    .object({
      ...lineFields,
      // "F" for a purpose ("function"). The same table lists the kinds of receipts.
      record_type_cd: text,
      current_month_rcpt_outly_amt: optionalAmount,
      current_fytd_rcpt_outly_amt: optionalAmount,
      prior_fytd_rcpt_outly_amt: optionalAmount,
    })
    .transform((row) => ({
      ...lineOf(row),
      isPurpose: row.record_type_cd === "F",
      amounts: {
        month: row.current_month_rcpt_outly_amt,
        yearToDate: row.current_fytd_rcpt_outly_amt,
        priorYearToDate: row.prior_fytd_rcpt_outly_amt,
      },
    })),
);

/** The federal fiscal year of a day. It starts on October 1 and has the number of the year it ends in. */
export function fiscalYearOf(day: string): number {
  return Number(day.slice(0, 4)) + (day.slice(5, 7) >= "10" ? 1 : 0);
}

const monthName = new Intl.DateTimeFormat("en-US", {
  month: "long",
  timeZone: "UTC",
});

/** The twelve months of a fiscal year, October first, with the last day of each. */
export function fiscalMonths(year: number): { name: string; end: string }[] {
  return Array.from({ length: 12 }, (_, index) => {
    // Day 0 of a month is the last day of the one before it.
    const end = new Date(Date.UTC(year - 1, 10 + index, 0));
    return {
      name: monthName.format(end),
      end: end.toISOString().slice(0, 10),
    };
  });
}

type Amounts<Key extends string> = Record<Key, bigint>;

/** The amounts of a line that has to have them all. */
function amountsOf<Key extends string>(
  { name, amounts }: { name: string; amounts: Record<Key, bigint | null> },
  fail: (problem: string) => Error,
): Amounts<Key> {
  if (Object.values(amounts).includes(null)) {
    throw fail(`is unusable: ${name} has no amount`);
  }
  return amounts as Amounts<Key>;
}

/** Whether each amount of `total` is the sum of that amount in `parts`. */
const addsUp = <Key extends string>(
  parts: Amounts<Key>[],
  total: Amounts<Key>,
) =>
  (Object.keys(total) as Key[]).every(
    (key) => sumOf(parts.map((part) => part[key])) === total[key],
  );

/** Records from Treasury that arrived whole and failed a check of ours. */
export class CheckError extends Error {
  override name = "CheckError";
}

const failureOf = (table: number, statementDate: string) => (problem: string) =>
  new CheckError(`treasury: table ${table} of ${statementDate} ${problem}`);

export type StatementMonth = Amounts<"receipts" | "outlays" | "deficit"> & {
  monthEnd: string;
  fiscalYear: number;
  statementDate: string;
};

/**
 * Every month of every statement. A statement has the whole fiscal year before its own, and its
 * own up to its month. It throws if one has other months or does not add up.
 */
export function monthsOf(
  rows: z.infer<typeof table1Answer>["rows"],
): StatementMonth[] {
  const byStatement = Map.groupBy(rows, ({ statementDate }) => statementDate);
  return [...byStatement].flatMap(([statementDate, lines]) => {
    const fail = failureOf(1, statementDate);
    const year = fiscalYearOf(statementDate);
    if (!fiscalMonths(year).some(({ end }) => end === statementDate)) {
      throw fail("is not of the last day of a month");
    }
    const years = [year - 1, year];
    const headings = lines.filter(({ parentId }) => parentId === null);
    const expected = years.map((each) => `FY ${each}`);
    if (headings.map(({ name }) => name).join() !== expected.join()) {
      throw fail(`does not have the headings ${expected.join(" and ")}`);
    }
    let read = headings.length;
    const months = years.flatMap((fiscalYear, index) => {
      const ofYear = lines.filter(
        ({ parentId }) => parentId === headings[index]?.id,
      );
      read += ofYear.length;
      const [total, ...others] = ofYear.filter(
        ({ name }) => name === "Year-to-Date",
      );
      if (!total || others.length > 0) {
        throw fail(`fiscal year ${fiscalYear} does not have one year to date`);
      }
      const ends = fiscalMonths(fiscalYear).filter(
        ({ end }) => end <= statementDate,
      );
      const details = ofYear.filter((line) => line !== total);
      if (
        details.map(({ name }) => name).join() !==
        ends.map(({ name }) => name).join()
      ) {
        throw fail(
          `is unusable: fiscal year ${fiscalYear} does not have the months it should`,
        );
      }
      const amounts = details.map((line, place) => {
        const values = amountsOf(line, fail);
        // The table has a check constraint for this, whose error would not name the month.
        if (values.deficit !== values.outlays - values.receipts) {
          throw fail(
            `is unusable: the deficit of the month to ${ends[place]?.end} is not its outlays less its receipts`,
          );
        }
        return values;
      });
      if (!addsUp(amounts, amountsOf(total, fail))) {
        throw fail(
          `is unusable: the months of fiscal year ${fiscalYear} do not add up to its year to date`,
        );
      }
      return ends.flatMap(({ end }, place) => {
        const values = amounts[place];
        return values
          ? [{ monthEnd: end, fiscalYear, ...values, statementDate }]
          : [];
      });
    });
    if (read !== lines.length) {
      throw fail("has a line that belongs to neither year");
    }
    return months;
  });
}

export type OutlayLine = Amounts<"month" | "yearToDate" | "priorYearToDate"> & {
  statementDate: string;
  line: number;
  name: string;
  isTotal: boolean;
};

/** The purposes and the total of every statement's outlays. It throws if they do not add up. */
export function outlaysOf(
  rows: z.infer<typeof table9Answer>["rows"],
): OutlayLine[] {
  const byStatement = Map.groupBy(rows, ({ statementDate }) => statementDate);
  return [...byStatement].flatMap(([statementDate, lines]) => {
    const fail = failureOf(9, statementDate);
    const [heading, ...others] = lines.filter(
      ({ parentId, name }) => parentId === null && name === "Net Outlays",
    );
    if (!heading || others.length > 0) {
      throw fail("does not have one list of outlays");
    }
    const outlays = lines.filter(({ parentId }) => parentId === heading.id);
    const purposes = outlays.filter(({ isPurpose }) => isPurpose);
    if (purposes.length !== lines.filter(({ isPurpose }) => isPurpose).length) {
      throw fail("has a purpose outside the outlays");
    }
    const [total, ...unknown] = outlays.filter(({ isPurpose }) => !isPurpose);
    if (total?.name !== "Total" || unknown.length > 0) {
      throw fail("has an outlay that is neither a purpose nor the total");
    }
    if (new Set(purposes.map(({ name }) => name)).size !== purposes.length) {
      throw fail("is unusable: two purposes have one name");
    }
    const sums = amountsOf(total, fail);
    if (
      !addsUp(
        purposes.map((line) => amountsOf(line, fail)),
        sums,
      )
    ) {
      throw fail("is unusable: the purposes do not add up to the total");
    }
    return outlays.map((line) => ({
      statementDate,
      line: line.line,
      name: line.name,
      isTotal: line === total,
      ...amountsOf(line, fail),
    }));
  });
}
