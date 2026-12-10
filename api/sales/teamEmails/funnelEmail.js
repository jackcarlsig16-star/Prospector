import { DARK, SANS, MONO, ORIGIN, esc, dlink, dataTable, darkShell } from './format.js';
import { SETTINGS_URL } from './visitorEmail.js';
import { audienceSum, audienceWords, groupAudienceWords } from '../../../src/constants/funnelWords.js';
import { ACTIVE_WEEKS_HEAD, activeWeeksWord, identifiedPeople } from '../../../src/utils/visitorMetrics.js';

// audience-funnel-v1 T5 - "Account funnel · <cohort>", built from the body GET goals/account-funnel returns (the one
// read; nothing is computed here but differences and shares of counts the body already holds). One flow, tables only
// (design D14): approached -> visited after -> came back as bars whose length is the employees at those companies, then
// what else happened on the same companies, the partner reach on its own, months, constituencies, tiers, the largest
// audiences that came back, how to read it. Two versions:
//   internal  the team's: shares beside their bases, where each account stands, the gap counts, links into Prospector
//   investor  to forward: counts only (every count beside its base, no percentage), Company · Employees only, company
//             names only - no person, no stage, no score, no link into the app, no gap list
// A likelihood appears only as a tier's typed value or an observed rate beside its base; with none typed the email
// says so and prints none. A tier on distinct visitors never reaches the body (transcript ruling A2).
export const FUNNEL_VERSIONS = ['internal', 'investor'];
export const FUNNEL_URL = `${ORIGIN}/?tab=dashboard&view=funnel`;
export const TOP_RETURNED = 10;
const BAR_MIN = 4;
const num = n => (n == null ? '—' : Math.round(Number(n)).toLocaleString('en-US'));
const share = p => (p && p.d ? `${(100 * p.n / p.d).toFixed(1)}%` : '—');
const md = d => new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const monthWord = m => new Date(`${m}-01T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

export function cohortWords(cohort) {
  if (/^\d{4}-\d{2}$/.test(cohort)) return `first touched in ${monthWord(cohort)}`;
  const m = /^(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})$/.exec(cohort);
  return m ? `first touched ${md(m[1])} – ${md(m[2])}` : 'all accounts';
}

// The ten approached employers with the largest known audience that came back (2+ weeks after we reached out).
export const topReturned = companies => companies.filter(c => c.returned && c.type !== 'partner' && c.employees)
  .sort((a, b) => b.employees - a.employees || a.name.localeCompare(b.name)).slice(0, TOP_RETURNED);

const typedCell = r => (r.typed.likelihood_pct == null ? 'not typed yet' : `${r.typed.likelihood_pct}% · typed`);
const observedCell = r => (!r.observed ? '—' : `${num(r.observed.clients)} of ${num(r.observed.base)}${r.observed.too_few ? ' · too few to rely on' : ''}`);

export function buildFunnelEmail(body, { version = 'internal' } = {}) {
  if (!FUNNEL_VERSIONS.includes(version)) throw new Error(`version must be ${FUNNEL_VERSIONS.join('|')}`);
  const investor = version === 'investor';
  const R = body.rollup, words = cohortWords(body.cohort), N = R.approached;
  const step = key => R.steps.find(s => s.key === key);
  const visited = step('visited'), returned = step('returned');
  const title = `Account funnel · ${words}`;
  const subject = `${title} — ${plural(N, 'company', 'companies')} approached · ${num(visited.n)} visited after · ${num(returned.n)} came back`;
  const top = topReturned(body.companies);
  const tiers = body.tiers.rows.filter(t => t.enabled);
  const model = body.tiers.model;
  const snap = body.last_snapshot?.rollup && body.cohort === 'all' ? body.last_snapshot : null;
  // counts beside their base; the internal version adds the share after it
  const of = (n, d, word = '') => `${num(n)} of ${word}${num(d)}${investor ? '' : ` (${share({ n, d })})`}`;
  const months = R.months.length ? `${monthWord(R.months[0].month)}${R.months.length > 1 ? ` to ${monthWord(R.months[R.months.length - 1].month)}` : ''}` : '';
  const sub = `${months ? `${months} · ` : ''}as of ${md(body.today)} · counts are companies, each out of the ${num(N)} approached`;

  const flow = [
    { big: num(N), label: 'Companies approached', line: `${num(R.audience.sum)} employees${R.audience.unknown ? ` + ${num(R.audience.unknown)} size unknown` : ''}`, sum: R.audience.sum, drop: `${plural(N - visited.n, 'company has', 'companies have')} not been on the site yet` },
    { big: num(visited.n), label: visited.label, line: `${of(visited.n, N)} · ${audienceWords(visited.audience)}`, sum: visited.audience.sum, drop: `${num(visited.n - returned.n)} visited in one week only` },
    { big: num(returned.n), label: returned.label, line: `${of(R.returned_of_visited.n, R.returned_of_visited.d, 'the ')} · ${audienceWords(returned.audience)}`, sum: returned.audience.sum, drop: null },
  ];
  // A12 / A-4 / A-5: a client won outside outreach is a count beside the Client tile, never inside the funnel; it is
  // named only in the internal version, or in the investor one when the owner's switch says so.
  const outside = body.outside_clients || [], ms = body.model_settings || {};
  const signedOutside = outside.filter(c => c.signed);
  // company-plan ruling 2: the Client tile is signed clients; the ones not signed yet are one labelled count beside it.
  const outsideLine = [body.clients?.verbal_words, signedOutside.length ? `+ ${plural(signedOutside.length, 'signed client')} outside this funnel${!investor || ms.investor_name_clients ? ` (${signedOutside.map(c => c.name).join(', ')})` : ''}` : ''].filter(Boolean).join(' · ');
  const also = ['identified', 'replied', 'meeting', 'client'].map(step).map(s => ({ label: s.label, n: s.n, line: s.key === 'client' ? outsideLine : s.n ? audienceWords(s.audience) : '' }));
  // A-1: the counted floor is the number; the estimate is a labelled line beside it, internal only unless switched on.
  const est = R.estimate && !R.estimate.unavailable && (!investor || ms.investor_estimate) ? R.estimate : null;
  const estLine = est ? `${est.label}: ${num(est.low)} to ${num(est.high)} with the ${num(est.unknown)} ${est.unknown === 1 ? 'employer' : 'employers'} of unknown size. A model, never added into the ${num(R.audience.sum)} counted.` : null;
  const reach = R.partner_reach;
  const partnerHead = `${plural(reach.companies, 'partner')} · reach ${num(reach.sum)} · known for ${num(reach.known)}`;
  const partnerSteps = `Visited after ${num(visited.partner_reach.sum)} · came back ${num(returned.partner_reach.sum)} · meeting ${num(step('meeting').partner_reach.sum)}`;
  const monthRows = R.months.map(m => [monthWord(m.month), num(m.approached), audienceSum(m.audience, ''), ...['visited', 'returned', 'identified', 'replied', 'meeting', 'client'].map(k => num(m.steps.find(s => s.key === k).n))]);
  const consRows = (R.constituencies || []).map(c => [c.constituency, num(c.approached), groupAudienceWords(c), ...['visited', 'returned', 'meeting', 'client'].map(k => num(c.steps.find(s => s.key === k).n))]);
  const tierRows = tiers.map(t => [t.tier, num(t.companies), typedCell(t), observedCell(t)]);
  const tierNote = !tiers.length ? 'No likelihood tiers are typed yet, so no likelihood and no expected value is shown.'
    : model ? 'Typed likelihoods are assumptions HomeLover’s owners entered. Observed = clients ÷ companies that reached the tier, shown with its base.'
      : 'No likelihood has been typed, so no expected value is shown. Observed = clients ÷ companies that reached the tier, shown with its base.';
  const expected = model ? `Expected audience won: ${num(model.audience)} — ${model.label}${model.audience_unknown ? `, ${plural(model.audience_unknown, 'company', 'companies')} with unknown headcount left out` : ''}. Beside it: approached ${num(R.audience.sum)} · visited ${num(visited.audience.sum)} · came back ${num(returned.audience.sum)}. Expected clients ${model.clients.toFixed(1)}.` : null;
  const topRows = top.map(c => (investor ? [c.name, num(c.employees)]
    : [c.name, num(c.employees), num(c.visit_weeks), num(c.people_identified), [c.stage ? String(c.stage).replace(/_/g, ' ') : null, `first touch ${md(c.first_touch)}`, c.tier ? `tier ${c.tier}` : null].filter(Boolean).join(' · ')]));
  const snapLine = snap ? `Since the ${md(snap.taken_on)} snapshot: approached ${num(snap.rollup.approached)} → ${num(N)} · visited after ${num(snap.rollup.steps.find(s => s.key === 'visited')?.n)} → ${num(visited.n)} · came back ${num(snap.rollup.steps.find(s => s.key === 'returned')?.n)} → ${num(returned.n)}.` : null;
  const gapLine = !investor && body.gaps ? `Funnel gaps: ${Object.entries(body.gaps.counts).map(([k, n]) => `${body.gap_words[k].toLowerCase()} ${num(n)}`).join(' · ')}.` : null;
  const read = [
    ['Approached', 'We emailed, called, met or messaged someone there. The first of those is the first touch; an open, a click or a visit is never one.'],
    ['Employer audience', 'The employees of approached employers whose size we know. Companies with no known size are left out and counted beside the total, never estimated.'],
    ['Partner reach', 'The people a partner’s clients employ. A different kind of number, shown on its own and never added to the audience.'],
    ['Visited after', `The company was on the site on or after our first touch (page views are tracked from ${md(body.visits_since)}). It says the company visited, not that the person we emailed did.`],
    ['Came back', 'Page views in two or more separate weeks after the first touch.'],
    ['Client', 'A signed client. A verbal yes is shown beside the count and never added to it.'],
    ['Likelihood tiers', 'Typed by HomeLover’s owners as assumptions. An observed rate is clients divided by companies that reached the tier, shown with its base.'],
    ['Known limits', [R.partial_history ? `History before ${md(body.since)} is partial for ${plural(R.partial_history.companies, 'company', 'companies')}.` : null, `${body.wording.visitors_review}: no count of distinct visitors is shown.`, R.inbound_before.companies ? `${plural(R.inbound_before.companies, 'company was', 'companies were')} on the site before we reached out; those earlier page views are not counted.` : null].filter(Boolean).join(' ')],
  ];

  const maxSum = Math.max(1, R.audience.sum);
  const h = t => `<div style="font:600 11px ${MONO};letter-spacing:.1em;text-transform:uppercase;color:${DARK.muted};margin-top:26px">${esc(t)}</div>`;
  const p = (t, color = DARK.muted) => `<div style="font:12.5px ${SANS};color:${color};line-height:1.55;margin-top:8px">${esc(t)}</div>`;
  const cells = rows => rows.map(r => r.map((c, i) => (i ? esc(c) : `<span style="font:600 13px ${SANS};color:${DARK.text}">${esc(c)}</span>`)));
  const bar = (f, i) => {
    const w = Math.max(BAR_MIN, Math.round(100 * f.sum / maxSum));
    return `<tr><td style="padding:${i ? 4 : 12}px 0 0">
<div style="font:13px ${SANS};color:${DARK.soft};line-height:1.45"><span style="font:600 22px ${SANS};letter-spacing:-.02em;color:${i ? DARK.text : DARK.accent}">${esc(f.big)}</span> &nbsp;<span style="font-weight:600;color:${DARK.text}">${esc(f.label)}</span> · ${esc(f.line)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:6px"><tr><td width="${w}%" style="height:10px;background:${DARK.accent};font-size:0;line-height:0">&nbsp;</td><td style="height:10px;background:${DARK.surface};font-size:0;line-height:0">&nbsp;</td></tr></table>
${f.drop ? `<div style="font:12px ${SANS};color:${DARK.faint};margin-top:8px">↓ ${esc(f.drop)}</div>` : ''}</td></tr>`;
  };
  const alsoCell = a => `<td width="25%" style="padding:0 4px;vertical-align:top"><div style="background:${DARK.surface};border:1px solid ${DARK.rule};border-radius:10px;padding:10px 12px"><div style="font:600 11.5px ${SANS};color:${DARK.muted}">${esc(a.label)}</div><div style="font:600 20px ${SANS};color:${DARK.text};margin-top:2px">${esc(num(a.n))} <span style="font:12px ${SANS};color:${DARK.muted}">of ${esc(num(N))}</span></div><div style="font:11.5px ${SANS};color:${DARK.muted};line-height:1.35;min-height:16px">${esc(a.line)}</div></div></td>`;
  const html = darkShell({
    eyebrow: investor ? 'HomeLover · Investor version' : 'HomeLover · Internal version',
    title, sub: esc(sub),
    body: `${h('The funnel')}
${p('Bar length = employees at those companies.')}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${flow.map(bar).join('\n')}</table>
${estLine ? `<div style="font:12.5px ${SANS};color:#F2B544;line-height:1.55;margin-top:8px">${esc(estLine)}</div>` : ''}
${h(`Also happened, on the same ${num(N)} (not sub-steps)`)}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;margin:10px -4px 0"><tr>${also.map(alsoCell).join('')}</tr></table>
${h('Partner reach (channel)')}
${p(`A separate line, never added to the employer audience.${reach.unknown ? ` ${num(reach.unknown)} of ${plural(reach.companies, 'partner')} have no reach figure.` : ''}`)}
${p(partnerHead, DARK.text)}${p(partnerSteps)}${snapLine ? p(snapLine) : ''}
${h('By month of first touch')}
${dataTable(['Month', 'Appr.', 'Audience', 'Visited', 'Back', 'Ident.', 'Replied', 'Mtg', 'Client'], [15, 9, 26, 9, 8, 8, 9, 7, 9], cells(monthRows))}
${consRows.length ? `${h('By vertical')}
${dataTable(['Vertical', 'Appr.', 'Audience / reach', 'Visited', 'Back', 'Mtg', 'Client'], [30, 9, 29, 9, 8, 7, 8], cells(consRows))}` : ''}
${h('Likelihood tiers · typed and observed, never mixed')}
${tierRows.length ? dataTable(['Tier', 'Companies now', 'Typed by the owners', 'Observed · clients of reached'], [30, 18, 24, 28], cells(tierRows)) : ''}
${p(tierNote)}${expected ? p(expected, DARK.soft) : ''}
${h(`${top.length === TOP_RETURNED ? 'Ten largest' : 'Largest'} audiences that came back${top.length && top.length < TOP_RETURNED ? ` (${top.length})` : ''}`)}
${top.length ? dataTable(investor ? ['Company', 'Employees'] : ['Company', 'Employees', ACTIVE_WEEKS_HEAD, 'Identified', 'Where it stands'], investor ? [70, 30] : [28, 16, 10, 14, 32], cells(topRows)) : p('No approached employer with a known headcount has come back yet.')}
${gapLine ? `${h('Gaps')}${p(gapLine)}` : ''}
<div style="border-top:1px solid ${DARK.rule};margin-top:26px;padding-top:16px">
<div style="font:600 12px ${SANS};color:${DARK.text}">How to read this</div>
${read.map(([k, v]) => `<div style="font:12.5px ${SANS};color:${DARK.muted};line-height:1.55;margin-top:8px"><span style="font-weight:600;color:${DARK.soft}">${esc(k)}</span> · ${esc(v)}</div>`).join('')}
${investor ? `<div style="font:12px ${SANS};color:${DARK.faint};margin-top:14px">Company names only. No people, stages or scores. Prospector · HomeLover</div>`
    : `<div style="font:13px ${SANS};margin-top:12px">${dlink(FUNNEL_URL, 'Open the Funnel →', true)}</div>
<div style="font:12px ${SANS};color:${DARK.faint};margin-top:14px">Sent by Prospector to the HomeLover team · ${dlink(SETTINGS_URL, 'manage recipients')} · Sales › Settings › Team emails</div>`}
</div>`,
  });

  const line = (cols, widths) => cols.map((c, i) => (i < cols.length - 1 ? String(c).padEnd(widths[i]) : c)).join(' ').trimEnd();
  const text = [
    title, sub, '',
    'THE FUNNEL', ...flow.flatMap(f => [`${f.big}  ${f.label} · ${f.line}`, ...(f.drop ? [`   ↓ ${f.drop}`] : [])]), ...(estLine ? [estLine] : []), '',
    `ALSO HAPPENED, ON THE SAME ${num(N)} (NOT SUB-STEPS)`, ...also.map(a => `${a.label}: ${num(a.n)} of ${num(N)}${a.line ? ` · ${a.line}` : ''}`), '',
    'PARTNER REACH (CHANNEL)', `A separate line, never added to the employer audience. ${partnerHead}.`, partnerSteps, ...(snapLine ? [snapLine] : []), '',
    'BY MONTH OF FIRST TOUCH', line(['Month', 'Appr.', 'Audience', 'Visited', 'Back', 'Ident.', 'Replied', 'Mtg', 'Client'], [10, 6, 30, 8, 5, 7, 8, 4]), ...monthRows.map(r => line(r, [10, 6, 30, 8, 5, 7, 8, 4])), '',
    ...(consRows.length ? ['BY VERTICAL', line(['Vertical', 'Appr.', 'Audience / reach', 'Visited', 'Back', 'Mtg', 'Client'], [38, 6, 50, 8, 5, 4]), ...consRows.map(r => line(r, [38, 6, 50, 8, 5, 4])), ''] : []),
    'LIKELIHOOD TIERS · TYPED AND OBSERVED, NEVER MIXED', ...tierRows.map(r => `${r[0]}: ${r[1]} companies now · ${r[2]} · observed ${r[3]}`), tierNote, ...(expected ? [expected] : []), '',
    'LARGEST AUDIENCES THAT CAME BACK', ...(top.length ? topRows.map(r => (investor ? `${r[0]} · ${r[1]} employees` : `${r[0]} · ${r[1]} employees · ${activeWeeksWord(r[2])} · ${identifiedPeople(r[3])} · ${r[4]}`)) : ['None yet.']), '',
    ...(gapLine ? [gapLine, ''] : []),
    'HOW TO READ THIS', ...read.map(([k, v]) => `- ${k}: ${v}`), '',
    investor ? 'Company names only. No people, stages or scores. Prospector · HomeLover' : `Open the Funnel: ${FUNNEL_URL}\n\n—\nSent by Prospector to the HomeLover team · manage recipients in Sales › Settings › Team emails`,
  ].join('\n');
  return { subject, html, text, version, top: top.length, tiers: tierRows.length };
}
