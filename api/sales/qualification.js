import { LENDING_WORDS } from '../../src/constants/verticals.js';
import { cleanText } from './scrubText.js';
import { activeWeeks, identifiedPeople, ACTIVE_WEEKS_HEAD, IDENTIFIED_HEAD } from '../../src/utils/visitorMetrics.js';

// qualification-score-v1 D1 - the Dec 2 framework (Jack + Seif) as one pure function: a gate, then 0-7 points, then a
// tier A Hot · B Qualified · C Watch · NQ with a reason, plus the "always-on" flag. No model, no Apollo, no database.
// Rules live in sales_settings.qualification_rules (20261214); NULL = DEFAULT_RULES, which equal the migration's seed
// plus the two keys rulings 1410 #1 added after it ran (excluded_industries, partner_track_words) - the seeded row has
// neither, so mergeRules keeps these defaults until a row names its own.
export const DEFAULT_RULES = {
  version: 1,
  tracking_start: '2026-10-16',
  gate: {
    country: 'United States',
    min_employees: 500,
    excluded_verticals: ['real_estate', 'brokers_consultants', 'peo_platforms'],
    excluded_name_words: LENDING_WORDS,
    partner_track_words: ['home loan', 'realty', 'realtor', 'real estate'],
    excluded_industries: ['Real Estate', 'Commercial Real Estate'],
    // Read only when the company has no Apollo industry string (a visit with no record): the visit's primary NAICS.
    // 531 = lessors, agents and managers of real estate; 532 (car / equipment rental) stays an employer.
    excluded_naics: ['531'],
    upside_teams: ['upside', 'both'],
  },
  points: {
    size: { mid: 1, large: 2, large_over: 10000 },
    repeat: { 1: 1, 2: 2, 3: 3 },
    people: { min: 2, points: 1, window_days: 90 },
    decider: 1,
  },
  tiers: { A: 6, B: 4, C: 2 },
  low_points: 'NQ',
  decider: {
    exclude: ['assistant', 'executive assistant', 'ea', 'coordinator', 'admin', 'administrator', 'intern'],
    senior: ['chief', 'cxo', 'vp', 'vice president', 'head', 'director', 'svp', 'evp', 'president'],
    family: ['hr', 'human resources', 'benefits', 'people', 'talent', 'total rewards', 'chro', 'chief people officer',
      'finance', 'financial', 'cfo', 'strategy', 'corporate development', 'chief strategy officer'],
  },
  always_on: { pull_within_days: 7 },
};
export const TIERS = ['A', 'B', 'C', 'NQ'];
export const TIER_WORD = { A: 'A · Hot', B: 'B · Qualified', C: 'C · Watch', NQ: 'NQ' };
export const REASONS = ['non_us', 'partner_kind', 'upside', 'under_500', 'size_unknown', 'country_unknown', 'low_intent'];
export const REASON_WORD = {
  non_us: 'HQ outside the US', partner_kind: 'Partner track (broker, PEO / HR platform, real estate, lending)', upside: 'Upside-owned or joint',
  under_500: 'Under 500 employees', size_unknown: 'Size unknown', country_unknown: 'HQ country unknown', low_intent: '0–1 points',
};
const DAY = 864e5;
const industryKey = s => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);

export function mergeRules(row) {
  if (!isObj(row)) return DEFAULT_RULES;
  const out = { ...DEFAULT_RULES, ...row };
  for (const k of Object.keys(DEFAULT_RULES)) if (isObj(DEFAULT_RULES[k])) out[k] = { ...DEFAULT_RULES[k], ...(isObj(row[k]) ? row[k] : {}) };
  out.points = { ...out.points, size: { ...DEFAULT_RULES.points.size, ...(isObj(out.points.size) ? out.points.size : {}) }, people: { ...DEFAULT_RULES.points.people, ...(isObj(out.points.people) ? out.points.people : {}) } };
  return out;
}

// "cxo" stands for any C-level abbreviation (CFO, CHRO, CPO, COO); every other word is matched whole.
const wordsRe = (words, { cxo = false } = {}) => {
  const parts = (words || []).filter(w => typeof w === 'string' && w.trim()).map(w => (cxo && w === 'cxo' ? 'c[a-z]{1,2}o' : w.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')));
  return parts.length ? new RegExp(`\\b(${parts.join('|')})s?\\b`, 'i') : null;
};
export function deciderTest(rules = DEFAULT_RULES) {
  const ex = wordsRe(rules.decider.exclude), senior = wordsRe(rules.decider.senior, { cxo: true }), family = wordsRe(rules.decider.family);
  return title => { const t = String(title || ''); return !!t && !(ex && ex.test(t)) && !!senior?.test(t) && !!family?.test(t); };
}

export const isUS = (country, want = DEFAULT_RULES.gate.country) => {
  const c = String(country || '').trim().toLowerCase().replace(/\./g, '');
  return c === String(want).toLowerCase() || ['us', 'usa', 'united states of america'].includes(c);
};

// Apollo's weekly buckets are 7 days from an anchor that moves with each pull's date, so the same visit week shows up
// under several start dates across pull rows. A visited bucket counts as a new week only when it starts 7+ days after
// the last week counted; buckets that end before tracking began are left out.
export function visitWeeks(rows, trackingStart = DEFAULT_RULES.tracking_start) {
  const from = Date.parse(`${trackingStart}T00:00:00Z`);
  const starts = [...new Set((rows || []).flatMap(r => (Array.isArray(r.weekly) ? r.weekly : []).filter(w => Number(w.count) > 0).map(w => w.week_start)))]
    .map(d => Date.parse(`${d}T00:00:00Z`)).filter(t => Number.isFinite(t) && t + 6 * DAY >= from).sort((a, b) => a - b);
  let n = 0, last = -Infinity;
  for (const t of starts) if (t - last >= 7 * DAY) { n++; last = t; }
  return n;
}

// Always-on: the newest pull is recent and every one of its buckets since tracking began had a visit.
export function isAlwaysOn(rows, rules = DEFAULT_RULES, now = Date.now()) {
  const latest = [...(rows || [])].sort((a, b) => String(b.pulled_on).localeCompare(String(a.pulled_on)))[0];
  if (!latest || now - Date.parse(`${latest.pulled_on}T12:00:00Z`) > rules.always_on.pull_within_days * DAY) return false;
  const from = Date.parse(`${rules.tracking_start}T00:00:00Z`);
  const grid = (latest.weekly || []).filter(w => Date.parse(`${w.week_start}T00:00:00Z`) + 6 * DAY >= from);
  return grid.length > 0 && grid.every(w => Number(w.count) > 0);
}

// inputs: { name, kind ('employer'|'partner'|'other'|null), vertical, industry (the record's Apollo industry), naics (the newest visit's primary code), owner_team, employees (the record's), size_band
// ('500_10k'|'10k_plus'|null, from the pull's US-filtered searches), hq_country, place_known (the pull that wrote
// hq_country also ran the band searches, so no band there = under 500), visits: web_visits rows { weekly, pulled_on },
// people: [{ title, created_at }] }.
export function qualify(inp, rules = DEFAULT_RULES, { now = Date.now() } = {}) {
  const g = rules.gate, p = rules.points;
  const employees = Number.isFinite(inp.employees) ? inp.employees : null;
  const band = inp.size_band === '500_10k' || inp.size_band === '10k_plus' ? inp.size_band : null;
  const country = inp.hq_country ? (isUS(inp.hq_country, g.country) ? 'us' : 'other') : band ? 'us' : null;
  const cutoff = now - p.people.window_days * DAY;
  const people = (inp.people || []).filter(x => !x.created_at || Date.parse(x.created_at) >= cutoff);
  const isDecider = deciderTest(rules);
  const deciders = people.filter(x => isDecider(x.title)).map(x => cleanText(String(x.title), 160));
  const weeks = visitWeeks(inp.visits, rules.tracking_start);
  const sizePts = employees != null ? (employees > p.size.large_over ? p.size.large : employees >= g.min_employees ? p.size.mid : 0)
    : band === '10k_plus' ? p.size.large : band === '500_10k' ? p.size.mid : 0;
  const parts = {
    size: { points: sizePts, employees, band },
    repeat: { points: Number(p.repeat[Math.min(weeks, 3)] || 0), weeks },
    people: { points: people.length >= p.people.min ? p.people.points : 0, count: people.length },
    decider: { points: deciders.length ? p.decider : 0, titles: deciders },
  };
  const points = Math.min(7, parts.size.points + parts.repeat.points + parts.people.points + parts.decider.points);
  const excludedName = wordsRe([...(g.excluded_name_words || []), ...(g.partner_track_words || [])]);
  const industry = industryKey(inp.industry);
  // Any one sends a company to the partner track; a stored employer vertical never overrides it (rulings 1410 #1). An
  // Insurance industry alone is not on the list: an insurer is an employer unless its record is a partner (#2).
  const partnerTrack = inp.kind === 'partner' || (g.excluded_verticals || []).includes(inp.vertical)
    || (excludedName && excludedName.test(inp.name || ''))
    || (industry ? (g.excluded_industries || []).some(x => industryKey(x) === industry) : (g.excluded_naics || []).some(x => String(inp.naics || '').startsWith(x)));
  let reason = null;
  if (country === 'other') reason = 'non_us';
  else if (partnerTrack) reason = 'partner_kind';
  else if ((g.upside_teams || []).includes(inp.owner_team)) reason = 'upside';
  else if (employees != null ? employees < g.min_employees : !band && inp.place_known && country === 'us') reason = 'under_500';
  else if (employees == null && !band) reason = 'size_unknown';
  else if (!country) reason = 'country_unknown';
  const tier = reason ? 'NQ' : points >= rules.tiers.A ? 'A' : points >= rules.tiers.B ? 'B' : points >= rules.tiers.C ? 'C' : rules.low_points === 'C' ? 'C' : 'NQ';
  if (!reason && tier === 'NQ') reason = 'low_intent';
  const always_on = isAlwaysOn(inp.visits, rules, now) && !deciders.length;
  const why = reason && reason !== 'low_intent' ? REASON_WORD[reason]
    : `size ${parts.size.points} · ${activeWeeks(weeks)} ${parts.repeat.points} · ${identifiedPeople(people.length)} ${parts.people.points} · decider ${parts.decider.points} = ${points}`;
  return { tier, points, parts, gate: { ok: !reason || reason === 'low_intent', reason }, always_on, why };
}

// The tier table Seif reads: companies + real lives per tier (a band is never lives), NQ by reason, always-on.
export function qualSummary(items) {
  const tiers = Object.fromEntries(TIERS.map(t => [t, { companies: 0, lives: 0, known: 0 }]));
  const reasons = Object.fromEntries(REASONS.map(r => [r, 0]));
  let alwaysOn = 0;
  for (const it of items) {
    const t = tiers[it.tier]; if (!t) continue;
    t.companies++;
    if (Number.isFinite(it.employees)) { t.lives += it.employees; t.known++; }
    if (it.tier === 'NQ' && it.reason) reasons[it.reason] = (reasons[it.reason] || 0) + 1;
    if (it.always_on) alwaysOn++;
  }
  const qualified = { companies: tiers.A.companies + tiers.B.companies, lives: tiers.A.lives + tiers.B.lives, known: tiers.A.known + tiers.B.known };
  return { tiers, nq_reasons: reasons, qualified, always_on: alwaysOn, companies: items.length };
}

export const QUAL_CSV_COLUMNS = ['Company', 'Tier', 'Points', 'Size', 'Repeat', 'Identified (points)', 'Decider', 'Gate reason', 'Always-on', 'Employees', 'Size band', ACTIVE_WEEKS_HEAD, IDENTIFIED_HEAD, 'Decider titles'];
const cell = v => { const s = cleanText(String(v ?? ''), 300).replace(/"/g, '""'); return /[",\n]/.test(s) ? `"${s}"` : s; };
// Titles only: no person's name, address or number is in a row by construction.
export function qualCsv(items) {
  const order = t => TIERS.indexOf(t);
  const rows = [...items].sort((a, b) => order(a.tier) - order(b.tier) || b.points - a.points || String(a.name).localeCompare(String(b.name)));
  const line = it => [it.name, TIER_WORD[it.tier] || it.tier, it.points, it.parts?.size?.points ?? 0, it.parts?.repeat?.points ?? 0, it.parts?.people?.points ?? 0, it.parts?.decider?.points ?? 0,
    it.reason ? REASON_WORD[it.reason] || it.reason : '', it.always_on ? 'yes' : '', it.parts?.size?.employees ?? '', it.parts?.size?.band || '', it.parts?.repeat?.weeks ?? 0,
    it.parts?.people?.count ?? 0, (it.parts?.decider?.titles || []).join('; ')].map(cell).join(',');
  return [QUAL_CSV_COLUMNS.join(','), ...rows.map(line)].join('\n') + '\n';
}
