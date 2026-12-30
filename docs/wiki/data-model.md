# Data model

The tables for members of Congress and for bills are filled from the Congress.gov API and defined in `src/db/schema.ts`. They exist but are empty: the two ingest sources that will fill them, `members` and `bills`, are planned in [the members and bills plan](../superpowers/plans/2026-12-30-members-and-bills-data.md) and not built yet. Where this page says how a row gets written, it describes that plan.

`ingest_runs`, the table that records each ingest run, is described in [Architecture](architecture.md).

## Listed first, detailed later

The API has a list endpoint, which returns a few fields for many records at once, and a detail endpoint, which returns one record in full and so costs at least one request per record. The ingest reads the list first and then fetches details for as long as its request allowance and time last. A member or a bill can therefore be stored for some hours with only its list fields, and a page must not treat the empty columns as facts. A bill with no sponsor stored, for example, may only be waiting for its detail.

| Table | Null or empty until the detail is fetched |
| --- | --- |
| `members` | `first_name`, `last_name`, `direct_order_name`, `current_member`, `detail_synced_update_date` |
| `bills` | `sponsor_bioguide_id`, `policy_area`, `laws` (an empty list), `stage`, `source_url`, `detail_version` |

The tables that hang off a member or a bill have no rows for it until then.

## Update dates are text

`list_update_date` holds the API's `updateDate` exactly as the list gave it. The member list gives a time (`2026-12-29T18:25:59Z`) and the bill list gives only a day (`2026-12-30`). A timestamp column would have to invent a time of day for bills. For members, the ingest only asks whether the value is the same string as last time, and keeping the original text makes that comparison exact. Both forms still sort in date order as text.

## How the ingest decides what to fetch

For a member, `detail_synced_update_date` is the `list_update_date` that was current when the detail was last fetched. The detail is fetched again whenever the two differ.

That comparison would miss changes to bills, because a bill can change twice in a day and the list shows the same date both times. Bills use two columns instead:

- `needs_detail` is true for a new row, and the ingest sets it again on every bill the API lists as changed. It is cleared once the detail has been dealt with, so a bill where it is true may have a change that is not stored yet.
- `detail_version` records what the detail looked like at the last full fetch: its own update time, joined with its counts of actions, cosponsors (including those who withdrew), and summaries. When a bill needs its detail, the ingest fetches the detail and compares. If the version is the same, nothing changed and `needs_detail` is cleared. If it differs, the actions, cosponsors, and summaries are fetched and replaced.

The counts are in the version because nobody has shown that a bill's update time moves every time it gains an action or a cosponsor.

## Rows are keyed by position

Terms, parties, actions, cosponsors, and summaries are lists in the API. Each row's key is its member or bill plus `position`, the row's index in the API's order. No combination of the other fields has been shown to be unique, and a unique constraint that a real record broke would stop the whole source. A member can leave a chamber and return within one Congress, for example, which gives two terms with the same Congress and chamber.

Deleting a member deletes its terms and parties, and deleting a bill deletes its actions, cosponsors, and summaries. A member who sponsored or cosponsored a stored bill cannot be deleted.

## members

One row per person, keyed by Bioguide ID, the identifier Congress gives each member. It comes from the member list and the member's detail. `inverted_order_name` is the list's `name`, such as "Hern, Kevin". `source_url` is the member's page on bioguide.congress.gov.

## member_terms

One row per term in the member's detail, which has a separate term for each Congress and chamber the member served in. Only terms in the Congresses the site covers, the 119th and 120th, are kept. Terms carry years, not dates. `end_year` is null when the record gives none, and `district` is null for senators.

## member_parties

One row per entry in the detail's party history, with the year the member's time in that party started. A member who changes party has more than one row.

## bills

One row per bill or resolution, identified by Congress, type, and number together. "Bill" in this schema covers all eight types the API uses, including resolutions. It comes from the bill list and the bill's detail.

`latest_action_date` and `latest_action_text` are null for a reserved number, which is a bill number set aside for a party leader and has no actions. `laws` lists the laws the bill became, such as Public Law 119-21. `stage` is worked out from the bill's actions and its list of laws by our own rules and is not a field in the API. It stays null after the detail is fetched if no rule fits the actions. `source_url` is the bill's page on www.congress.gov.

## bill_actions

One row per entry in the bill's action list. The same event can appear twice, recorded once by the chamber and once by the Library of Congress, and both rows are stored as received. Code that counts events has to allow for that. `source_system_code` and `source_system_name` say who recorded the row. `recorded_votes` holds the API's references to the roll-call votes linked to the action, and is an empty list when there are none.

## bill_cosponsors

One row per entry in the bill's cosponsor list. A cosponsor who withdraws stays in the list, so a row with a `withdrawn_date` is not a current cosponsor and must be left out of a count of current ones. The sponsor is not in this table; it is `bills.sponsor_bioguide_id`.

## bill_summaries

One row per official summary of the bill, taken from its summaries list. A bill can have several, written at different points in its progress. `text_html` is HTML stored as received, so a page must sanitize it before sending it to a browser.
