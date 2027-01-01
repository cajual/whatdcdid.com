# The money page

`/money` shows the national debt and what the federal government took in and paid out. Every figure comes from the US Treasury through the source `treasury`; [Treasury](integration-treasury.md) says how it is loaded. `moneyPage` in `src/queries/money.ts` reads it in one snapshot with six queries, and `src/lib/money.ts` has the sums, the words, and the places in the drawings.

## What each figure counts

| Figure | What it counts |
| --- | --- |
| National debt, and its two parts | The newest record in `treasury_debt`, with its date |
| Change over a year | The newest total less that of the last record on or before the same day a year earlier. Both dates are shown, because that day can be a weekend or a holiday |
| The debt over time | The last record of each calendar year since 1993, each at its own date, and so the newest record last. A point for every business day would be 8,465 numbers in the table |
| Fiscal year | The sum of the twelve months of the newest fiscal year that has all twelve |
| Fiscal year so far | The sum of its months from October to the newest one, beside the same months a year earlier. It is left out if a month between is missing, and after a September until the statement for October |
| Purposes | The lines of the September statement that closed the same fiscal year, and their total |

The outlays of the fiscal year and the total of the purposes can differ. Treasury restates months after September, and the months come from the newest statement, while the purposes stay as the September statement has them. For fiscal year 2026 it was $7.39 trillion and $7.40 trillion. The page says which statement each is from and how large the difference is.

The page leads with three of these: the debt, the deficit of the complete fiscal year, and the deficit of the year so far. Each is a link to its section. They are not `KeyFigures`, because each needs the date or the months it is for, and two of them side by side do not fit on a phone.

There are two kinds of freshness, and the page has both: when a run last succeeded, under the three figures and in the footer, and the date of the newest record. The newest record can be several days old without anything being wrong.

A run can succeed without having read the full history, and a correction to an old record is then not in the database ([Treasury](integration-treasury.md#when-a-run-fails)). The page does not say when that happens. It says at all times that a change by Treasury can take a day or longer to arrive, and nothing on it may claim that past figures are current.

## How amounts are written

`formatMoney` is the only format for a large amount: two digits after the point and the word "trillion", "billion", or "million", such as "$40.90 trillion". It rounds half away from zero and chooses the word after rounding, so $999.995 billion is "$1.00 trillion". An amount below a million is written in full. A negative amount has a minus sign before the dollar sign. `formatExactMoney` gives the same amount to the cent, and every rounded amount of a record or a sum has it beside it or in a table under it. Only the differences have none: how much the debt changed, how the year so far differs from the year before, and how far the two totals of outlays are apart. They can be worked out from the exact amounts. Rounded amounts may not add up, and the exact ones do.

The sums are made in whole cents. Only the places in the drawings are JavaScript numbers.

## What the page must not say

- **Why the debt or the deficit changed.** The records do not say. Nothing on the page links a figure to a law, a president, a party, or a Congress, and nothing else may be drawn over the chart.
- **That the debt grew by the deficit.** In fiscal year 2026 the deficit was $1.99 trillion and the debt grew by $2.53 trillion.
- **"Today", or a figure that counts up.** It would invent values between two records.
- **A share for each person or household.** It needs a figure from another source and suggests a bill nobody will get.
- **"Taxes" for receipts,** because customs duties and other money are among them.
- **What is inside a purpose,** or that its money went to people directly. The names are Treasury's.
- **Anything about the debt limit,** which applies to a different figure.
- **That an amount is final, or that corrections are up to date.** Months are restated, and a correction can arrive late.

A test of the page's text looks for the words that would break these rules.

## The drawings

The chart of the debt starts at zero and has no second line. Its axis has up to five steps and not four as the other charts, because with four it went to $60 trillion for a debt of $41 trillion. The note under it says that amounts are not adjusted for inflation, which makes earlier ones look smaller.

The two parts of the debt are one bar. It is split by their share of their own sum, because on one day in 2011 that sum is not the total.

The complete fiscal year is two bars, money in and money out, on one scale. The hollow part after the shorter bar is the deficit, or the surplus if more came in.

The year so far has a pair of bars for receipts, outlays, and the deficit, beside the same months a year earlier. All six are on one scale. If one of the two years has a surplus and the other a deficit, no difference is given, because one is not more or less of the other. An arrow beside a difference only says up or down. It has no colour of its own, because the page does not say which is good.

Money in and the debt are in the accent of the section, and money out is in `--line2`. An earlier rust for money out was too near the red of the Republicans. The [design system](design-system.md) has the rules. No drawing depends on them, since every bar has its label and its amount.

The purposes are bars on one scale, in order of their amounts, and in Treasury's order where two are equal. A purpose below zero goes to the left of the line where the others start and is hollow. A pie chart could not show it, and without it the rest would not add up to the total.

## For the methodology page

Heading "Money", with the id `money`. The page links to it once the section exists.

> The figures on money come from two records of the US Treasury. The national debt is from Debt to the Penny, which has one record for each business day. It is the figure Treasury calls total public debt outstanding. The page compares the newest record with the last one on or before the same day a year earlier. The chart has the last record of each calendar year since 1993, and the newest record.
>
> Receipts, outlays, and the deficit are from the Monthly Treasury Statement. The site adds up the months of a fiscal year, which runs from October 1 to September 30 and is named after the year it ends in. A year is shown as complete only when all twelve months are loaded. Treasury changes the figures of past months in later statements, and the site uses the newest statement it has loaded that has the month. A change Treasury makes to an older record can take a day or longer to reach the site.
>
> What the money was paid out for is from the September statement, which closes the fiscal year. The purposes and their names are Treasury's, and the site lists them by amount. Because months can change after that statement, their total can differ from the outlays of the same year, and the page says by how much.
>
> Each time it loads these records, the site checks that Treasury's months and purposes add up to Treasury's own totals. If they do not, it keeps the figures it had and the time of the last update does not move. Large amounts are rounded to two digits after the point, and the exact amount of each record and each sum is on the same page. No amount is adjusted for inflation.
>
> The records do not say why an amount changed, so the site does not either.
