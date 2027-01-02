# The money page

`/money` shows the national debt and what the federal government took in and paid out. Every figure comes from the US Treasury through the source `treasury`; [Treasury](integration-treasury.md) says how it is loaded. `moneyPage` in `src/queries/money.ts` reads it in one snapshot with six queries, and `src/lib/money.ts` has the sums, the words, and the places in the drawings.

## What each figure counts

| Figure | What it counts |
| --- | --- |
| National debt, and its two parts | The newest record in `treasury_debt`, with its date |
| Change over a year | The newest total less that of the last record on or before the same day a year earlier. Both dates are shown, because that day can be a weekend or a holiday |
| The debt over time | The last record of each calendar year since 1993, each at its own date, and so the newest record last. While the newest record is at most 60 days past the last one of the year before, that one is left out of the chart and its table, because the two points would stand on top of each other. The note under the chart names both days. A point for every business day would be 8,465 numbers in the table |
| Fiscal year | The sum of the twelve months of the newest fiscal year that has all twelve |
| The first months of a fiscal year | The sum of its months from October to the newest one, beside the same months a year earlier. It is left out if a month between is missing, and after a September until the statement for October |
| Each fiscal year | The same sum for every fiscal year that has all twelve months, which on 2027-01-01 were 2014 to 2026. A year with a month missing has no bars. Between two complete years it keeps an empty place, which says how many of its months are loaded |
| Purposes | The lines of the September statement that closed the same fiscal year, and their total |

The outlays of the fiscal year and the total of the purposes can differ. Treasury restates months after September, and the months come from the newest statement, while the purposes stay as the September statement has them. For fiscal year 2026 it was $7.39 trillion and $7.40 trillion. The page says which statement each is from and how large the difference is.

The page leads with three of these, on the colour of its title: the debt, the deficit of the complete fiscal year, and the deficit of the first months of the next one. Each is a link to its part. They are not `KeyFigures`, because each needs the date or the months it is for.

There are two kinds of freshness, and the page has both: when a run last succeeded, in the note under the title and in the footer, and the date of the newest record. The newest record can be several days old without anything being wrong.

A run can succeed without having read the full history, and a correction to an old record is then not in the database ([Treasury](integration-treasury.md#when-a-run-fails)). The page does not say when that happens. The note under the title says at all times that a change by Treasury can take a day or longer to arrive, and nothing on it may claim that past figures are current.

## The parts and the line

The page is in the poster design since 2027-01-01. `MoneyHead` stands under the title, and `MoneyFigures` has the rest. Each part is a stop on the line of Money, and `src/styles/money.css` has the colours. The line goes into the ground at the two charts that are as wide as the page and comes out below them. Without a record of the debt or a second complete year, the chart and its openings are left out. Before any month is loaded there are no first months of a year, and the line goes straight on.

The anchors `#debt`, `#year`, `#so-far`, and `#purposes` are linked from the home page or from the figures at the top, so they have to stay.

"Keep going" has the bills on the budget, every bill, and the part after Money on the home page. The records do not say which laws spend money, so no link is called that.

## The callouts

`src/lib/money-facts.ts` works them out from amounts the page has read for its other parts. Only the record before the newest one is read for them, in the query for the newest. Each says which dates or years it compares and that amounts are not adjusted for inflation.

| Callout | What it is | Left out when |
| --- | --- | --- |
| The debt for each day | The difference between the two newest records, divided by the days between them. One day apart, the sentence has no average | There is one record, or the two are equal |
| How many times as large | The newest record divided by the first point of the chart, which is the last day of 1993 and not the first record, of April 1, 1993 | It is less than 1.1 times |
| The largest deficit | The complete year with it | Fewer than two years, a tie, or no deficit |
| The last surplus | The newest complete year with one | No stored year has one, as on 2027-01-01 |
| The newest year beside the median | `NormTrack`, with the newest complete year and the median of all of them, itself included | Fewer than three years, or either number is a surplus, because the scale starts at zero |

"Far from the norm" stands above the last one only from a quarter of the median on, a limit we chose. [The list of bills](bills-list.md#the-poster-design) uses the same one. Below it the two numbers stand without those words. The callout ends with "The record does not say why."

## How amounts are written

`formatMoney` is the only format for a large amount: two digits after the point and the word "trillion", "billion", or "million", such as "$40.90 trillion". It rounds half away from zero and chooses the word after rounding, so $999.995 billion is "$1.00 trillion". An amount below a million is written in full. A negative amount has a minus sign before the dollar sign. `formatExactMoney` gives the same amount to the cent, and every rounded amount of a record or a sum has it beside it or in a table under it. The differences and the callouts have none: how much the debt changed, how the first months of a year differ from those of the year before, and how far the two totals of outlays are apart. They can be worked out from the exact amounts. Rounded amounts may not add up, and the exact ones do.

The sums are made in whole cents. Only the places in the drawings are JavaScript numbers.

In the drawing of the fiscal years a label has "tn" or "bn", from `shortMoney`, and the note beside it explains both.

## What the page must not say

- **Why the debt or the deficit changed.** The records do not say. Nothing on the page links a figure to a law, a president, a party, or a Congress, and nothing else may be drawn over the chart.
- **That the debt grew by the deficit.** In fiscal year 2026 the deficit was $1.99 trillion and the debt grew by $2.53 trillion.
- **"Today", or a figure that counts up.** It would invent values between two records.
- **A share for each person or household.** It needs a figure from another source and suggests a bill nobody will get.
- **"Taxes" for receipts,** because court fines and other money are among them. Only the definition has the word, as "taxes and other money".
- **"So far" for a fiscal year.** The statement for September arrives in October, when the year is already over. The page names the number of months instead, such as "the first 11 months of fiscal year 2026".
- **What is inside a purpose,** or that its money went to people directly. The names are Treasury's.
- **Anything about the debt limit,** which applies to a different figure.
- **That an amount is final, or that corrections are up to date.** Months are restated, and a correction can arrive late.

A test of the page's text and of its labels for screen readers looks for the words that would break these rules.

## The drawings

The chart of the debt is as wide as the page. Its newest point has its amount beside it, and so has every so many before it: seven on a wide page and three on a phone. The chart starts at zero and has no second line. Its axis has up to five steps and not four as the other charts, because with four it went to $60 trillion for a debt of $41 trillion. The note under it says that amounts are not adjusted for inflation, which makes earlier ones look smaller. A year on the axis stands where it ends, under the point of its last day, so that nobody reads a rise into the wrong year. Without scripts the chart shows no tips, and its table has the numbers.

The two parts of the debt are one bar. It is split by their share of their own sum, because on one day in 2011 that sum is not the total.

The complete fiscal year is two bars, money in and money out, on one scale. The hollow part after the shorter bar is the deficit, or the surplus if more came in.

The chart of the fiscal years has receipts and outlays side by side above, and the difference below on the same scale. A deficit hangs from its line, and a surplus stands on it and is hollow. The word for it is at the foot of the column, in one row for all, because a label under each bar would run into a longer bar beside it. A narrow page has room for the labels of every other year or fewer, and the tips and the table have all of them.

The first months of a year have a pair of bars for receipts, outlays, and the deficit, beside the same months a year earlier. All six are on one scale. If one of the two years has a surplus and the other a deficit, no difference is given, because one is not more or less of the other. An arrow beside a difference only says up or down. It has no colour of its own, because the page does not say which is good.

Money in and the debt are in the accent of the section, and money out is in `--line2`. An earlier rust for money out was too near the red of the Republicans. The [design system](design-system.md) has the rules. On the dark green of the purposes the bars are in the yellow of the home page, where plum could hardly be seen. No drawing depends on them, since every bar has its label and its amount.

The purposes are bars on one scale, in order of their amounts, and in Treasury's order where two are equal. A purpose below zero goes to the left of the line where the others start and is hollow. A pie chart could not show it, and without it the rest would not add up to the total.

## Where else the figures are

The methodology page has a section on them with the id `money`, and the money page links to it. [The home page](home-page.md) has the debt, the deficit of the complete fiscal year, and the chart of the debt by year with the same points.

## The definitions

Ryan has still to approve them. They follow the "Explanatory Notes" of the Monthly Treasury Statement of November 2026 and Treasury's page on the national debt, read on 2026-12-31:

- **National debt.** Treasury describes it as the total amount of outstanding borrowing. It is not everything the government owes, because other liabilities are not in it, so the page says "borrowed and not yet paid back".
- **Receipts.** The statement says that they consist mainly of tax receipts, with court fines, certain licenses, and the earnings of the Federal Reserve System among the rest, and that they exclude receipts offset against outlays. Borrowing is listed apart, as a means of financing the deficit.
- **Outlays.** The statement gives them "net of offsetting collections" and of refunds. The page therefore says that some of the money taken in is subtracted from them. The sentence with the amounts of a year uses the two terms, because "took in" and "paid out" alone would claim the full amounts.
