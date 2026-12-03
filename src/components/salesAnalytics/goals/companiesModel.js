import { matchesBoardFilters } from '../../../constants/pipelineBoard';
import { CHANNEL_ICON, PRIORITIES } from '../../../constants/salesChannels';
import { TEAM_LABEL } from '../../../constants/ownership';

// sales-ia-v2 P1 - Pipeline > Companies: the channel buttons, the one filter
// row and the remembered column / sort choices. Rows come from GET
// goals/pipeline-board; `channels` on each row says which buttons it shows
// under ('all' = partners, employers and targets).
export const CHANNEL_BUTTONS = [
  ['all', 'All'], ['website', 'Website visitors'], ['scout', 'Scout signals'], ['apollo', 'Apollo outbound'],
  ['partners', 'Partners & referrals'], ['call_notes', 'Call notes'], ['targets', 'Targets'],
];
// companies-v2 C3 - each button's glyph (icon names in src/ui/icons.js): the channel's own CHANNEL_ICON; All and
// Targets aren't stored channels.
export const CHANNEL_BUTTON_ICON = {
  all: 'IconGrid', website: CHANNEL_ICON.website_visit, scout: CHANNEL_ICON.scout, apollo: CHANNEL_ICON.apollo_outbound,
  partners: CHANNEL_ICON.partner_referral, call_notes: CHANNEL_ICON.call_note, targets: 'IconTarget',
};
// Buttons with nothing under them go last (drawn dashed); the rest keep their order.
export const orderedChannelButtons = counts => (counts
  ? [...CHANNEL_BUTTONS.filter(([id]) => counts[id] > 0), ...CHANNEL_BUTTONS.filter(([id]) => !(counts[id] > 0))]
  : CHANNEL_BUTTONS);
// ?channel= values (salesNav's VISITOR_CHANNEL is the stored channel name).
const CHANNEL_PARAM = { website_visit: 'website' };
export const channelFromParam = p => CHANNEL_PARAM[p] || (CHANNEL_BUTTONS.some(([id]) => id === p) ? p : 'all');

export const TYPE_OPTIONS = [['partner', 'Partner'], ['employer', 'Employer'], ['target', 'Target'], ['apollo', 'Apollo-only'], ['visitor', 'Visitor'], ['signal', 'Scout signal']];
// visitor-trend-v1 T2: window = one pull window from GET goals/visitors/trend ({ start, end, label, companies, company_keys,
// record_keys }) - the list shows that window's companies: an unmatched visitor row by its company_key (its id), a
// matched record by `${type}:${id}`. Read from ?window=<start>_<end> beside ?channel; a bar click sets it.
export const EMPTY_FILTERS = { owner: '', ownerTeam: '', type: '', stage: '', priority: '', tier: '', visited: false, hasTodo: false, overdue: false, q: '', window: null, visitor: null, attention: null };
const YMD = /^\d{4}-\d{2}-\d{2}$/;
export const readWindowParam = (search = window.location.search) => { const [start, end] = (new URLSearchParams(search).get('window') || '').split('_'); return YMD.test(start || '') && YMD.test(end || '') ? { start, end } : null; };
// FIX touch-truth T3: ?visitors=<company_key> (the visitor email's "Add →") = the list on that one unmatched visitor,
// its window open on Add to pipeline. ?visitors=1 stays the 30-day report. visitor = { key, name }.
export const readVisitorParam = (search = window.location.search) => { const v = new URLSearchParams(search).get('visitors'); return v && v !== '1' ? v : null; };
export const windowParam = w => (w ? `${w.start}_${w.end}` : null);
// campaign-tracking-v1 K9: ?attention=visited_never|visited_since (a Needs-attention row's link) = the list on the
// records GET goals/visitors/attention names. attention = { kind, title, record_keys }.
export const ATTENTION_KINDS = ['visited_never', 'visited_since'];
// facade-v1 N4: Needs attention's "Open list ▸" on a Pipeline that is already open (no reload): detail { attention }.
export const OPEN_COMPANIES_LIST = 'prospector:open-companies-list';
export const readAttentionParam = (search = window.location.search) => { const v = new URLSearchParams(search).get('attention'); return ATTENTION_KINDS.includes(v) ? v : null; };
export const inAttention = (r, a) => (a.record_keys || []).includes(`${r.type}:${r.id}`);
export const inWindow = (r, w) => (r.type === 'visitor' ? (w.company_keys || []).includes(r.id) : (w.record_keys || []).includes(`${r.type}:${r.id}`));
export const activeFilterCount = f => Object.entries(f).filter(([k, v]) => v && v !== EMPTY_FILTERS[k]).length;

const TIER_TEXT = t => (t === 'active' ? 'Active' : `T${t}`);
// The active-filter line: one { key, text } per filter that narrows the set.
export function activeFilters(f) {
  return [
    f.owner && { key: 'owner', text: `Owner: ${f.owner}` },
    f.ownerTeam && { key: 'ownerTeam', text: `Team: ${f.ownerTeam === 'unset' ? 'No team set' : TEAM_LABEL[f.ownerTeam] || f.ownerTeam}` },
    f.type && { key: 'type', text: `Type: ${TYPE_OPTIONS.find(([id]) => id === f.type)?.[1] || f.type}` },
    f.stage && { key: 'stage', text: `Stage: ${f.stage}` },
    f.priority && { key: 'priority', text: `Priority: ${f.priority === 'none' ? 'No priority' : `P${f.priority}`}` },
    f.tier && { key: 'tier', text: `Tier: ${TIER_TEXT(f.tier)}` },
    f.visited && { key: 'visited', text: 'Visited 7 d' },
    f.window && { key: 'window', text: `Visited ${f.window.label} · ${f.window.companies} ${f.window.companies === 1 ? 'company' : 'companies'} in that window` },
    f.visitor && { key: 'visitor', text: `Visitor: ${f.visitor.name}` },
    f.attention && { key: 'attention', text: f.attention.title },
    f.hasTodo && { key: 'hasTodo', text: 'Has open to-do' },
    f.overdue && { key: 'overdue', text: 'Overdue' },
    f.q && { key: 'q', text: `"${f.q}"` },
  ].filter(Boolean);
}

// companies-v2 C4 - the table's groups: P1-P4, then the rows with no priority.
export const PRIORITY_GROUPS = [...PRIORITIES.map(p => `p${p}`), 'none'];
export const priorityGroup = r => (PRIORITIES.includes(r.priority) ? `p${r.priority}` : 'none');
export const DEFAULT_COLLAPSED = ['p3', 'p4', 'none'];

// priority filter: '1'..'4' or 'none'.
export function matchesCompanyFilters(r, f) {
  return matchesBoardFilters(r, { type: f.type, ownerTeam: f.ownerTeam, owner: f.owner, tier: f.tier, q: f.q })
    && (!f.stage || r.stage_label === f.stage)
    && (!f.priority || (f.priority === 'none' ? r.priority == null : r.priority === Number(f.priority)))
    && (!f.visited || !!r.visited)
    && (!f.window || inWindow(r, f.window))
    && (!f.attention || inAttention(r, f.attention))
    && (!f.visitor || (r.type === 'visitor' && r.id === f.visitor.key))
    && (!f.hasTodo || (r.work?.todos || 0) > 0)
    && (!f.overdue || (r.work?.todos_overdue || 0) + (r.work?.waiting_overdue || 0) > 0);
}

export const inChannel = (r, channel) => (r.channels || []).includes(channel);

// Rows for the table, and the count on every channel button under the same
// filter row (so a button reads what clicking it would show).
// A window (T2) names its companies itself, so it shows them whatever the channel: an unmatched visitor sits only under
// Website visitors, a record visited three weeks ago only under its own channel.
export function companiesView(rows, channel, filters) {
  const filtered = rows.filter(r => matchesCompanyFilters(r, filters));
  const counts = Object.fromEntries(CHANNEL_BUTTONS.map(([id]) => [id, filtered.filter(r => inChannel(r, id)).length]));
  return { rows: filters.window || filters.attention ? filtered : filtered.filter(r => inChannel(r, channel)), counts };
}

// Filter-row options from what is loaded: owners and stages present.
export const ownersOf = rows => [...new Set(rows.map(r => r.owner).filter(Boolean))].sort();
export const stagesOf = rows => [...new Set(rows.map(r => r.stage_label).filter(Boolean))].sort();

// localStorage keys (per browser, conveniences only):
//   prospector_pipeline_columns - hidden column ids, JSON array
//   prospector_pipeline_sort    - { id, dir } of the last header sort, JSON
//   prospector_pipeline_groups  - collapsed priority group ids (PRIORITY_GROUPS), JSON array
const COLUMNS_KEY = 'prospector_pipeline_columns';
const GROUPS_KEY = 'prospector_pipeline_groups';
const SORT_KEY = 'prospector_pipeline_sort';
export const DEFAULT_HIDDEN = ['record'];
const readJson = (key, fallback, ok) => {
  try { const v = JSON.parse(localStorage.getItem(key)); return ok(v) ? v : fallback; } catch { return fallback; }
};
const writeJson = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode */ } };
export const readHidden = () => readJson(COLUMNS_KEY, DEFAULT_HIDDEN, v => Array.isArray(v) && v.every(x => typeof x === 'string'));
export const writeHidden = ids => writeJson(COLUMNS_KEY, ids);
export const readSort = () => readJson(SORT_KEY, null, v => v === null || (v && typeof v.id === 'string' && ['asc', 'desc'].includes(v.dir)));
export const writeSort = s => writeJson(SORT_KEY, s);
export const readCollapsed = () => readJson(GROUPS_KEY, DEFAULT_COLLAPSED, v => Array.isArray(v) && v.every(x => PRIORITY_GROUPS.includes(x)));
export const writeCollapsed = ids => writeJson(GROUPS_KEY, ids);

const md = d => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
// "P2 · set by Jack Oct 20" (title and the muted line under the dropdown).
export function prioritySetLabel(r) {
  if (r.priority == null && !r.not_a_fit) return '';
  const p = r.not_a_fit ? 'Not a fit' : `P${r.priority}`;
  if (!r.priority_set_by && !r.priority_set_at) return r.type === 'visitor' ? `${p} · scored by the visitor pull` : p;
  return `${p} · set by ${r.priority_set_by ? r.priority_set_by.split(' ')[0] : 'someone'}${r.priority_set_at ? ` ${md(r.priority_set_at)}` : ''}`;
}
