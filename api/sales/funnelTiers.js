import { STAGE_ORDER, compareStages } from './pipelineStages.js';

// audience-funnel-v1 T3 - the likelihood tiers. A tier is a name, a rule over the account funnel's fields and a
// likelihood the OWNER types; nothing here holds a likelihood of its own. Three numbers never share a label:
//   typed     - likelihood_pct as the owner typed it (null until then)
//   observed  - clients ÷ companies whose funnel matches the tier's rule, always printed with its base; under
//               MIN_OBSERVED_BASE companies it is shown and marked too few to rely on (REVISABLE, Seif's call)
//   model     - Σ typed likelihood over the companies standing in the tier (expected clients) and × their employees
//               (expected audience); present only when a likelihood is typed.
// A company stands in ONE tier: the enabled tier with the highest sort whose rule it matches. Ruling Q5: a rule that
// reads distinct_visitors is kept and never enabled until AUDIT visitor-counts-reconcile rules.
export const MIN_OBSERVED_BASE = 20;
export const TIER_NAME_MAX = 60, TIER_NOTE_MAX = 300, RULE_MAX_TERMS = 6;
export const MODEL_LABEL = 'model (typed tiers)', OBSERVED_LABEL = 'observed', TYPED_LABEL = 'typed';
export const VISITORS_PENDING = 'Distinct-visitor rules are off until the visitor counts are reconciled';
export const RULE_FIELDS = {
  visited_after_touch: 'flag', returned: 'flag', replied: 'flag', meeting: 'flag', client: 'flag',
  visit_weeks: 'count', visit_days: 'count', people_identified: 'count', distinct_visitors: 'count', stage: 'stage',
};
export const PENDING_FIELDS = ['distinct_visitors'];
const term = (field, op, value) => ({ field, op, value });
// Rule shapes offered in Settings when a workspace has no tiers. Names and predicates only - no likelihood.
export const SUGGESTED_TIERS = [
  { tier: 'Approached only', rule: { all: [] } },
  { tier: 'Visited once', rule: { all: [term('visited_after_touch', 'is', true)] } },
  { tier: 'Visited in 2+ weeks', rule: { all: [term('visit_weeks', 'gte', 2)] } },
  { tier: '3+ distinct visitors', rule: { all: [term('distinct_visitors', 'gte', 3)] } },
  { tier: 'Replied', rule: { all: [term('replied', 'is', true)] } },
  { tier: 'Meeting', rule: { all: [term('meeting', 'is', true)] } },
  { tier: 'Pilot', rule: { all: [term('stage', 'gte', 'proposal_pilot')] } },
].map((t, i) => ({ ...t, sort: i + 1, likelihood_pct: null, enabled: !usesPending(t.rule) }));

export function usesPending(rule) { return (rule?.all || []).some(t => PENDING_FIELDS.includes(t.field)); }

// -> { rule } (normalised) | { error }
export function validateRule(rule) {
  if (!rule || typeof rule !== 'object' || !Array.isArray(rule.all)) return { error: 'rule must be { all: [{ field, op, value }] }' };
  if (rule.all.length > RULE_MAX_TERMS) return { error: `a rule holds at most ${RULE_MAX_TERMS} conditions` };
  const all = [];
  for (const t of rule.all) {
    const kind = RULE_FIELDS[t?.field];
    if (!kind) return { error: `field must be one of ${Object.keys(RULE_FIELDS).join(', ')}` };
    if (kind === 'flag') { if (t.op !== 'is' || typeof t.value !== 'boolean') return { error: `${t.field} takes op "is" with true or false` }; }
    else if (kind === 'count') { if (t.op !== 'gte' || !Number.isInteger(t.value) || t.value < 0) return { error: `${t.field} takes op "gte" with a whole number` }; }
    else if (t.op !== 'gte' || !STAGE_ORDER.includes(t.value)) return { error: `stage takes op "gte" with one of ${STAGE_ORDER.join(', ')}` };
    all.push(term(t.field, t.op, t.value));
  }
  return { rule: { all } };
}

export function matchesRule(company, rule) {
  return (rule?.all || []).every(t => {
    const kind = RULE_FIELDS[t.field], v = company[t.field];
    if (kind === 'flag') return !!v === t.value;
    if (kind === 'count') return v != null && v >= t.value;
    return ['same', 'forward'].includes(compareStages(t.value, v));
  });
}

const live = tiers => tiers.filter(t => t.enabled && !usesPending(t.rule)).sort((a, b) => b.sort - a.sort || String(a.tier).localeCompare(String(b.tier)));
export function tierOf(company, tiers) { return live(tiers).find(t => matchesRule(company, t.rule)) || null; }

// -> { rows: [...], model: { clients, audience, audience_unknown, label } | null }
export function tierTable(companies, tiers) {
  const standing = new Map(companies.map(c => [c.key, tierOf(c, tiers)?.id ?? null]));
  const rows = [...tiers].sort((a, b) => a.sort - b.sort || String(a.tier).localeCompare(String(b.tier))).map(t => {
    const pending = usesPending(t.rule), on = t.enabled && !pending;
    const reached = on ? companies.filter(c => matchesRule(c, t.rule)) : [];
    const mine = companies.filter(c => standing.get(c.key) === t.id);
    const typed = t.likelihood_pct == null ? null : Number(t.likelihood_pct);
    const share = typed == null ? null : typed / 100;
    return {
      id: t.id, tier: t.tier, rule: t.rule, sort: t.sort, note: t.note || null, enabled: on, pending: pending ? VISITORS_PENDING : null,
      companies: mine.length,
      typed: { likelihood_pct: typed, label: TYPED_LABEL, set_by: t.set_by || null, set_at: t.set_at || null },
      observed: on ? { clients: reached.filter(c => c.client).length, base: reached.length, too_few: reached.length < MIN_OBSERVED_BASE, label: OBSERVED_LABEL } : null,
      model: share == null || !on ? null : {
        clients: share * mine.length, audience: share * mine.filter(c => c.type !== 'partner').reduce((s, c) => s + (c.employees || 0), 0),
        audience_unknown: mine.filter(c => c.type !== 'partner' && !c.employees).length, label: MODEL_LABEL,
      },
    };
  });
  const modelled = rows.filter(r => r.model);
  return {
    rows, untiered: companies.filter(c => standing.get(c.key) == null).length,
    model: modelled.length ? { clients: modelled.reduce((s, r) => s + r.model.clients, 0), audience: modelled.reduce((s, r) => s + r.model.audience, 0), audience_unknown: modelled.reduce((s, r) => s + r.model.audience_unknown, 0), tiers_typed: modelled.length, label: MODEL_LABEL } : null,
  };
}
