import { CHANNEL_LABEL, PRIORITY_WORD } from '../../../constants/salesChannels';
import { BAND_WORD } from '../../../constants/fitLevels';
import { TEAM_LABEL } from '../../../constants/ownership';
import { SOURCE_LABEL } from '../../../constants/leadSources';
import { stageOptions, needsRecord } from './companyPanelModel';
import { ORG_TYPE_LABELS } from '../pipelineStages';
import { categoryName } from './partners/partnerTypes';
import { VIA_WORD } from '../../../constants/verticals';

// company-panel-v2 L2 / L5 / L6 - what the window shows for each row type
// (pure, unit-tested): the labelled facts row, the Touches wording, the
// forward-only Stage choices, which Edit controls a type has, and the People
// filter. No email or phone ever passes through here.
// company-window-v4 F: the facts are Owner · Team · Priority · Employees (· Reach) · Type · Source · Touches · Next
// step - Stage is not a fact (the journey is the stage); only an Apollo-only row, which has no journey, keeps "In sequence".
export const md = d => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '—');

const TOUCH_WORD = { email: 'Email', call: 'Call', linkedin: 'LinkedIn', meeting: 'Meeting', note: 'Note', stage: 'Stage moved', todo: 'To-do done', contacted: 'Marked contacted' };
const SIGNAL_WORD = { open: 'opened', click: 'clicked', reply: 'replied', visit: 'viewed pages' };

// FIX touch-truth T2 - the Touches fact from the record's `touches` (the server's one reader): "33 · last Nov 9 · Email
// · Cyrus" = OUR touches; "None yet" only once the read says there are none (the caller mutes that one). Their last open /
// click / reply / visit is the fact's sub line, never added in. Before the read arrives - and on a row with no record
// (Apollo-only) - the row's own stamp ("Touched Oct 17") or "—": never "None yet" on a company whose touches are unread.
export function touchesText(touches, lastTouchAt) {
  const last = touches?.last;
  if (touches?.count && last?.at) {
    const who = last.by ? String(last.by).split(' ')[0] : null;
    return { text: [`${touches.count}`, `last ${md(last.at)}`, TOUCH_WORD[last.kind], who].filter(Boolean).join(' · '), empty: false, sub: theirText(touches) };
  }
  if (!touches) return lastTouchAt ? { text: `Touched ${md(lastTouchAt)}`, empty: false, sub: null } : { text: '—', empty: true, sub: null };
  return { text: 'None yet', empty: true, sub: theirText(touches) };
}
const theirText = touches => (touches?.last_signal?.at ? `they ${SIGNAL_WORD[touches.last_signal.kind] || 'engaged'} ${md(touches.last_signal.at)}` : null);

export const sourceLabel = row => (row.type === 'apollo' ? 'Apollo' : row.type === 'visitor' ? 'Website' : row.channel && row.channel !== 'unknown' ? CHANNEL_LABEL[row.channel] || row.channel : '—');

// lead-source-v1 B2 - who / what originated it ("Partner referral · Upside · Brad Cillian · Chicago"); the route in
// only when nothing names a partner or person. A source the window hasn't read yet (undefined) falls back to channel.
export function sourceText(source) {
  if (!source?.source_kind) return { text: 'Not set', empty: true };
  const who = [source.partner_name, source.campaign_name, source.source_person, source.source_office].filter(Boolean);
  const route = !who.length && source.route_in ? [`route in: ${source.route_in}`] : [];
  return { text: [SOURCE_LABEL[source.source_kind], ...who, ...route].join(' · '), empty: false };
}
const sourceFact = (row, source) => {
  if (source === undefined) return ['Source', sourceLabel(row), false];
  const s = sourceText(source);
  const channel = sourceLabel(row);
  return ['Source', s.text, s.empty, channel !== '—' ? `via ${channel}` : null];
};

// company-workflow-v1 W4/W5 - the size facts: Employees (number + where it came from) and, for PEO / HR / benefit-platform
// partners (categories 2, 3, 7, 8), Reach = employees it covers across clients · client count.
const REACH_CATS = [2, 3, 7, 8];
// company-window-v4: lowercase words, so the tag never reads as the Research action (every label once).
const SOURCE_TAG = { research: 'from research', manual: 'typed', apollo: 'Apollo' };
const n = v => Number(v).toLocaleString('en-US');
export const showsReach = (row, record) => row.type === 'partner' && REACH_CATS.includes(Number(/^(\d+)\./.exec(record?.category || row.category || '')?.[1]));
export function sizeFacts(row, record) {
  if (!record || !['partner', 'employer', 'target'].includes(row.type)) return [];
  // FIX headcount-auto-v1 REV2 H6: an Apollo headcount carries its date ("Apollo · Oct 27").
  const out = [['Employees', record.employees != null ? n(record.employees) : '—', record.employees == null, SOURCE_TAG[record.employees_source] ? `${SOURCE_TAG[record.employees_source]}${record.employees_source === 'apollo' && record.employees_at ? ` · ${md(record.employees_at)}` : ''}` : null]];
  if (showsReach(row, record)) {
    const parts = [record.reach_employees != null && `covers ${n(record.reach_employees)}`, record.reach_clients != null && `${n(record.reach_clients)} clients`].filter(Boolean);
    out.push(['Reach', parts.join(' · ') || '—', !parts.length, SOURCE_TAG[record.reach_employees_source || record.reach_clients_source] || null]);
  }
  return out;
}

export const priorityText = row => (row.not_a_fit ? 'Not a fit' : row.priority != null ? `P${row.priority} · ${PRIORITY_WORD[row.priority] || ''}`.trim() : '—');
// homelover-flow-v1 F2: a visitor's P is its intent band - Hot · Warm · Cool · Cold, never a time word.
const visitBandText = row => (row.not_a_fit ? 'Not a fit' : row.priority != null ? `P${row.priority} · ${BAND_WORD[`P${row.priority}`] || ''}`.trim() : '—');

// The Type fact: an employer's org type (editable), a partner's category, a target's kind.
const KIND_LABEL = { employer: 'Employer', partner: 'Partner' };
export function typeFact(row, record) {
  if (row.type === 'employer') { const t = record?.org_type || row.org_type; return ['Type', t ? ORG_TYPE_LABELS[t] || t : '—', !t]; }
  if (row.type === 'partner') { const c = record?.category || row.category; return ['Type', c ? categoryName(c) : 'Uncategorized', !c]; }
  const k = record?.kind || row.kind;
  return ['Type', k ? KIND_LABEL[k] || k : '—', !k];
}

// The facts (fewer for the record-less rows), [label, value, muted?, sub?]. source = GET goals/source's
// source (partner / employer / target only).
// facade-v1 A9 / A22 / A24 - one strip per record type: an employer reads Owner · Team · Priority · Employees · Type ·
// Source · Touches · Page views (+ Vertical, rulings 2115 Q3); a partner Owner · Team · Category · Reach (Employees
// when it is not a reach category) · Source · Touches · Next step; a target the employer's without Priority.
// extra = { score, web: { this_week, active_weeks, weeks_total } } - what the window read beside the record.
export function pageViewsFact(web) {
  const n = Number(web?.this_week) || 0;
  const active = web?.active_weeks != null ? `active ${web.active_weeks}${web.weeks_total ? ` of ${web.weeks_total}` : ''} week${(web.weeks_total || web.active_weeks) === 1 ? '' : 's'}` : null;
  return ['Page views', `${n.toLocaleString('en-US')} this week`, n === 0, active];
}
const verticalFact = v => (v ? [['Vertical', v.word, !v.value, v.typed ? 'typed' : v.derived ? `derived · its ${VIA_WORD[v.derived_via] || v.derived_via}` : 'derived']] : []);
export function factsFor(row, record, source, extra = {}) {
  const touch = touchesText(record?.touches, row.last_touch_at);
  const next = record?.next_step ?? row.next_step;
  const due = record?.next_step_due || row.next_step_due;
  if (row.type === 'visitor') {
    return [['Priority', visitBandText(row), row.priority == null], ['Source', 'Website', false], ['Last page view', row.visited?.last_visit ? md(row.visited.last_visit) : '—', !row.visited?.last_visit]];
  }
  if (row.type === 'apollo') {
    return [['Stage', 'In sequence', false], ['Source', 'Apollo', false], ['Touches', touch.text, touch.empty]];
  }
  const ownerName = row.type === 'target' ? record?.owner_name || row.owner || null : row.owner || null;
  const head = [['Owner', ownerName || 'Unassigned', !ownerName], ['Team', row.owner_team ? TEAM_LABEL[row.owner_team] : '—', !row.owner_team]];
  const tail = [sourceFact(row, source), ['Touches', touch.text, touch.empty, touch.sub]];
  if (row.type === 'partner') {
    const cat = record?.category || row.category;
    const size = sizeFacts(row, record);
    return [...head, ['Category', cat ? categoryName(cat) : 'Uncategorized', !cat, 'read-only'], ...(size.length > 1 ? [size[1]] : size), ...tail, ['Next step', next || '—', !next, due ? `due ${md(due)}` : null], ...verticalFact(record?.vertical)];
  }
  const type = typeFact(row, record);
  if (row.type === 'target') return [...head, ...sizeFacts(row, record), [...type, 'read-only'], ...tail, pageViewsFact(extra.web), ...verticalFact(record?.vertical)];
  const score = extra.score != null ? ['Priority', row.priority != null ? `P${row.priority} · ${extra.score}` : `${extra.score}`, false, 'by score'] : ['Priority', priorityText(row), row.priority == null && !row.not_a_fit];
  return [...head, row.not_a_fit ? ['Priority', 'Not a fit', false] : score, ...sizeFacts(row, record), type, ...tail, pageViewsFact(extra.web), ...verticalFact(record?.vertical)];
}

// The numbers the latest done research run found (company-workflow-v1 W4), offered as "from research: n · Use".
export function researchNumbers(detail) {
  const r = detail?.research?.runs?.find(x => x.status === 'done')?.result || {};
  return { employees: r.employees_count ?? null, reach_employees: r.reach_employees ?? null, reach_clients: r.reach_clients ?? null };
}

// company-window-v4 F2 - readiness: which fact a missing companySteps step lands on (owner -> Owner, size -> Employees
// and, for a reach partner, Reach), with the title text "Needed before <the next stage move still ahead - Add to
// pipeline for a target, First touch for a record> · Research fills it".
const STEP_FACTS = { owner: ['Owner'], size: ['Employees'] };
const STAGE_STEPS = ['add', 'touch'];
export function readinessOf(steps) {
  const out = {};
  const list = steps?.steps || [];
  const pending = st => st && !['done', 'skip', 'running'].includes(st.status);
  list.forEach((st, i) => {
    if (!pending(st) || !STEP_FACTS[st.id]) return;
    const after = list.slice(i + 1).find(x => STAGE_STEPS.includes(x.id) && pending(x));
    const title = `Needed before ${after ? after.label : 'the next stage'}${st.id === 'size' ? ' · Research fills it' : ''}`;
    for (const label of [...STEP_FACTS[st.id], ...(st.id === 'size' && st.reach ? ['Reach'] : [])]) out[label] = { title, word: label === 'Owner' ? 'unassigned' : 'unknown' };
  });
  return out;
}

// L5: the Stage select lists the current stage and forward moves only; Jump
// to stage (confirm) is the only way back.
export const forwardStages = row => stageOptions(row).filter(s => s.dir === 'now' || s.dir === 'forward');

// L5 per the matrix, company-window-v4 F1: partner / employer owner · team · source · employees (a reach
// partner: reach too) · type (an employer's org type - the only writable type; a target's kind and a partner's category
// have no PATCH); target owner · team · source · employees; visitor and Apollo-only nothing. Priority is read-only
// everywhere (the pin is the control). 'stage' stays
// for the ⋯ › Jump to stage menu.
export function editControls(row) {
  // FIX headcount-auto-v1 REV2 H7: employers / targets get "Website" (Set domain) - a partner's domains live in Partner domains.
  if (row.type === 'partner') return ['stage', 'owner', 'team', 'source', 'employees', ...(showsReach(row, row) ? ['reach'] : [])];
  if (row.type === 'employer') return ['stage', 'owner', 'team', 'source', 'domain', 'employees', 'type'];
  if (row.type === 'target') return ['stage', 'owner', 'team', 'source', 'domain', 'employees'];
  return [];
}

export const showsNotNow = row => !needsRecord(row.type);

export const linkedinSearchUrl = (name, company) => `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent([name, company].filter(Boolean).join(' '))}`;

export const filterPeople = (people, q) => {
  const needle = (q || '').trim().toLowerCase();
  return needle ? people.filter(p => `${p.name || ''} ${p.title || ''}`.toLowerCase().includes(needle)) : people;
};

// The colour word for a Signals & visits row (never colour alone: the text says it too).
export const TIMELINE_KIND = { replied: ['Replied', 'good'], clicked: ['Clicked', 'warn'], opened: ['Opened', 'link'], visited: ['Page view', 'warn'], signal: ['Signal', 'accent'] };
// The Signals rows' text in the glossary's words (Dec 9): the stored line "Visited · 3 in 7 days · /path" reads "3 page views in 7 days · /path".
// Apollo's "unique visitors" figure is its page-view count (PAGE_VIEWS_APOLLO_HEAD), so it reads as page views too.
export const glossaryText = s => String(s ?? '')
  .replace(/(\d[\d,]*) (?:site )?visits?\b/gi, (m, n) => `${n} page view${n === '1' ? '' : 's'}`)
  .replace(/(\d[\d,]*) unique visitors? \(Apollo\)/gi, '$1 page views (Apollo)')
  .replace(/\bvisited\b/gi, 'viewed pages');
export const signalText = t => glossaryText(t.kind === 'visited' ? String(t.text || '').replace(/^Visited(?: · )?/, '').replace(/^(\d[\d,]*) in 7 days/, (m, n) => `${n} page view${n === '1' ? '' : 's'} in 7 days`) : t.text);

export const bandText = interest => {
  if (!interest?.strongest) return '';
  const rest = interest.items.filter(i => i !== interest.strongest).map(i => i.text);
  return [interest.strongest.text, ...rest].join(' · ');
};
