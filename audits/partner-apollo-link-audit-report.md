# partner-apollo-link-audit — report

Run 2026-10-07, ~10 min of the 30-min cap. Read-only: 0 writes, 0 Apollo calls, 0 AI calls. Workspace = HomeLover
(`bc69beab…`). Every number is from Supabase as of the run (last Apollo sync 2026-10-07 17:07 UTC; accounts snapshot
2026-10-06 18:49 UTC). Scratch scripts were kept out of the repo.

## Headline

**No partner can be linked to an Apollo person today: 0 of 75 partners have even one synced Apollo contact.**
The reason isn't matching. It's that the sync only pulls people who **opened, clicked or replied** to a sequence
email in the last 30 days (`api/sales/activitySync.js:7` `WINDOW_DAYS = 30`, `:17` `STATS = ['opened','clicked','replied']`).
Partner contacts saved in Apollo (46 of them across 10 matched partner companies) never got a sequence email, or
never opened one, so they never reach our DB. Of the 9 partners at Sent or later, none has any Apollo email.
That activity happened outside Apollo (Outlook / phone), which is exactly what partner-touch-log-v1 and
microsoft-connect-v1 cover.

## 1. Partner identity: what could link to Apollo

| Field on `sales_goals` (partnership) | Filled (of 75) | Linkable? |
|---|---|---|
| `name` | 75 | Yes, by normalized name; weak (see Q2) |
| `company_domain` | **0** | The column exists (`supabase/migrations/20261005_sales_goals_v1_rev3.sql`) but was never filled |
| `sources` (free text, e.g. `justworks.com/about; justworks.com/press`) | 15; a domain can be parsed from **14** | Usable as a one-time seed only. Not a key |
| `known_contacts` | 6 | Names/notes, no emails. Can't be joined |
| `champion` | 15 | A role description (Justworks: "Director of Partner Programs … (name TBD)"), not a person |

**Usable domain today: 14 of 75** (all parsed from `sources`). Category 7–14 partners (35 of them) have none.

## 2. Match rate (HomeLover, 75 partners)

Apollo side: the accounts snapshot has 317 accounts (314 with a `domain`). `sales_sequenced_accounts` has 189 rows
(name only, no domain). `sales_prospect_state` has 121 contacts (name/title/company text: no email, no domain,
no account id, `activitySync.js:174-186`).

| Category | Partners | Domain usable | Account by domain (matched / ambiguous / unmatched) | Account by name (m/a/u) | Has synced contacts | Has emails |
|---|---|---|---|---|---|---|
| 1. Current Partners (active) | 7 | 1 | 1/0/6 | 1/0/6 | 0 | 0 |
| 2. Perk Marketplaces & Benefit Platforms | 6 | 5 | 4/0/2 | 4/0/2 | 0 | 0 |
| 3. PEOs | 5 | 2 | 0/0/5 | 0/0/5 | 0 | 0 |
| 4. Mid-Market Benefits Brokers | 7 | 2 | 1/0/6 | 1/0/6 | 0 | 0 |
| 5. Rental Rewards & Renter Platforms | 13 | 2 | 1/0/12 | 5/0/8 | 0 | 0 |
| 6. Enterprise Benefits Consultants | 4 | 2 | 0/0/4 | 0/0/4 | 0 | 0 |
| 7. HR / Payroll / HRIS Marketplaces | 5 | 0 | 0/0/5 | 0/0/5 | 0 | 0 |
| 8. Benefits Admin & Enrollment | 4 | 0 | 0/0/4 | 0/0/4 | 0 | 0 |
| 9. Financial Wellness & EWA | 4 | 0 | 0/0/4 | 0/0/4 | 0 | 0 |
| 10. HR Research & Thought Leadership | 5 | 0 | 0/0/5 | 0/0/5 | 0 | 0 |
| 11. CPA, Tax & Law Firms | 4 | 0 | 0/0/4 | 0/0/4 | 0 | 0 |
| 12. Membership Orgs & Unions | 3 | 0 | 0/0/3 | 0/0/3 | 0 | 0 |
| 13. Public Sector & HFAs | 4 | 0 | 0/0/4 | 0/0/4 | 0 | 0 |
| 14. Co-opetition & Housing Counseling | 4 | 0 | 0/0/4 | 0/0/4 | 0 | 0 |
| **All** | **75** | **14** | **7/0/68** | **11/0/64** | **0** | **0** |

No ambiguous matches. Name matching found 4 more than domain matching (Stake, Bilt, Domuso, Action Property
Management have no domain on the partner). Domain matching found 1 that name matching missed (Piñata: `pinata.ai`;
Apollo's name differs). A loose substring search on contact companies and sequenced-account names also found **0**.

**Examples** (the 11 Apollo accounts matched by name, plus Justworks). "Contacts in Apollo" = the account's
`num_contacts` in the snapshot. None of them are in our DB.

| Partner | Stage | Domain (from sources) | Apollo account | Contacts in Apollo | In a sequence? | Synced contacts / emails |
|---|---|---|---|---|---|---|
| **Justworks** | Replied | justworks.com | **none** (not in Apollo's 317 accounts) | – | – | 0 / 0 |
| PerkSpot | Drafted | perkspot.com | perkspot.com | 7 | no | 0 / 0 |
| Access Development | Drafted | accessdevelopment.com | accessdevelopment.com | 4 | no | 0 / 0 |
| BenefitHub | Drafted | benefithub.com | benefithub.com | 3 | no | 0 / 0 |
| Corestream | Drafted | corp.corestream.com | corestream.com (name match only: subdomain differs) | 3 | no | 0 / 0 |
| OneDigital | Meeting | onedigital.com | onedigital.com | 1 | no | 0 / 0 |
| Gallagher | Replied | ajg.com | ajg.com | 1 | no | 0 / 0 |
| Stake | Not started | – | stake.rent | 6 | 6 paused | 0 / 0 |
| Bilt | Not started | – | bilt.com | 5 | 5 paused | 0 / 0 |
| Domuso | Not started | – | domuso.com | 2 | 1 active | 0 / 0 |
| Action Property Mgmt | Not started | – | actionlife.com | 5 | no | 0 / 0 |
| Gravy | Not started | – | gravy.co | 0 | no | 0 / 0 |

The 3 partners with sequenced contacts (Stake, Bilt, Domuso) still have 0 synced rows: paused or never-opened
emails don't come through the opened/clicked/replied search.

## 3. Apollo data per contact already in our DB (all 121 contacts, none are partners)

| Field | Where | Reliable? |
|---|---|---|
| Name, title, company (text), LinkedIn | `sales_prospect_state` (`activitySync.js:174-186`) | Yes, as Apollo has them. **No email and no organization id/domain stored**, so a contact can only be tied to a company by name |
| Sequence + step, sender mailbox | `sales_email_messages.sequence_id/step/sender` | Yes |
| Delivered time | `sales_email_messages.delivered_at` | Yes, but **only for messages that were opened, clicked or replied**. Sent-and-ignored emails are never synced |
| Opens / clicks with times | `sales_email_activity` (166 opens, 34 clicks; exactly 200 rows, see open question 4) | Times are real. The app's rule (`heatScore.js:29` `isBotOpen`) marks 10 opens and 3 clicks as bots; 156 opens and 31 clicks are human |
| Reply | `sales_email_messages.replied` (4) + `reply_class` | **Confirmed: there's no reply timestamp.** `replied_seen_at` is when our sync first saw it (`heatScore.js:91-93`). 0 reply rows in activity |
| Owner | `sales_prospect_state.owner`: `jack` / `cyrus` enum from the sender mailbox | Huddle enum, not a user id (known gap M5) |

Messages by sender: jack 151, cyrus 13. Partner-tagged sequences: 2 of 10 (`sales_sequence_tags.is_partner`), and
their only synced contacts are 2 people at Cohesity, which isn't one of the 75 partners.

## 4. Activity sources that could feed a partner timeline today

| Source | Table | Join to a partner | HomeLover volume |
|---|---|---|---|
| Partner events (buttons, notes) | `sales_partner_events` | `goal_id`, direct | 17 rows, 5 partners |
| Logged touches (partner-touch-log-v1) | same table, `event='touch'` | `goal_id`, direct | Stage 1 built, not live |
| Linked tasks | `sales_week_goals.link_type='partner'` | `link_id`, direct | 8 to-dos on 5 partners |
| Call-note tasks | `sales_week_goals.source_note_id` → `sales_call_notes` | via the task's partner link | 41 tasks from 4 notes; 8 are partner-linked |
| Flags | `sales_week_goals.flagged_by` + `prospect_contact_id` | via the prospect contact; no partner link exists | 4, all on prospects |
| Prospect field changes | `sales_prospect_events` | contact → company name (none match) | 31, none on partner companies |
| Apollo emails / opens / replies | `sales_email_messages` / `_activity` | contact company **name** only | 0 for partners (see headline) |
| Outlook (microsoft-connect-v1 Stage 2–3) | not built | recipient/sender email **domain** → partner domain | – |

## 5. History noise

All 17 partner events are Jack's, all from **Oct 6 9 PM – Oct 7 10 AM** (15 of them inside one LA hour, Oct 6 9 PM).
That matches the test-like clicks in the Justworks screenshot.

| Kind | Count |
|---|---|
| Hot on/off | 5 (Justworks alone: on, off, on, off) |
| Snooze | 3 (2 undone) |
| Undo | 4 |
| Status moves | 5 (2 undone). **3 still stand: the only "meaningful" events** |
| Notes / assigns / touches | 0 |

**Justworks sequence (all 2026-10-07 04:37 UTC):** hot ✓, hot ✗, hot ✓, hot ✗, Not started → Replied, snooze (undone), undo.
Nothing in a row marks a test, and the harnesses ran in temp workspaces (none of their rows are here). So these are
real clicks by Jack that look like a try-out. 4 of the 6 Replied partners (Equifax, Norton / Gen Digital, Iron Mountain,
Sylvia), both Meeting partners (Lender Homepage, OneDigital) and Upside (Pilot) have **no event at all**. Their
stages came from the seed import, so their history is empty. Only Justworks and Gallagher reached Replied by a click
(Oct 6–7).

## 6. Stage vs Apollo

With 0 linked contacts, Apollo can't confirm or contradict any partner's stage. What can be counted:

| Mismatch | Count | Partners |
|---|---|---|
| Partner at Sent or later, **no Apollo email found** | 9 | Upside (Pilot), Equifax, Norton / Gen Digital, Iron Mountain, Sylvia, Justworks, Gallagher (Replied), Lender Homepage, OneDigital (Meeting) |
| Emailed in Apollo but partner before Sent | 0 | – (unknowable: no links) |
| Apollo reply but partner before Replied | 0 | – (unknowable) |

Stage counts now: Not started 58, Researching 2, Drafted 5, Replied 6, Meeting 2, Pilot 1, Paused 1, Sent **0**.
`first_email_at` is empty on all 75, and `last_touch_at` is set on only 2, so "days since touch" says nothing for
the 9 contacted partners.

## 7. Conflicts / sharing with queued specs

- **partner-touch-log-v1** (Stage 1 built, waiting on its migration): writes `sales_partner_events` rows with
  `event='touch'`, `touch_type`, `contact_names text[]` (names only) and **`source` (`manual|outlook|apollo`)**,
  dated on the touch day. This is already the shared "touch" model: Outlook (Stage 3) and an Apollo feed can write the
  same rows with `source` set, and history, first-touched and "People contacted" read one table.
  `contact_names` is free text, so a later partner_contacts table should link touches to people by name + partner,
  or add a nullable contact id column.
- **microsoft-connect-v1 Stage 3** matches by **email domain**. That needs a partner domain list, and today 61 of 75
  partners have none, so the domain backfill below blocks it as much as it blocks Apollo.
- **huddle-live-feed-v1** ("one row per person"): people are keyed by Apollo `contact_id`. Partner contacts aren't in
  that table, so a partner person would be a second kind of person unless they're synced into it.
- **Known gap M5:** Huddle owner is the `jack/cyrus` enum; partners use user ids. Anything that joins prospect activity
  to a partner owner has to map the enum through `sales_mailbox_owners`.

## RECOMMENDATION (not a decision — for Jack / the planning chat)

1. **Link key = domain**, with name match only to *suggest* a domain for a human to confirm. Name matched 11, domain 7.
   Subsidiaries and subdomains differ (Corestream `corp.corestream.com` vs `corestream.com`, Gallagher = `ajg.com`), so
   a confirmed domain is the stable key, and it's the same key Outlook needs.
2. **Add a `partner_domains` link table** (partner id, domain, confirmed_by), not just `sales_goals.company_domain`.
   Some partners have several domains (Gallagher/ajg.com, the .ai/.io style moves, "Norton / Gen Digital"). Seed it
   from the 14 parseable `sources` + 11 Apollo name matches, then have Jack confirm.
3. **Partner contacts:** extend the Apollo sync to pull people **at partner-domain accounts**, whether or not they were
   emailed, into a `partner_contacts` table (contact_id, partner id, name, title, LinkedIn: no phone, and no email
   unless Jack approves storing one). Without this, "people at the partner" can't come from Apollo at all.
   The call budget needs checking first (open question 2).
4. **Auto-touches from Apollo:** same path as Outlook. A sequence email delivered to a partner contact → one
   `applyPartnerSignal` touch with `source='apollo'`, dated on `delivered_at`. A reply → a touch dated `replied_seen_at`
   and labelled "seen at sync", because Apollo gives no reply time. Never moved backwards, and deduped on
   apollo_message_id. To see sent-but-unopened emails, the sync must also search delivered messages, not just
   opened/clicked/replied.
5. **History noise:** for the demo, consider a "Hide minor changes" toggle (hot/snooze/undo) instead of deleting Jack's
   real clicks. Logged touches + stage moves are what to show.

## Open questions for Jack

1. Is it OK to store contact **email addresses** for partner contacts (needed for domain matching of individuals and for
   Outlook)? Today we store none, by design.
2. Apollo budget: pulling contacts at ~25 partner domains plus a delivered-messages search adds calls per sync. Is a
   higher per-run cap OK, or should partner contacts sync once a day?
3. The 9 contacted partners have no Apollo trail. Will you log those with partner-touch-log (bulk catch-up), or wait
   for Outlook?
4. `sales_email_activity` has exactly 200 rows for HomeLover. That could be a coincidence or a cap
   (`ACTIVITIES_PER_RUN = 30`, `ACTIVITIES_FIRST_BACKFILL = 60` in `activitySync.js`). Worth a separate check before
   reply/open history is trusted for a partner timeline.
5. Justworks isn't in Apollo at all. Add it (and the other 64 unmatched partners) as Apollo accounts, or keep partners
   out of Apollo and rely on manual + Outlook touches?
