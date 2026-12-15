# AUDIT — prospector-sitemap-audit-v1 (read-only)

Date: 2026-10-06 · Base: `2c946da` · Inbox: `inbox/2026-10-06-0200-prospector-sitemap-audit-v1.txt`
Calls: 0 Apollo, 0 Anthropic, **0 data writes** (code reading + row counts/timestamps only).

**Screenshots and the load-error check ran** (Jack OK'd 2026-10-06): one temporary platform-owner account,
deleted afterwards; `/api/me` was answered inside the test browser so no sign-in was logged; every write the
app tried (non-GET to `/api`, `/proxy` or the database REST API) was blocked and listed — there were none.
Afterwards every watched table matched its before-count; the only new access-log row is Jack's own sign-in
(16:39 UTC, during the run). 0 Apollo / 0 Anthropic calls.

## How the app is navigated today

There is no router. `App.js` holds a `page` state; the sidebar sets it. Two sidebar modes:

- **Global mode** ("PROSPECTOR TOOLS"): `NAV` + `NAV_ROLES` in `src/constants/appConfig.js`, filtered by the
  **old app role** (`activeRole` = AE/BDR/Manager/Admin/Owner, derived at sign-in: platform owner → Owner,
  workspace Owner/Admin → Admin, else AE).
- **Workspace mode** (a business selected): `BUSINESS_NAV` in `src/constants/businessNav.js`, plus a
  "NOT YET AVAILABLE" list = every global item except Portfolio/Accounts/Admin, shown greyed out.

Direct URLs handled outside `page`: `/login`, `/invite/:token`, the first-run Welcome screen (`AuthGate.js`);
`?gview=` / `?owner=` on the Goals tab; the SFDC OAuth `#fragment` return.

## Usage signal (from the database, no guessing)

| Data behind | Rows | Last change |
|---|---|---|
| Personal-territory accounts (`accounts` with no workspace) — what Portfolio / Accounts / Ledger / Outbound / Handoffs / Prod Requests read | **0** | — (those pages run on browser localStorage) |
| `frontier` (Outbound) · `handoff_intel` (Handoffs) · `plospect_compliance` (Prod Requests) · `sfdc_tokens` · `bdr_assignments` · `outreach_drafts` · `zoom_webhook_events` | **0** each | — |
| Workspace accounts / details / lists | 128 / 48 / 104 | Aug 26 |
| Business intel entries / projects / campaigns | 52 / 6 / 3 | Aug 20–21 |
| Outreach doctrine (Admin → Outreach Intelligence) | 7 | Aug 25 |
| Voice profiles (Intelligence → Voice Profile) | 1 | Aug 14 |
| Sales tables (sync runs, prospect state, goals, week goals) | 20 / 118 / 16 / 23 | **Oct 5–6** |
| Members / invites / Google grants | 6 / 1 / 2 | Oct 5 |
| `auth_events` (Admin → Access log) | 10 | Oct 6 (12 leftover rows from my earlier test runs were deleted 2026-10-06, Jack OK'd) |

There is **no page-view logging**, so "is anyone opening this screen" is UNKNOWN for every screen whose data
lives only in localStorage (Ledger, Ideas, Tool Chest pricing/blueprints, Admin Territories/Org Chart/Permissions).

## Inventory

Visible-to: **PO** = platform owner · **WS role** = workspace Owner/Admin/Member/Viewer · **old role** = AE/BDR/Manager/Admin/Owner app role.
Flags: LEGACY · DUPLICATE · DEAD · BROKEN · PLACEHOLDER. **No screen is BROKEN:** all 32 screens loaded at 1440 and 390 with 0 console errors, 0 failed requests and 0 page errors.

| Area | Item | Path (`page` / view) | Visible to | What it does | Flags | Recommendation |
|---|---|---|---|---|---|---|
| Global | 🏢 Businesses | `businesses-home` · `BusinessesHomePage.js` | everyone signed in | Lists workspaces you belong to; create (PO only) | — | KEEP as the home screen |
| Global | Portfolio | `home` · `HomePage.js` (Manager → `ManagerCommandCenter.js`, BDR → `BdrCommandCenter.js`) | old role: all | "Today" goals, calendar, brief, territory — on personal accounts (0 in DB) | LEGACY, DUPLICATE (same TodayGoals/Calendar/Brief widgets as workspace Command Center) | RETIRE (Command Center covers it) |
| Global | Accounts → Territory | `accounts` / `territory` · `AccountsPage.js` | old role: all | Personal-territory account list | LEGACY (0 personal accounts), DUPLICATE of workspace Accounts | RETIRE |
| Global | Accounts → Prod. Requests | `accounts` / `prod_requests` · `ProductionRequestsPage.js` | old role: all | SFDC compliance steps per deal | LEGACY (Plaid-era; 0 compliance rows, 0 SFDC token; SFDC is PO-only since FIX-1) | RETIRE (or MOVE to Admin if SFDC returns) |
| Global | Ledger | `ledger` · `LedgerPage.js` | old role: AE/Manager/Admin/Owner (not BDR) | Personal pipeline ledger, wins log, pacing | LEGACY (localStorage), DUPLICATE of Sales Analytics pipeline | RETIRE — confirm nobody uses it |
| Global | Outbound (alias `team`) | `outbound` · `FrontierPage.js` | old role: all | Frontier queue + territory browse | LEGACY (0 frontier rows) | RETIRE |
| Global | Ideas | `ideas` · `IdeasPage.js` (GoldenNuggetsTab) | old role: all | "Golden nuggets" idea list | LEGACY (localStorage) | RETIRE or MOVE to Admin — UNKNOWN use |
| Global | Handoffs (Queue / Analytics) | `handoffs` · `HandoffsPage.js` | old role: AE/Manager/Admin/Owner | AE handoff queue from Disco Coach | DEAD (0 handoff_intel rows; Disco Coach route removed in FIX-8) | RETIRE |
| Global | Intelligence → Analytics | `analytics` · `AnalyticsPage.js` | old role: all | Personal territory trends | LEGACY, DUPLICATE of Sales Analytics | RETIRE |
| Global | Intelligence → Profile | modal (`BadgesProfile`) | old role: all | Badges / profile | LEGACY | MERGE into the user menu or RETIRE |
| Global | Intelligence → "<company> Knowledge" | `intelligence` · `IntelligencePage.js` (Use Cases, Products, Intel Library, Example Accounts, Voice Profile, Voice Library, Integrations, Territory Trends) | old role: all | Personal intel + **Voice Profile** (used by email generation) | Mixed: Voice Profile is live (1 row); the rest LEGACY / DUPLICATE of Business Intel & Strategy | MOVE Voice Profile to the user menu; RETIRE the rest |
| Global | Tool Chest → Deal Workspace (pricing, ROI) | `tools` / `deal` · `DealWorkspace.js` | old role: AE/Manager/Admin/Owner | Pricing calculator, ROI, proposal builder | LEGACY (Plaid pricing, localStorage) | KEEP — MOVE inside the workspace (Jack 2026-10-06) |
| Global | Tool Chest → Account Lookalike | `tools` / `lookalike` | same | AI lookalike from accounts | LEGACY | KEEP — MOVE inside the workspace with Tool Chest |
| Global | Tool Chest → Email Generator (sidebar link) | `tools` / `email` | same | Opened an empty page — the tool was retired, the link wasn't | DEAD | **FIXED** — link removed (`2f19797`) |
| Global | Tool Chest → Deck Blueprints | `tools` / `blueprints` (tab bar only, not in sidebar) | same | Deck blueprint builder (localStorage) | LEGACY | KEEP — MOVE inside the workspace with Tool Chest (Jack 2026-10-06) |
| Global | Tool Chest → Salesforce Tools | `tools` / `sfdc` (tab bar only) | same, but its API is PO-only since FIX-1 | SFDC utilities | LEGACY | MOVE to Admin (PO) or RETIRE |
| Global | Calendar | `calendar` | old role: all | — | PLACEHOLDER (disabled, "isn't built yet") | RETIRE the entry |
| Global | Admin | `admin` · `AdminPage.js` | old role Admin/Owner (= PO or workspace Owner/Admin) | Tabs below | — | KEEP as the single Admin |
| Admin | Members & Access | `users` · `admin/MembersAccess.js` | Admin page | Workspace members, roles, invites (auth-v1) | — | KEEP |
| Admin | Org Chart | `orgchart` · `admin/AdminOrgChart.js` + `OrgChart.js` | Admin page | Reporting lines on the old AE/BDR/Manager model | LEGACY | RETIRE (or rebuild on workspace roles) |
| Admin | Permissions | `permissions` | Admin page | Edits `ROLE_PERMS` for AE/BDR/Manager | LEGACY | RETIRE (workspace roles + RLS replace it) |
| Admin | Territories | `territories` | Admin page | Was a blank tab | DEAD | **FIXED** — removed (`2f19797`) |
| Admin | Integrations | `apikeys` | Admin page | API keys / connection status | — | KEEP |
| Admin | Pricing | `pricing` | Admin page | Rack-rate overrides for Deal Workspace | LEGACY (follows Deal Workspace) | Decide with Deal Workspace |
| Admin | Access Log | `accesslog` · `/api/access-log` (PO) | PO | Last 50 auth events | — | KEEP |
| Admin | Zoom Events | `zoomevents` · `/api/zoom/events` (PO) | PO | Unmatched Zoom recordings | Unused (0 events) | KEEP (PO) — cheap, wired to a live webhook |
| Admin | Outreach Intelligence | `doctrine` | Admin page; writes PO-only (RLS) | Platform outreach doctrine | — | KEEP |
| Admin | Nuggets | `nuggets` | Admin page | Was a blank tab | DEAD | **FIXED** — removed (`2f19797`) |
| Admin | Removed | `removed` | Admin page | Was a blank tab | DEAD | **FIXED** — removed (`2f19797`) |
| Admin | Settings | `settings` | Admin page | App preferences | — | KEEP (review contents) |
| Workspace | Command Center | `command-center` · `BusinessCommandCenterTab.js` | WS member+ | Today goals, calendar, brief for the workspace | DUPLICATE of global Portfolio (same widgets) | KEEP (as the one home) |
| Workspace | Business Intel & Strategy | `overview` · `BusinessDetailPage.js` | WS member+ | Business profile, intel log, strategy | — | KEEP |
| Workspace | Accounts (Accounts / Outreach Matrix) | `accounts` · `BusinessAccountsTab.js` | WS member+ (accounts filtered by list permissions) | Workspace accounts, outreach matrix | Note: a platform owner with no membership in the workspace sees "View-only" and 0 accounts (list access follows membership) | KEEP — decide whether a platform owner should see all lists |
| Workspace | Projects | `projects` · `ProjectsSection` | WS member+ | Projects and campaigns | — | KEEP |
| Workspace | Members | `members` · `MembersPermissionsTab.js` | only if your email = the workspace's `owner_email` | Per-list member permissions | LEGACY gate (pre-auth `owner_email`), DUPLICATE of Admin → Members & Access | MERGE into Admin → Members & Access |
| Workspace | Sales Analytics (Goals / Overview / Daily Huddle) | `sales-analytics` · `salesAnalytics/` | HomeLover only (hard-coded id in `businessNav.js`) | Goals & weekly plan, Apollo analytics, pipeline, huddle | — | KEEP; replace the hard-coded id with a feature flag on the workspace |
| Workspace | "Not yet available" list | greyed copies of Ledger…Calendar | everyone | Nothing (disabled) | PLACEHOLDER | RETIRE |
| Hidden | Uploads | `uploads` · `UploadsPage.js` | old role AE/Admin/Owner | Legacy CSV upload | DEAD (no link anywhere) | RETIRE |
| Hidden | Claim Jumper | `claimjumper` · `ClaimJumperPage.js` | old role: all | Shared account pool | DEAD (no link; already a known removal candidate) | RETIRE |
| Auth | Login / Invite / Welcome / No workspace | `/login`, `/invite/:token` · `components/auth/` | public / signed-in | Sign-in and first run | — | KEEP |

## The old role system (scope 4)

209 quoted `"AE"` / `"BDR"` / `"Manager"` strings remain (the 181 in STATUS was an earlier, narrower count).
What they still decide, by screen:

- **Sidebar** (12): which global items show (`NAV_ROLES`: BDR loses Ledger, Handoffs, Tool Chest; Admin needs
  old Admin/Owner); a BDR "Assigned AE" picker and a "reports to" picker that write `bdr_assignments` (0 rows).
- **App.js** (82 role refs): Manager gets `ManagerCommandCenter` as home and manager-scoped account lists;
  `ROLE_PERMS` gates editing stages, uploading, claiming, re-assaying; the Admin page is gated on the old role.
- **Admin** (14): Permissions tab edits `ROLE_PERMS`; Org Chart is built on the old roles.
- **ActionItemsTab** (21), **AccountsPage** (13), **HandoffsPage** (11), **TaskPanel** (9), **AnalyticsPage** (8),
  **ClaimJumperPage** (7), **FrontierPage** (6), **HomePage** (5) — all global/legacy screens above.
- **Inside workspaces** only a handful: `DebriefWorkspace` (5), `BusinessAccountsTab` (3), `BusinessStateControls` (1),
  pricing modals (6). Retiring the global legacy screens removes ~85% of the references; the rest can map to
  workspace roles (Viewer/Member/Admin/Owner).

## Layout (scope 5)

- The sidebar is a fixed **178 px** column (`Sidebar.js`), `position: sticky`, with no collapse or breakpoint.
  At 390 px every screen gets ~212 px of content width (seen in all 30 phone screenshots): text wraps a word per
  line, tables scroll sideways, and the floating ☕/🐞 buttons overlap content. Nothing *errors*, but no screen is
  comfortable on a phone until the sidebar collapses behind a menu button. 1440 is fine everywhere.
- Only Sales Analytics (stacks under 1100 px) and Goals (rail → top bar under 1100 px) have their own breakpoints.

## Proposed menu tree (draft for Jack)

```
Prospector
├─ Workspaces                       (home: the list; pick one)
│   └─ <Workspace>
│       ├─ Command Center           (today, calendar, brief)
│       ├─ Goals & Sales            (Goals · Overview · Daily Huddle)  — where enabled
│       ├─ Accounts                 (Accounts · Outreach Matrix)
│       ├─ Projects
│       ├─ Business Intel & Strategy
│       └─ Tools                    (Deal Workspace + pricing, Deck Blueprints, Account Lookalike)
├─ My profile                       (user menu: Voice Profile, Google connections, sign out)
└─ Admin                            (workspace Owner/Admin; PO sees platform items)
    ├─ Members & Access             (absorbs workspace "Members")
    ├─ Integrations
    ├─ Outreach Intelligence        (PO)
    ├─ Access Log · Zoom Events      (PO)
    ├─ Salesforce Tools             (PO, if SFDC stays)
    └─ Settings
```

Retired by this tree: Portfolio, global Accounts (Territory, Prod. Requests), Ledger, Outbound, Ideas, Handoffs,
Intelligence (except Voice Profile), Calendar, the "Not yet available" list, Uploads, Claim Jumper, Admin Org Chart /
Permissions (Territories / Nuggets / Removed already removed). **Tool Chest stays and moves inside the workspace**
(Jack 2026-10-06): a "Tools" item (Deal Workspace + pricing, Deck Blueprints, Account Lookalike) under each
workspace; Salesforce Tools goes to Admin (platform owner).

## Fixed during this audit (Jack 2026-10-06, pushed `2f19797`)

1. Removed the dead sidebar link Tool Chest → Email Generator.
2. Removed the three blank Admin tabs (Territories, Nuggets, Removed) and the state that only fed them.
Both confirmed in the browser run (link absent, tabs absent).

## Decisions recorded (Jack 2026-10-06)

1. Screenshots + load-error check: done as above (temp platform owner, no sign-in logged, deleted; access log clean).
2. The 12 leftover access-log rows from my earlier test runs (ids 35–38, 41–45, 47–49) were deleted; 0 unnamed sign-ins remain.
3. Tool Chest: keep, move inside the workspace (for the nav-admin-cleanup spec).

## Still open for the nav-admin-cleanup spec

- Sidebar collapse on phones (every screen is cramped at 390 px).
- Whether a platform owner should see every list in a workspace they aren't a member of.
- Replacing the hard-coded HomeLover id that turns on Sales Analytics with a per-workspace setting.

Screenshots (61 files: 30 screens × 1440/390 + results.json): `/private/tmp/claude-501/-Users-jackcarlson-Projects-prospector/05defe9f-3649-4c85-aa44-7d2bbdbfde66/scratchpad/shots/sitemap/`
