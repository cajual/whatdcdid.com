# Congress.gov API fixtures

Responses recorded from `https://api.congress.gov/v3` on 2026-12-30, unedited. Each file name gives the path it came from: `bill.119.hr.1.actions.json` is `/bill/119/hr/1/actions`. A `limit` in the name means the request asked for that many results, so the file is one page of a longer list.

Tests read these files and never call the API. To add a case, record the response with the key in your local `.env`, and save it unedited. Until `npm run fixture` exists (Task 0 of the members and bills plan), there is no documented command, on purpose: a `curl` with the key in its URL leaves the key in shell history.

The API does not echo the key in its responses. `error.429.over-rate-limit.json` is the body of a 429.
