// app-shell-v2 - the sales module's shell entry (src/shell/shellRegistry.js): what the left nav, the Settings groups,
// the Connections page and the phone tabs show in a workspace with the sales module on. `to` is where an item lands:
// page = the workspace page, tab / view = the sales page's own selection (salesNav.js - nothing renamed here).
// The Admin pages are the surfaces that exist today, each behind its own gate: Team = Admin's members list, Switches =
// the platform's workspace switches.
// facade-v1 P1 - one nav, no doubles: Home IS the dashboard tab (it opens on Overview; the sub-tab bar is on every
// view). Scout's way in is the header field (its window has "History" to the Scout page); Marketing and Ideas keep
// their routes and leave the nav. Settings is one list: Plan is in it; Recompute (it opened the Map and ran nothing)
// and Send logs (Team emails plus a scroll) are gone.
// facade-v1 Stage 1 (N9): Connections is a Workspace page everyone reads (the feeds page); feeds = its three account
// boxes, the feeds themselves come from goals/attention.
// owners-and-verticals-v1 (rulings Q5): the hub is the fifth item, under Home, labelled with the member's own first
// name (label: 'me' - the shell hook fills it in). Verticals is a Workspace page everyone reads; Owners is the
// workspace owner's (the Admin group), absent for everyone else.
export const SALES_SHELL = {
  id: 'sales',
  appliesTo: b => !!b?.features?.goals_sales,
  home: 'today',
  search: true,
  // Three asks Scout answers from this workspace's own reads (its intents' examples), shown under the empty field.
  tryAsking: ['who visited this week', 'my overdue to-dos', 'my top targets'],
  items: [
    { id: 'home', label: 'Home', icon: 'home', to: { page: 'sales-analytics', tab: 'dashboard', view: 'overview' } },
    { id: 'mine', label: 'Mine', labelFrom: 'me', icon: 'person', to: { page: 'sales-analytics', tab: 'mine' } },
    { id: 'today', label: 'Today', icon: 'today', badge: 'today', to: { page: 'sales-analytics', tab: 'actions' } },
    { id: 'pipeline', label: 'Pipeline', icon: 'pipeline', to: { page: 'sales-analytics', tab: 'pipeline' } },
  ],
  settings: {
    workspace: [
      { id: 'team-emails', label: 'Team emails', icon: 'mail', to: { page: 'sales-analytics', tab: 'settings', view: 'team-emails' } },
      { id: 'funnel-model', label: 'Funnel model', icon: 'dashboard', to: { page: 'sales-analytics', tab: 'settings', view: 'funnel-model' } },
      { id: 'company-context', label: 'Company context', icon: 'voice', to: { page: 'sales-analytics', tab: 'settings', view: 'company-context' } },
      { id: 'plan', label: 'Plan', icon: 'today', to: { page: 'sales-analytics', tab: 'settings', view: 'plan' } },
      { id: 'verticals', label: 'Verticals', icon: 'company', to: { page: 'sales-analytics', tab: 'settings', view: 'verticals' } },
      { id: 'connections', label: 'Connections', icon: 'link', to: { page: 'connections' } },
      { id: 'voice-profile', label: 'Voice profile', icon: 'voice', to: { page: 'voice-profile' } },
    ],
    admin: [
      { id: 'owners', label: 'Owners', icon: 'person', gate: 'owner', to: { page: 'sales-analytics', tab: 'settings', view: 'owners' } },
      { id: 'team', label: 'Team', icon: 'team', gate: 'owner', to: { page: 'admin', section: 'users' } },
      { id: 'switches', label: 'Switches', icon: 'switch', gate: 'platform', to: { page: 'admin', section: 'settings' } },
    ],
  },
  feeds: [
    { id: 'microsoft', label: 'Microsoft', note: 'Outlook mail, calendar and sent items for the team' },
    { id: 'fathom', label: 'Fathom', note: 'Call recordings and notes into call-note intake' },
    { id: 'apollo', label: 'Apollo', note: 'People, sequences, opens and replies' },
  ],
  phone: ['today', 'pipeline', 'home'],
};
