# Congress.gov API fixtures

Responses recorded from `https://api.congress.gov/v3` on 2026-12-30, unedited. Each file name gives the path it came from: `bill.119.hr.1.actions.json` is `/bill/119/hr/1/actions`. A `limit` in the name means the request asked for that many results, so the file is one page of a longer list.

Tests read these files and never call the API. To add a case, record the response with your own key and save it unedited:

```bash
curl -s "https://api.congress.gov/v3/bill/119/hr/1/actions?format=json&limit=250&api_key=$CONGRESS_API_KEY" > test/fixtures/congress/bill.119.hr.1.actions.json
```

The API does not echo the key in its responses. Check that before committing a new file.
