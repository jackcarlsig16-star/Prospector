import { selectAllPages } from '../lib/selectAllPages.js';
import { CODE_VERTICALS } from '../../src/constants/verticals.js';
import { qualify, mergeRules, qualSummary } from './qualification.js';
import { SETTINGS_KEY, mergeSettings, trackingStart, activeWeeks } from '../../src/utils/visitorMetrics.js';
import { mergeConfigV2, grade } from './qualificationV2.js';
import { laDateString } from './laDate.js';

// qualification-score-v1 D5 - the qualification pass inside the scores recompute. A record is scored when it has a
// visit row; every visiting company with no record is scored from its visit rows alone into sales_visit_qualifications
// (keyed by company_key), so the tier counts cover every visiting company. One company counts once in the summary.
// qualification-score-v2 Stage 2: the version comes from sales_settings.qualification_version (NULL = v2). v2 grades
// by title from the people history (qualificationV2.grade) and writes the same columns: qual_points = score_v2,
// qual_reason = the track reason in words, qual_always_on = the review flag. qual_parts keeps v1's four keys (size,
// repeat, people, decider) so no reader changes, plus gate_reason - the code v1 kept in qual_reason.
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const NULL_COLS = { qual_tier: null, qual_points: null, qual_parts: null, qual_reason: null, qual_always_on: null, qual_computed_at: null };

function placeOf(rows) {
  const byNew = [...rows].sort((a, b) => String(b.pulled_on).localeCompare(String(a.pulled_on)));
  const placed = byNew.find(r => r.hq_country);
  return { hq_country: placed?.hq_country || null, size_band: byNew.find(r => r.size_band)?.size_band || null, place_known: !!placed, naics: byNew.find(r => r.naics_codes?.length)?.naics_codes[0] || null, domain: byNew.find(r => r.domain)?.domain || null };
}

export const QUAL_VERSIONS = ['v1', 'v2'];
export const versionOf = settings => (QUAL_VERSIONS.includes(settings?.qualification_version) ? settings.qualification_version : 'v2');
// The gate reason as a code, whichever version wrote the row.
export const reasonCode = (parts, reason) => (parts?.version === 'v2' ? parts.gate_reason ?? null : reason ?? null);
const DAY = 864e5;
const RUN_COLS = 'company_key, run_at, version, tier, flags, score_v2, intent_level';
const sameRun = (a, b) => a.version === b.version && a.tier === b.tier && a.score_v2 === b.score_v2 && a.intent_level === b.intent_level && !!a.flags?.review === !!b.flags?.review && !!a.flags?.partner_track === !!b.flags?.partner_track;

export function qualifyBook({ inputs, visits, settings, history = [], version = versionOf(settings), verticals: { nameVertical } = CODE_VERTICALS, now = Date.now() }) {
  const rules = mergeRules(settings?.qualification_rules), config = mergeConfigV2(settings?.qualification_rules);
  const stamp = new Date(now).toISOString(), today = laDateString(new Date(now));
  const tracked = trackingStart(visits, mergeSettings(settings?.visitor_filters?.[SETTINGS_KEY]));
  const windowStart = new Date(now - config.window_days * DAY).toISOString().slice(0, 10);
  const rowsByKey = new Map(), peopleByKey = new Map();
  for (const v of visits) { if (!rowsByKey.has(v.company_key)) rowsByKey.set(v.company_key, []); rowsByKey.get(v.company_key).push(v); }
  for (const p of history) { if (!peopleByKey.has(p.company_key)) peopleByKey.set(p.company_key, []); peopleByKey.get(p.company_key).push(p); }
  // -> one shape for both versions: the columns' values, the item the summary reads, the run row.
  const score = (c, rows, key) => {
    if (version === 'v1') {
      const q = qualify({ ...c, visits: rows }, rules, { now, start: tracked });
      return { tier: q.tier, points: q.points, parts: { ...q.parts, why: q.why, company_key: key }, reason: q.gate.reason, column_reason: q.gate.reason, always_on: q.always_on,
        run: { tier: q.tier, flags: { review: q.always_on, partner_track: q.gate.reason === 'partner_kind' }, score_v2: null, intent_level: null, parts: q.parts, reasons: [q.why] } };
    }
    const g = grade({ ...c, company_key: key, active_weeks: activeWeeks(rows, tracked > windowStart ? tracked : windowStart), as_of: today }, peopleByKey.get(key) || [], config);
    const parts = {
      size: { points: g.fit_pts, employees: g.employees, band: g.size_band }, repeat: { points: g.points.weeks, weeks: g.active_weeks },
      people: { points: g.points.people, count: g.people }, decider: { points: g.points.role, titles: g.buyer_titles },
      why: g.track_reason, company_key: key, version: g.version, gate_reason: g.gate_reason, cannot_place: g.cannot_place, flags: g.flags, intent_level: g.intent_level,
      buyer_titles: g.buyer_titles, influencer_titles: g.influencer_titles, fit_pts: g.fit_pts, intent_pts: g.intent_pts, override_note: g.override_note,
    };
    return { tier: g.tier, points: g.score_v2, parts, reason: g.gate_reason, column_reason: g.track_reason, always_on: g.flags.review,
      run: { tier: g.tier, flags: g.flags, score_v2: g.score_v2, intent_level: g.intent_level, parts, reasons: [g.track_reason, g.override_note].filter(Boolean) } };
  };
  const columnsOf = q => ({ qual_tier: q.tier, qual_points: q.points, qual_parts: q.parts, qual_reason: q.column_reason, qual_always_on: q.always_on, qual_computed_at: stamp });
  const itemOf = (key, name, q, employees) => ({ key, name, tier: q.tier, points: q.points, parts: q.parts, reason: q.reason, always_on: q.always_on, employees, run: q.run });
  const byInput = new Map(), items = new Map(), claimed = new Set();
  for (const i of inputs) {
    const key = i.visit?.company_key;
    if (!key || !rowsByKey.has(key)) continue;
    const rows = rowsByKey.get(key);
    const q = score({ name: i.name, kind: i.kind, vertical: i.vertical || nameVertical(i.name, i.kind), industry: i.industry, owner_team: i.owner_team, employees: i.employees, people: i.people, ...placeOf(rows) }, rows, key);
    byInput.set(`${i.type}:${i.id}`, q);
    claimed.add(key);
    if (!i.duplicate_of && !items.has(key)) items.set(key, itemOf(key, i.name, q, i.employees));
  }
  const siblings = [];
  for (const [key, rows] of rowsByKey) {
    if (claimed.has(key)) continue;
    const name = [...rows].sort((a, b) => String(b.pulled_on).localeCompare(String(a.pulled_on)))[0].company_name;
    const q = score({ name, kind: null, vertical: nameVertical(name), owner_team: null, employees: null, people: [], ...placeOf(rows) }, rows, key);
    items.set(key, itemOf(key, name, q, null));
    siblings.push({ company_key: key, company_name: name, ...columnsOf(q), archived_at: null });
  }
  return {
    rules, version,
    items: [...items.values()],
    summary: qualSummary([...items.values()]),
    columns(i) {
      const q = byInput.get(`${i.type}:${i.id}`);
      return q ? columnsOf(q) : NULL_COLS;
    },
    // Upsert the no-record companies; a company that now has a record keeps its sibling row, archived (never deleted).
    async writeSiblings(supabase, businessId) {
      const rows = siblings.map(r => ({ business_id: businessId, ...r }));
      for (let n = 0; n < rows.length; n += 200) must(await supabase.from('sales_visit_qualifications').upsert(rows.slice(n, n + 200), { onConflict: 'business_id,company_key' }).select('company_key'));
      const live = new Set(siblings.map(r => r.company_key));
      const open = await selectAllPages(() => supabase.from('sales_visit_qualifications').select('company_key').eq('business_id', businessId).is('archived_at', null).order('company_key'));
      const gone = open.map(r => r.company_key).filter(k => !live.has(k));
      for (let n = 0; n < gone.length; n += 100) must(await supabase.from('sales_visit_qualifications').update({ archived_at: stamp }).eq('business_id', businessId).in('company_key', gone.slice(n, n + 100)).select('company_key'));
      return { upserted: rows.length, archived: gone.length };
    },
    // The tier history: one sales_qualification_runs row per company for the first full run of an LA day; a later run
    // the same day adds a row only for a company whose version, tier, flags, score or intent level moved. The scores
    // recompute after every change in the app, and a row per company for each of those would be the whole book many
    // times a day with nothing in it.
    async writeRuns(supabase, businessId) {
      const recent = await selectAllPages(() => supabase.from('sales_qualification_runs').select(RUN_COLS).eq('business_id', businessId).gte('run_at', new Date(now - 2 * DAY).toISOString()).order('run_at', { ascending: false }).order('company_key'));
      const last = new Map();
      for (const r of recent) if (laDateString(new Date(r.run_at)) === today && !last.has(r.company_key)) last.set(r.company_key, r);
      const rows = [...items.values()].map(i => ({ business_id: businessId, company_key: i.key, run_at: stamp, version, ...i.run }))
        .filter(r => !last.has(r.company_key) || !sameRun(last.get(r.company_key), r));
      for (let n = 0; n < rows.length; n += 200) must(await supabase.from('sales_qualification_runs').upsert(rows.slice(n, n + 200), { onConflict: 'business_id,company_key,run_at' }).select('company_key'));
      return { written: rows.length, unchanged: items.size - rows.length };
    },
  };
}

// The readers (summary + CSV): record rows from sales_company_scores and the live sibling rows, one item per company.
export async function loadQualItems(supabase, businessId) {
  const [scores, siblings] = await Promise.all([
    selectAllPages(() => supabase.from('sales_company_scores').select('company_type, company_id, components, duplicate_of, qual_tier, qual_points, qual_parts, qual_reason, qual_always_on, qual_computed_at').eq('business_id', businessId).not('qual_tier', 'is', null).order('company_id')),
    selectAllPages(() => supabase.from('sales_visit_qualifications').select('company_key, company_name, qual_tier, qual_points, qual_parts, qual_reason, qual_always_on, qual_computed_at').eq('business_id', businessId).is('archived_at', null).order('company_key')),
  ]);
  const items = new Map();
  for (const s of scores) {
    const key = s.qual_parts?.company_key || `${s.company_type}:${s.company_id}`;
    if (s.duplicate_of || items.has(key)) continue;
    items.set(key, { key, name: s.components?.meta?.name || '', tier: s.qual_tier, points: s.qual_points, parts: s.qual_parts, reason: reasonCode(s.qual_parts, s.qual_reason), always_on: s.qual_always_on, employees: s.qual_parts?.size?.employees ?? null, computed_at: s.qual_computed_at, record: { type: s.company_type, id: s.company_id } });
  }
  for (const s of siblings) if (!items.has(s.company_key)) items.set(s.company_key, { key: s.company_key, name: s.company_name, tier: s.qual_tier, points: s.qual_points, parts: s.qual_parts, reason: reasonCode(s.qual_parts, s.qual_reason), always_on: s.qual_always_on, employees: null, computed_at: s.qual_computed_at, record: null });
  return [...items.values()];
}
