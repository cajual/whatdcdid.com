# Congress.gov API fixtures

Responses recorded from `https://api.congress.gov/v3` on 2026-12-30, unedited. Each file name gives the path it came from: `bill.119.hr.1.actions.json` is `/bill/119/hr/1/actions`. A `limit` in the name means the request asked for that many results, so the file is one page of a longer list.

Tests read these files and never call the API. To add a case, run `npm run fixture -- "<path and query>" <file name>`, for example `npm run fixture -- "/bill/119/hr/1/summaries" bill.119.hr.1.summaries.json`. The script reads the key from `CONGRESS_API_KEY` in your local `.env`, sends it in a header so it stays out of the URL and your shell history, and saves the body unedited. It refuses to save a response that is not a success unless the file name starts with `error.`, so a failed request cannot replace a good fixture.

The API does not echo the key in its responses. `error.429.over-rate-limit.json` is the body of a 429. `error.400.from-date-time-milliseconds.json` is the body of the 400 the API returns when `fromDateTime` carries milliseconds. `bill-list.119.hr.reserved.limit3.json` is a list page with two reserved numbers, whose `latestAction` is `null`; `bill.119.hr.16.reserved.json` and `bill.119.hr.19.reserved.json` are their details, and `bill.119.hr.16.reserved.actions.json` is the empty actions list of the first.
