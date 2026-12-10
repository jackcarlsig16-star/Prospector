import { ACTIVE_WEEKS_HEAD } from '../../../../utils/visitorMetrics';
import { audienceSum, audienceWords, groupAudienceWords } from '../../../../constants/funnelWords';

// audience-funnel-v1 T4 - the Funnel tab's words, chips, CSV columns and the Copy-for-Claude text. Everything here
// formats what GET goals/account-funnel returned; nothing is recomputed and no likelihood is written down - a
// likelihood is a tier's typed value or an observed rate beside its base, both read off the body.
export const num = n => (n == null ? '—' : Math.round(Number(n)).toLocaleString('en-US'));
export const share = p => (p && p.d ? `${(100 * p.n / p.d).toFixed(1)}%` : '—');
export const md = d => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '—');
export const monthWord = m => new Date(`${m}-01T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
export const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
export const TYPE_WORD = { employer: 'Employer', target: 'Target', partner: 'Partner', name: 'No record' };
export const stageWord = s => (s ? String(s).replace(/_/g, ' ') : '—');
export const unknownHeadcount = c => (c.type === 'partner' ? !c.partner_reach : !c.employees);
export const audienceOf = c => (c.type === 'partner' ? c.partner_reach : c.employees);
// One audience cell: the employer audience where the row holds employers, else the partners' reach (never added up).
export const audienceText = a => audienceSum(a, '');
export const stepAudience = a => audienceWords(a, '');
export const rowAudience = groupAudienceWords;
export const expectedOf = c => (c.tier_likelihood_pct == null || !c.employees || c.type === 'partner' ? null : Math.round(c.tier_likelihood_pct * c.employees / 100));

export const CHIPS = [
  ['visited', 'Visited', c => c.visited_after_touch],
  ['returned', 'Returned', c => c.returned],
  ['identified', 'People identified', c => c.people_identified > 0],
  ['replied', 'Replied', c => c.replied],
  ['meeting', 'Meeting', c => c.meeting],
  ['client', 'Client', c => c.client],
  ['unknown', 'Unknown headcount', unknownHeadcount],
  ['inbound', 'Inbound before outreach', c => c.inbound_before],
];

export function cohortLabel(cohort) {
  if (/^\d{4}-\d{2}$/.test(cohort)) return `first touched in ${monthWord(cohort)}`;
  const m = /^(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})$/.exec(cohort);
  return m ? `first touched ${md(m[1])} – ${md(m[2])}` : 'all accounts';
}

const RULE_WORD = { visited_after_touch: 'visited after touch', returned: 'returned', replied: 'replied', meeting: 'meeting', client: 'client', visit_weeks: 'active weeks', visit_days: 'visit days', people_identified: 'people identified', distinct_visitors: 'distinct visitors', stage: 'stage' };
export const ruleText = rule => ((rule?.all || []).length
  ? rule.all.map(t => (t.op === 'is' ? `${t.value ? '' : 'not '}${RULE_WORD[t.field] || t.field}` : `${RULE_WORD[t.field] || t.field} ≥ ${typeof t.value === 'string' ? stageWord(t.value) : t.value}`)).join(' and ')
  : 'every approached company');
export const typedText = r => (r.typed.likelihood_pct == null ? 'not typed' : `${r.typed.likelihood_pct}%`);
export const observedText = r => (!r.observed ? '—' : `${num(r.observed.clients)} of ${num(r.observed.base)}${r.observed.too_few ? ' · too few to rely on' : ''}`);

const yes = v => (v ? 'yes' : 'no');
export const ACCOUNT_CSV = [
  { label: 'Company', value: c => c.name }, { label: 'Type', value: c => TYPE_WORD[c.type] }, { label: 'Kind', value: c => c.kind }, { label: 'Vertical', value: c => c.constituency },
  { label: 'First touch', value: c => c.first_touch }, { label: 'First touch kind', value: c => c.first_touch_kind }, { label: 'Touches', value: c => c.touches },
  { label: 'People emailed', value: c => c.people_emailed },
  { label: 'Employees', value: c => c.employees ?? '' }, { label: 'Headcount source', value: c => c.employees_source || '' }, { label: 'Partner reach', value: c => c.partner_reach ?? '' },
  { label: 'Visited after touch', value: c => yes(c.visited_after_touch) }, { label: 'Visit days', value: c => c.visit_days }, { label: ACTIVE_WEEKS_HEAD, value: c => c.visit_weeks },
  { label: 'Returned', value: c => yes(c.returned) }, { label: 'People identified', value: c => c.people_identified },
  { label: 'Replied', value: c => yes(c.replied) }, { label: 'Meeting', value: c => yes(c.meeting) }, { label: 'Stage', value: c => c.stage || '' }, { label: 'Client (signed)', value: c => yes(c.client) }, { label: 'Verbal yes', value: c => yes(c.verbal_yes) },
  { label: 'Tier', value: c => c.tier || '' }, { label: 'Tier likelihood % (typed)', value: c => c.tier_likelihood_pct ?? '' }, { label: 'Expected audience (model, typed tiers)', value: c => expectedOf(c) ?? '' },
  { label: 'Inbound before outreach', value: c => yes(c.inbound_before) }, { label: 'Last visit', value: c => c.last_visit || '' },
];
export const ROLLUP_CSV = [
  { label: 'Row', value: r => r.row }, { label: 'Companies', value: r => r.n }, { label: 'Of approached', value: r => r.of_approached },
  { label: 'Employer audience', value: r => r.audience.sum }, { label: 'Employers with unknown headcount', value: r => r.audience.unknown },
  { label: 'Partner reach', value: r => r.partner_reach.sum }, { label: 'Partners with unknown reach', value: r => r.partner_reach.unknown },
];
export const rollupRows = (R, words) => [
  { row: words.approached, n: R.approached, of_approached: '', audience: R.audience, partner_reach: R.partner_reach },
  ...R.steps.map(s => ({ row: s.label, n: s.n, of_approached: share(s.of_approached), audience: s.audience, partner_reach: s.partner_reach })),
  ...R.months.map(m => ({ row: `First touch ${m.month}: approached`, n: m.approached, of_approached: '', audience: m.audience, partner_reach: m.partner_reach })),
  ...R.constituencies.flatMap(c => [{ row: `${c.constituency}: approached`, n: c.approached, of_approached: '', audience: c.audience, partner_reach: c.partner_reach }, ...c.steps.filter(s => s.n).map(s => ({ row: `${c.constituency}: ${s.label}`, n: s.n, of_approached: share(s.of_approached), audience: s.audience, partner_reach: s.partner_reach }))]),
];
export const GAP_CSV = {
  audience_unknown: [{ label: 'Company', value: c => c.name }, { label: 'Type', value: c => TYPE_WORD[c.type] }, { label: 'First touch', value: c => c.first_touch }, { label: 'People emailed', value: c => c.people_emailed }],
  touch_unknown: [{ label: 'Company', value: c => c.name }, { label: 'Type', value: c => TYPE_WORD[c.type] }, { label: 'First touch', value: c => c.first_touch }],
  visited_untouched: [{ label: 'Company', value: c => c.name }, { label: 'Record', value: c => (c.id ? TYPE_WORD[c.type] : 'No record') }, { label: 'Last visit', value: c => c.last_visit || '' }, { label: ACTIVE_WEEKS_HEAD, value: c => c.visit_weeks }, { label: 'Marked noise', value: c => yes(c.noise) }],
  people_no_company: [{ label: 'Company name', value: c => c.name }, { label: 'People emailed', value: c => c.people_emailed }, { label: 'First touch', value: c => c.first_touch }],
  inconsistent: [{ label: 'Company', value: c => c.name }, { label: 'Type', value: c => TYPE_WORD[c.type] }, { label: ACTIVE_WEEKS_HEAD, value: c => c.visit_weeks }, { label: 'Last visit', value: c => c.last_visit || '' }],
};

// The page as text for a Claude chat: numbers, company names and the method - never a person, an address or a phone.
export function copyText(d) {
  const R = d.rollup;
  const returned = d.companies.filter(c => c.returned).sort((a, b) => (audienceOf(b) || 0) - (audienceOf(a) || 0) || a.name.localeCompare(b.name)).slice(0, 25);
  return [
    `# HomeLover account funnel · ${cohortLabel(d.cohort)} · as of ${d.today}`,
    `Companies approached: ${num(R.approached)} · people emailed ${num(R.people_emailed)}`,
    `Employer audience: ${num(R.audience.sum)} employees over ${num(R.audience.known)} employers (${num(R.audience.unknown)} with unknown headcount left out)`,
    `Partner reach (channel, kept apart): ${num(R.partner_reach.sum)} over ${num(R.partner_reach.known)} partners (${num(R.partner_reach.unknown)} unknown)`,
    '', '## Steps (companies · share of approached · employer audience)',
    ...R.steps.map(s => `- ${s.label}: ${num(s.n)} · ${share(s.of_approached)} · ${audienceText(s.audience)}`),
    ...(d.clients.verbal_words ? [`- Beside the Client count, not in it: ${d.clients.verbal_words} (a client is a signed client)`] : []),
    `- Came back, of those that visited: ${num(R.returned_of_visited.n)} of ${num(R.returned_of_visited.d)}`,
    `- On the site before we reached out (not counted above): ${num(R.inbound_before.companies)}`,
    `- ${d.wording.visitors_review}: ${d.wording.visitors_review_note}`,
    '', '## By month of first touch',
    ...R.months.map(m => `- ${m.month}: approached ${num(m.approached)} · audience ${audienceText(m.audience)} · ${m.steps.map(s => `${s.key} ${num(s.n)}`).join(' · ')}`),
    '', '## By vertical (a typed override, else the partner category, else the employer’s industry or cohort text; unclassified = nothing stored says)',
    ...R.constituencies.map(c => `- ${c.constituency}: approached ${num(c.approached)} · ${rowAudience(c)} · ${c.steps.map(s => `${s.key} ${num(s.n)}`).join(' · ')}`),
    '', '## Likelihood tiers (typed = an owner’s assumption; observed = clients ÷ companies that reached the tier)',
    ...(d.tiers.rows.length ? d.tiers.rows.map(r => `- ${r.tier} (${ruleText(r.rule)}): ${num(r.companies)} companies · typed ${typedText(r)} · observed ${observedText(r)}`) : ['- No tiers typed yet; no likelihood is shown.']),
    ...(d.tiers.model ? [`- Expected audience won ${num(d.tiers.model.audience)} · expected clients ${d.tiers.model.clients.toFixed(1)} — ${d.tiers.model.label}`] : []),
    '', '## Accounts that came back (largest audience first)',
    ...(returned.length ? returned.map(c => `- ${c.name} · ${TYPE_WORD[c.type]} · ${c.constituency} · audience ${num(audienceOf(c))} · first touch ${c.first_touch} · active weeks ${c.visit_weeks} · people identified ${c.people_identified}${c.tier ? ` · tier ${c.tier}` : ''}`) : ['- none yet']),
    '', '## Gaps in the inputs',
    ...Object.entries(d.gaps.counts).map(([k, n]) => `- ${d.gap_words[k]}: ${num(n)}`),
    ...(R.partial_history ? ['', R.partial_history.note] : []),
  ].join('\n');
}
