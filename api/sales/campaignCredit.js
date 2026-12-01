import { accountFunnel } from './accountFunnel.js';
import { companyJoin } from './funnelMath.js';
import { touchIndex } from './touches.js';
import { laDateString } from './laDate.js';
import { addDays } from './goalsShared.js';
import { STAGE_ORDER } from './pipelineStages.js';

// campaign-tracking-v1 Stage 2b.2 (A-2) - CREDIT. A meeting, an opportunity or a signing belongs to ONE place:
//   the campaign whose delivered email to that company is the last one inside the window before the outcome's day;
//   else "Outlook · <owner>" when the only mail of ours in that window was Outlook mail (computed, never stored);
//   else the company's engine (visitor · partner · referral …, or none).
// An outcome with no day (a stage with no dated meeting, a client with no signed date) cannot be placed in a window: it
// goes to the engine and says "undated". Pure over the funnel's row set; nothing here is written.
//   meeting      the funnel's Meeting step; its day = the earliest dated meeting evidence
//   opportunity  an employer standing at Proposal / pilot, Verbal or Contract; its day = its latest stage move
//   signed       the funnel's Client step (signed or launched); its day = signed_date
export const DEFAULT_ATTRIBUTION_DAYS = 30;
export const ATTRIBUTION_RANGE = [1, 365];
export const OUTCOMES = ['meetings', 'opportunities', 'signed'];
export const OPPORTUNITY_STAGES = STAGE_ORDER.slice(STAGE_ORDER.indexOf('proposal_pilot'), STAGE_ORDER.indexOf('launched'));
const laDay = iso => (iso ? laDateString(new Date(iso)) : null);
const zero = () => Object.fromEntries(OUTCOMES.map(k => [k, 0]));

export function creditOf(rows, { windowDays = DEFAULT_ATTRIBUTION_DAYS } = {}) {
  const { companyOf, keyOf } = companyJoin(rows);
  const sends = new Map(), seen = new Set();
  const send = (id, d, day) => { if (seen.has(id) || !day) return; seen.add(id); const c = companyOf(d); if (!c) return; const key = keyOf(c); if (!sends.has(key)) sends.set(key, []); sends.get(key).push({ day, sequence: d.sequence_id || null }); };
  for (const d of rows.delivered || []) send(d.apollo_message_id, d, d.delivered_day || laDay(d.delivered_at));
  for (const m of rows.messages || []) if (m.delivered_at) send(m.apollo_message_id, { account_id: null, contact_id: m.contact_id, sequence_id: m.sequence_id }, laDay(m.delivered_at));
  const outlook = new Map();
  for (const [key, entry] of touchIndex(rows)) { const mine = entry.ours.filter(t => t.kind === 'email' && t.what === 'Outlook').map(t => ({ day: laDay(t.at), by: t.by || null })); if (mine.length) outlook.set(key, mine); }
  const moved = new Map();
  for (const e of rows.oppEvents || []) if (!moved.has(e.opportunity_id) || e.changed_at > moved.get(e.opportunity_id)) moved.set(e.opportunity_id, e.changed_at);
  const oppById = new Map((rows.opportunities || []).map(o => [o.id, o]));

  const by_sequence = new Map(), by_outlook = new Map(), by_engine = {}, list = [];
  const slot = (map, key) => { if (!map.has(key)) map.set(key, zero()); return map.get(key); };
  const place = (c, outcome, day) => {
    const mail = c.aliases.flatMap(a => sends.get(a) || []), mine = c.aliases.flatMap(a => outlook.get(a) || []);
    const from = day ? addDays(day, -windowDays) : null, inside = t => t.day >= from && t.day <= day;
    const last = l => l.filter(inside).sort((a, b) => a.day.localeCompare(b.day)).pop() || null;
    const campaign = day ? last(mail.filter(t => t.sequence)) : null, own = day && !campaign ? last(mine) : null;
    const to = campaign ? { to: 'campaign', sequence: campaign.sequence, touch_day: campaign.day } : own ? { to: 'outlook', owner_user_id: own.by, touch_day: own.day } : { to: 'engine', engine: c.engine || 'none', undated: !day };
    if (to.to === 'campaign') slot(by_sequence, to.sequence)[outcome] += 1;
    else if (to.to === 'outlook') slot(by_outlook, to.owner_user_id || 'unmapped')[outcome] += 1;
    else { by_engine[to.engine] = by_engine[to.engine] || zero(); by_engine[to.engine][outcome] += 1; }
    list.push({ company: { key: c.key, type: c.type, id: c.id, name: c.name }, outcome, day, ...to });
  };
  const companies = accountFunnel(rows);
  // An Outlook-only company: our Outlook mail reached it and no campaign email ever did.
  const outlookOnly = new Map();
  for (const c of companies) {
    const employer = c.aliases.filter(a => a.startsWith('employer:')).map(a => oppById.get(a.slice(9))).find(Boolean) || null;
    if (c.meeting) place(c, 'meetings', (c.evidence.meeting || []).map(e => e.day).filter(Boolean).sort()[0] || null);
    if (employer && OPPORTUNITY_STAGES.includes(employer.stage)) place(c, 'opportunities', laDay(moved.get(employer.id)));
    if (c.client) place(c, 'signed', employer?.signed_date ? String(employer.signed_date).slice(0, 10) : null);
    const mine = c.aliases.flatMap(a => outlook.get(a) || []);
    if (mine.length && !c.aliases.some(a => (sends.get(a) || []).some(t => t.sequence))) for (const by of new Set(mine.map(t => t.by || 'unmapped'))) outlookOnly.set(by, (outlookOnly.get(by) || 0) + 1);
  }
  const owners = [...new Set([...by_outlook.keys(), ...outlookOnly.keys()])];
  return {
    window_days: windowDays, by_sequence, by_engine, list,
    outlook: owners.map(owner => ({ owner_user_id: owner === 'unmapped' ? null : owner, companies: outlookOnly.get(owner) || 0, ...(by_outlook.get(owner) || zero()) })),
    totals: Object.fromEntries(OUTCOMES.map(k => [k, list.filter(r => r.outcome === k).length])),
    undated: list.filter(r => r.undated).length,
  };
}
export const creditFor = (credit, sequence) => credit.by_sequence.get(sequence) || zero();
