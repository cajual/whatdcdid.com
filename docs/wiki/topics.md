# Topics

A topic is a plain label, such as "Schools and education", under which a reader can look records up. Ryan asked on 2026-12-31 that everything on the site be labeled this way. This first version covers bills, because they are the only stored records with an official subject: `bills.policy_area`, which the Library of Congress sets.

## The vocabulary

`src/lib/topics.ts` holds 32 topics, one for each of the Library's policy areas. It knows nothing about bills, so that votes, orders, court decisions, and headlines can get the same labels later. Those records have no policy area, so they will need another way to be labeled, which is not decided.

- **The label** is a name a reader would search for. The topic's page gives the official name as well, because the plain one can be narrower: "Foreign trade" stands for "Foreign Trade and International Finance".
- **The slug** is the address, `/topics/<slug>`. Do not change one after it is published, even if the label changes.
- **The aliases** are everyday words that find the topic in a search. They are never shown beside a bill, because a bill in "Schools and education" need not be about teachers. No alias belongs to two topics; a test checks it.

If the Library adds or renames an area, bills with it count as having no topic, and their pages show none, until the vocabulary has it.

## The pages

`/topics` is in the header's navigation, and its [line of links](page-frame.md#using-the-frame) leads to the bills list and the bills by party. It has a card for every topic, also one without bills, in alphabetical order. The bars share one scale. `/topics/<slug>` has the stage chart of [the bills list](bills-list.md) and the topic's bills, 50 to a page. `stage` in the address limits the list and not the chart. There is no topic filter on `/bills`, because it would be a second address for the same list.

`topicsPage` and `topicPage` in `src/queries/topics.ts` read one snapshot each, with 2 and 5 queries. `listBills` and `stageCounts` take a `policyArea`, and one without a topic matches nothing.

**Bills without a topic.** A bill gets its policy area when its detail is loaded. On 2026-12-31 the local database had one for 2,895 of the 21,060 bills of the 119th Congress; 18,149 were waiting to be loaded and 16 were loaded without one. None of the labeled bills had become law, which says nothing about the ones that were waiting. Both pages therefore say how many bills have no topic, and that these are not counted even if they became law. The cards say "0 of these became law" and not "0 became law" for the same reason.

## In a search

`matchTopics` finds a topic when the whole query, in any case, equals or starts its label, a word of its label other than "and" and "the", or an alias. It gives at most five. [Search](search.md) shows them above everything else.

## A policy area without a topic

`topicOfPolicyArea` gives nothing for a policy area the vocabulary lacks, and the bill then counts as having no topic. The methodology page names this as a third reason for a bill without one. The Library may use an area for private bills, "Private Legislation", beyond the 32 here. This was not confirmed: on 2026-12-31 the 16 private bills stored ("For the relief of ...") had no policy area, and Congress.gov returned none for the two asked directly (H.R. 1445 and H.R. 1763 of the 119th Congress). If `select policy_area, count(*) from bills group by 1` ever shows an area that is not in `src/lib/topics.ts`, add a topic for it.

