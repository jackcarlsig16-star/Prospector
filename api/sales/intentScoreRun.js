import { pinOverride } from './pinState.js';
import { liveStageEvents } from './stageEvents.js';
import { getSupabase } from './goalsShared.js';
import { selectAllPages } from '../lib/selectAllPages.js';
import { normName } from './normName.js';
import { scoreProspect } from './heatScore.js';
import { laDateString } from './laDate.js';
import { cleanText } from './scrubText.js';
import { DEFAULT_WEIGHTS, UPSIDE_TEAMS, scoreCompany, dedupeCompanies } from './intentScore.js';
import { VISITOR_ROLE } from './visitorPeopleMove.js';
import { fitBlock } from './fitRadar.js';
import { touchesFor, TOUCH_KIND_WORD } from './touches.js';
import { qualifyBook } from './qualificationRun.js';
import { loadVerticals } from './verticals.js';

// intent-score-v1 S2 - the inputs gatherer (ONE pass over the workspace with selectAllPages, no model, no Apollo), the
// recompute runner that writes sales_company_scores + today's sales_company_score_days row, and the trigger hook the
// other routes call after a change (visit pull, signal accept / undo, research done, source edit, heat sync, page load
// when the last recompute is older than STALE_HOURS, manual). Every row's components carry a `meta` block (name,
// owner, stage, size, visits, touch, research state) so the readers never join the record tables again.
export const STALE_HOURS = 24;
export const SNAPSHOT_KEEP_DAYS = 30; // REVISABLE
export const TRIGGERS = ['manual', 'visit_pull', 'signal', 'research', 'source', 'heat', 'headcount', 'pageload', 'test'];
export const TOUCH_WINDOWS = { bright: 7, faint: 30, needs: 14 }; // REVISABLE (S3 halo + "Needs a touch")
export const NEEDS_TOUCH_MIN = 40;
// visitor-people-follow-record-v1 V3 (REVISABLE, Jack: "partners no" = false): a partner's identified website visitors
// (partner_contacts marked VISITOR_ROLE) count toward its "people" points like an employer's or target's.
export const COUNT_PARTNER_VISITORS = true;
const DAY = 864e5;
const NAMED_FIELDS = ['co_owner_name', 'no_double_touch', 'source_person', 'source_set_by'];
const LINK_TYPES = ['partner', 'employer', 'target'];
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const later = (a, b) => (!a ? b : !b ? a : a > b ? a : b);

export function mergeWeights(row) {
  if (!row || typeof row !== 'object') return DEFAULT_WEIGHTS;
  const out = { ...DEFAULT_WEIGHTS };
  for (const k of Object.keys(DEFAULT_WEIGHTS)) if (row[k] && typeof row[k] === 'object' && !Array.isArray(row[k])) out[k] = { ...DEFAULT_WEIGHTS[k], ...row[k] };
  return out;
}

// NAMED (planner, Oct 27): a referral a person attached to the record - a co-owner name, no-double-touch, a referring
// person, or a source set by a real user. The Oct 22 backfill set source_set_by NULL, so its rows stay LIST.
export const isNamedReferral = r => NAMED_FIELDS.some(k => (k === 'no_double_touch' ? r[k] === true : !!r[k]));

// homelover-flow-v1 F2-F4: the fit columns (20261104_homelover_flow_v1.sql) per record key; null until that migration
// ran, so scoring never fails on a column that isn't there yet.
const FIT_COLS = 'id, fit_level, deprioritized_reason, deprioritized_note, us_footprint';
async function fitRows(supabase, businessId) {
  try {
    const [g, o, t] = await Promise.all(['sales_goals', 'sales_opportunities', 'sales_targets'].map(table => selectAllPages(() => supabase.from(table).select(FIT_COLS).eq('business_id', businessId).order('id'))));
    return new Map([...g.map(r => [`partner:${r.id}`, r]), ...o.map(r => [`employer:${r.id}`, r]), ...t.map(r => [`target:${r.id}`, r])]);
  } catch { return null; }
}

export async function gatherInputs(supabase, businessId, { now = Date.now() } = {}) {
  const all = (t, cols, build = x => x) => selectAllPages(() => build(supabase.from(t).select(cols).eq('business_id', businessId)).order('id'));
  const [partners, opps, targets, visits, skip, research, people, settings, prospects, messages, events, partnerEvents, oppEvents, doneTodos, overrides, members, marks, acceptedSignals, partnerVisitors, fitByKey] = await Promise.all([
    all('sales_goals', 'id, name, pipeline_status, owner_user_id, owner_team, co_owner_name, no_double_touch, source_kind, source_partner_id, source_person, source_set_by, source_set_at, employees, employees_source, vertical, category, apollo_firmographics, last_touch_at, priority, priority_set_at, pinned_until, pinned_at, archived_at, updated_at, created_at', x => x.eq('goal_type', 'partnership')),
    all('sales_opportunities', 'id, organization, stage, owner_user_id, owner_team, co_owner_name, no_double_touch, source_kind, source_partner_id, source_person, source_set_by, source_set_at, employees, employees_source, vertical, apollo_firmographics, priority, priority_set_at, pinned_until, pinned_at, archived_at, updated_at, created_at, notes'),
    all('sales_targets', 'id, name, kind, status, employer_id, owner_user_id, owner_team, co_owner_name, no_double_touch, source_kind, source_partner_id, source_person, source_set_by, source_set_at, employees, employees_source, vertical, apollo_firmographics, pinned_until, pinned_at, updated_at, created_at, decided_at, promoted_goal_id'),
    all('web_visits', 'id, company_key, company_name, matched_type, matched_id, priority, visits_7d, apollo_intent, intent_score, top_paths, maybe_user, us_500, first_visit, last_visit, pulled_on, seen_from, seen_to, weekly, hq_country, size_band, naics_codes, domain'),
    all('sales_visit_skip', 'company_key'),
    all('research_runs', 'entity_type, entity_id, status, result, created_at', x => x.eq('status', 'done')),
    all('sales_people', 'title, source_kind, opportunity_id, target_id, archived_at, created_at', x => x.eq('source_kind', 'web_visit').is('archived_at', null)),
    supabase.from('sales_settings').select('*').eq('business_id', businessId).maybeSingle().then(must),
    selectAllPages(() => supabase.from('sales_prospect_state').select('contact_id, company, opportunity_id, goal_id').eq('business_id', businessId).order('contact_id')),
    selectAllPages(() => supabase.from('sales_email_messages').select('contact_id, apollo_message_id, delivered_at, replied, replied_at, reply_class, num_opens, num_clicks, last_opened_at, last_clicked_at').eq('business_id', businessId).order('apollo_message_id')),
    selectAllPages(() => supabase.from('sales_email_activity').select('contact_id, apollo_message_id, event, occurred_at, user_agent, tracking_service').eq('business_id', businessId).order('id')),
    selectAllPages(() => supabase.from('sales_partner_events').select('goal_id, event, at, touch_type, source, by_user, to_status').eq('business_id', businessId).in('event', ['touch', 'note', 'status']).order('id')),
    // brad-attribution-v1: the created event carries to_stage (an imported employer's stage date); touches use stage_change only.
    selectAllPages(() => supabase.from('sales_opportunity_events').select('opportunity_id, event_type, from_stage, to_stage, changed_at').eq('business_id', businessId).in('event_type', ['created', 'stage_change']).order('id')).then(liveStageEvents),
    selectAllPages(() => supabase.from('sales_week_goals').select('link_type, link_id, completed_at, owner_user_id, text').eq('business_id', businessId).eq('kind', 'todo').eq('status', 'done').order('id')),
    selectAllPages(() => supabase.from('visit_priority_override').select('company_key, priority, not_a_fit, set_at').eq('business_id', businessId).order('company_key')),
    supabase.from('business_members').select('user_id, name, profile:profiles!business_members_user_id_fkey(display_name)').eq('business_id', businessId).not('user_id', 'is', null).then(r => r.data || []),
    // brad-attribution-v1 F3: hand-set stage dates (sales_stage_marks) - an empty list until that migration ran.
    selectAllPages(() => supabase.from('sales_stage_marks').select('record_type, record_id, stage, at, reason').eq('business_id', businessId).order('id')).catch(() => []),
    selectAllPages(() => supabase.from('sales_signals').select('source, status, decided_at, target_id, company_key').eq('business_id', businessId).eq('status', 'accepted').order('id')).catch(() => []),
    COUNT_PARTNER_VISITORS ? all('partner_contacts', 'goal_id, title', x => x.eq('role_in_notes', VISITOR_ROLE)) : [],
    fitRows(supabase, businessId),
  ]);
  const names = new Map(members.map(m => [m.user_id, m.profile?.display_name || m.name || null]));
  const weights = mergeWeights(settings?.score_weights);
  const buyer = (settings?.buyer_titles || []).map(b => String(b).toLowerCase());
  const isBuyer = t => { const x = String(t || '').toLowerCase(); return !!x && buyer.some(b => x.includes(b) || b.includes(x)); };
  const upsideIds = new Set(partners.filter(p => /upside/i.test(p.name || '')).map(p => p.id));
  const partnerName = new Map(partners.map(p => [p.id, p.name]));

  // The latest visit row per company_key; a record's visit = the row matched to it, else the row keyed by its name.
  const latest = new Map();
  for (const v of [...visits].sort((a, b) => String(a.pulled_on).localeCompare(String(b.pulled_on)))) latest.set(v.company_key, v);
  // homelover-flow-v1 F11: when a company was first seen on the site (earliest first visit across pulls).
  const firstSeen = new Map();
  for (const v of visits) { const d = String(v.first_visit || v.seen_from || v.pulled_on || '').slice(0, 10); if (d && (!firstSeen.has(v.company_key) || d < firstSeen.get(v.company_key))) firstSeen.set(v.company_key, d); }
  const visitByRecord = new Map();
  for (const v of latest.values()) if (v.matched_type && v.matched_id) visitByRecord.set(`${v.matched_type}:${v.matched_id}`, v);
  const skipKeys = new Set(skip.map(s => s.company_key));
  const overrideByKey = new Map(overrides.map(o => [o.company_key, o]));
  const researchBy = new Map();
  for (const r of [...research].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))) researchBy.set(`${r.entity_type}:${r.entity_id}`, r);
  const peopleBy = new Map();
  for (const p of people) {
    const k = p.opportunity_id ? `employer:${p.opportunity_id}` : p.target_id ? `target:${p.target_id}` : null;
    if (!k) continue;
    if (!peopleBy.has(k)) peopleBy.set(k, []);
    peopleBy.get(k).push({ title: p.title || null, is_buyer: isBuyer(p.title), created_at: p.created_at || null });
  }
  for (const c of partnerVisitors) {
    const k = `partner:${c.goal_id}`;
    if (!peopleBy.has(k)) peopleBy.set(k, []);
    peopleBy.get(k).push({ title: c.title || null, is_buyer: isBuyer(c.title) });
  }
  // Heat + Apollo touches per prospect -> the hottest prospect per company (by link, else by company name).
  const msgsBy = new Map(), evsBy = new Map();
  for (const m of messages) { if (!msgsBy.has(m.contact_id)) msgsBy.set(m.contact_id, []); msgsBy.get(m.contact_id).push(m); }
  for (const e of events) { if (!evsBy.has(e.contact_id)) evsBy.set(e.contact_id, []); evsBy.get(e.contact_id).push(e); }
  const heatBy = new Map();
  for (const p of prospects) {
    const ms = msgsBy.get(p.contact_id) || [], es = evsBy.get(p.contact_id) || [];
    if (!ms.length && !es.length) continue;
    const s = scoreProspect(ms, es);
    const h = { score: s.score, replied: ms.some(m => m.replied), opens: ms.reduce((n, m) => n + (m.num_opens || 0), 0), clicks: ms.reduce((n, m) => n + (m.num_clicks || 0), 0) };
    const keys = [p.opportunity_id && `employer:${p.opportunity_id}`, p.goal_id && `partner:${p.goal_id}`, p.company && `name:${normName(p.company)}`].filter(Boolean);
    for (const k of keys) {
      const prev = heatBy.get(k);
      if (!prev || h.score > prev.score) heatBy.set(k, h);
    }
  }

  const companies = [
    ...partners.filter(p => !p.archived_at).map(p => ({ type: 'partner', id: p.id, name: p.name, stage: p.pipeline_status || 'not_started', row: p, created_at: p.updated_at })),
    ...opps.filter(o => !o.archived_at).map(o => ({ type: 'employer', id: o.id, name: o.organization, stage: o.stage || 'target', row: o, created_at: o.created_at })),
    // visitor-people-follow-record-v1 V2: an accepted target lives on as the record it was promoted to - not scored twice.
    ...targets.filter(t => t.status !== 'rejected' && t.status !== 'accepted').map(t => ({ type: 'target', id: t.id, name: t.name, stage: t.status || 'proposed', row: t, created_at: t.created_at })),
  ];
  // FIX touch-truth T2: the touch facts come from the one reader (ours and theirs kept apart), one read set for the book.
  const touchList = await touchesFor(supabase, businessId, companies.map(c => ({ type: c.type, id: c.id })));
  const touchOf = new Map(companies.map((c, i) => [`${c.type}:${c.id}`, touchList[i]]));
  const inputs = dedupeCompanies(companies).map(c => {
    const r = c.row, key = `${c.type}:${c.id}`, nameKey = normName(c.name);
    const visit = visitByRecord.get(key) || latest.get(nameKey) || null;
    const viaUpside = r.source_kind === 'partner_referral' && (upsideIds.has(r.source_partner_id) || UPSIDE_TEAMS.includes(r.owner_team || ''));
    const heat = heatBy.get(key) || heatBy.get(`name:${nameKey}`) || null;
    const touches = touchOf.get(key), touch = touches.last;
    // top-targets-v1 Q1: the record's pin is the clamp (a visitor override typed by company name still wins).
    const override = overrideByKey.get(nameKey) || pinOverride(r, now, weights.override_days);
    const research = researchBy.get(key) || null;
    const fitRow = fitByKey?.get(key) || null;
    return {
      type: c.type, id: c.id, name: c.name, stage: c.stage, owner_team: r.owner_team || null, employees: r.employees ?? null, category: r.category || null,
      last_touch_at: later(touch?.at || null, touches.last_signal?.at || null), on_skip_list: skipKeys.has(nameKey), duplicate_of: c.duplicate_of || null,
      source: { kind: r.source_kind || 'unknown', via_upside: viaUpside, named: viaUpside && isNamedReferral(r), campaign_replied: !!heat?.replied, partner_id: r.source_partner_id || null, partner_name: partnerName.get(r.source_partner_id) || null },
      visit, people: peopleBy.get(key) || [], research, heat, override,
      fit_record: fitRow, us_footprint: fitRow?.us_footprint || research?.result?.us_footprint || null,
      kind: c.type === 'partner' ? 'partner' : c.type === 'employer' ? 'employer' : r.kind || 'employer', vertical: r.vertical || null, industry: r.apollo_firmographics?.industry || null,
      meta: {
        name: c.name, owner_user_id: r.owner_user_id || null, owner: names.get(r.owner_user_id) || null, owner_team: r.owner_team || null,
        co_owner_name: r.co_owner_name || null, no_double_touch: r.no_double_touch === true, stage: c.stage, employees: r.employees ?? null, employees_source: r.employees_source || null, kind: r.kind || null,
        visits_7d: visit?.visits_7d ?? null, last_visit: visit?.last_visit || visit?.pulled_on || null,
        people: (peopleBy.get(key) || []).length, touches: touches.count, last_touch_at: touch?.at || null, last_touch_who: (touch?.by && names.get(touch.by)) || null, last_touch_channel: touch ? TOUCH_KIND_WORD[touch.kind] : null,
        last_signal_at: touches.last_signal?.at || null, last_signal_kind: touches.last_signal?.kind || null,
        researched: !research ? 'none' : (now - Date.parse(research.created_at)) / DAY > weights.research.fresh_days ? 'decayed' : 'fresh', research_at: research?.created_at || null,
        created_at: c.created_at || null,
        first_seen: visit ? firstSeen.get(visit.company_key) || null : null,
      },
    };
  });
  // visitor-people-follow-record-v1 (Stage 2 ruling): an accepted target whose promoted record exists counts once, as that
  // record - a partner by promoted_goal_id, an employer by employer_id (data-keys-v1 K2).
  const partnerIds = new Set(partners.map(p => p.id)), employerIds = new Set(opps.map(o => o.id));
  const promotedOn = t => t.status === 'accepted' && ((t.promoted_goal_id && partnerIds.has(t.promoted_goal_id)) || (t.employer_id && employerIds.has(t.employer_id)));
  // brad-attribution-v1 F2: the dated rows the funnel reads - the same single pass, nothing fetched twice.
  const src = r => ({ source_kind: r.source_kind || null, source_partner_id: r.source_partner_id || null, source_person: r.source_person || null, source_set_by: r.source_set_by || null, source_set_at: r.source_set_at || null, owner_team: r.owner_team || null, co_owner_name: r.co_owner_name || null, created_at: r.created_at || null });
  const dated = {
    companies: [
      ...partners.filter(p => !p.archived_at).map(p => ({ type: 'partner', id: p.id, name: p.name, stage: p.pipeline_status || 'not_started', ...src(p) })),
      ...opps.filter(o => !o.archived_at).map(o => ({ type: 'employer', id: o.id, name: o.organization, stage: o.stage || 'target', ...src(o) })),
      ...targets.filter(t => t.status !== 'rejected' && !promotedOn(t)).map(t => ({ type: 'target', id: t.id, name: t.name, stage: t.status || 'proposed', ...src(t) })),
    ],
    visits, prospects, messages, partnerEvents, oppEvents, doneTodos, marks, signals: acceptedSignals, targets: targets.map(t => ({ id: t.id, status: t.status, decided_at: t.decided_at || null })), partnerNames: partnerName,
  };
  return { inputs, weights, names, settings: settings || null, dated, visits };
}

// One company's score row as the table stores it. homelover-flow-v1 F3: components.axes (the six fit axes) and
// meta.fit (level, source, score, reason) ride along so the Map / Pipeline / panel never join the record tables.
export function scoreRow(inp, weights, { businessId, now, fitSettings = null }) {
  const s = scoreCompany(inp, weights, { now });
  const { axes, fit } = fitBlock({ components: s.components, caps: weights.caps, usFootprint: inp.us_footprint || null, record: inp.fit_record, settings: fitSettings });
  return {
    business_id: businessId, company_type: inp.type, company_id: inp.id, score: s.score, band: s.band,
    components: { ...s.components, axes, meta: { ...inp.meta, fit } },
    source_kind: s.source_kind, source_label: s.source_label, source_partner_id: inp.source?.partner_id || null,
    closed: s.closed, flagged_out: s.flagged_out, duplicate_of: s.duplicate_of, override: s.override, computed_at: new Date(now).toISOString(),
  };
}

const inFlight = new Map();
// The runner: idempotent (upsert by PK, stale rows for archived records deleted), one row per company per LA day in
// sales_company_score_days (older than SNAPSHOT_KEEP_DAYS dropped), only = { type, id } limits the write to one company.
export async function recomputeScores(supabase, { businessId, trigger = 'manual', now = Date.now(), only = null } = {}) {
  if (!TRIGGERS.includes(trigger)) throw Object.assign(new Error(`trigger must be one of ${TRIGGERS.join('|')}`), { status: 400 });
  const { inputs, weights, settings, visits } = await gatherInputs(supabase, businessId, { now });
  const chosen = only ? inputs.filter(i => i.type === only.type && i.id === only.id) : inputs;
  if (only && !chosen.length) throw Object.assign(new Error(`${only.type} not found`), { status: 404 });
  const history = await selectAllPages(() => supabase.from('sales_visitor_people_history').select('company_key, title, last_seen, archived_at').eq('business_id', businessId).is('archived_at', null).order('id'));
  const book = qualifyBook({ inputs, visits, settings, history, verticals: await loadVerticals(supabase, businessId), now });
  const rows = chosen.map(i => ({ ...scoreRow(i, weights, { businessId, now, fitSettings: settings?.fit_settings || null }), ...book.columns(i) }));
  const today = laDateString(new Date(now));
  for (let i = 0; i < rows.length; i += 200) must(await supabase.from('sales_company_scores').upsert(rows.slice(i, i + 200), { onConflict: 'business_id,company_type,company_id' }).select('company_id'));
  const days = rows.map(r => ({ business_id: businessId, company_type: r.company_type, company_id: r.company_id, day: today, score: r.score, band: r.band }));
  for (let i = 0; i < days.length; i += 200) must(await supabase.from('sales_company_score_days').upsert(days.slice(i, i + 200), { onConflict: 'business_id,company_type,company_id,day' }).select('company_id'));
  let removed = 0;
  if (!only) {
    const keep = new Set(rows.map(r => `${r.company_type}:${r.company_id}`));
    const existing = await selectAllPages(() => supabase.from('sales_company_scores').select('company_type, company_id').eq('business_id', businessId).order('company_id'));
    for (const e of existing.filter(x => !keep.has(`${x.company_type}:${x.company_id}`))) {
      must(await supabase.from('sales_company_scores').delete().eq('business_id', businessId).eq('company_type', e.company_type).eq('company_id', e.company_id));
      removed += 1;
    }
    must(await supabase.from('sales_company_score_days').delete().eq('business_id', businessId).lt('day', laDateString(new Date(now - SNAPSHOT_KEEP_DAYS * DAY))));
    await book.writeSiblings(supabase, businessId);
    await book.writeRuns(supabase, businessId);
  }
  const ranked = rows.filter(r => !r.flagged_out && !r.duplicate_of);
  const counts = { companies: rows.length, ranked: ranked.length, removed, closed: rows.filter(r => r.closed).length, live: rows.filter(r => r.flagged_out).length, duplicates: rows.filter(r => r.duplicate_of).length };
  for (const b of ['P1', 'P2', 'P3', 'P4']) counts[b] = ranked.filter(r => r.band === b).length;
  return { ran: true, trigger, computed_at: new Date(now).toISOString(), counts, rows, qualification: only ? null : book.summary };
}

// GET …/qualification?version=v1 - the other version's grade of today's book, computed for the reply and never stored.
export async function qualItemsAs(supabase, businessId, version, { now = Date.now() } = {}) {
  const { inputs, settings, visits } = await gatherInputs(supabase, businessId, { now });
  return qualifyBook({ inputs, visits, settings, version, verticals: await loadVerticals(supabase, businessId), now }).items;
}

export async function lastComputedAt(supabase, businessId) {
  const rows = must(await supabase.from('sales_company_scores').select('computed_at').eq('business_id', businessId).order('computed_at', { ascending: false }).limit(1));
  return rows[0]?.computed_at || null;
}
export const isStale = (computedAt, now = Date.now(), hours = STALE_HOURS) => !computedAt || now - Date.parse(computedAt) > hours * 3600e3;

// Page load (S2 nightly consistency): recompute only when the newest row is older than STALE_HOURS.
export async function recomputeIfStale(supabase, businessId, { now = Date.now() } = {}) {
  const at = await lastComputedAt(supabase, businessId);
  if (!isStale(at, now)) return { ran: false, reason: 'fresh', computed_at: at };
  const out = await recomputeScores(supabase, { businessId, trigger: 'pageload', now });
  // FIX headcount-auto-v1 REV2 H5 (3): the same 24 h hook runs the free headcount paths for new companies + at most
  // PAGE_LOAD_LOOKUPS enrich lookups, in the background (never on the in-memory test Supabase).
  const { schedulePageLoadFill } = await import('./headcountRun.js');
  schedulePageLoadFill(supabase, businessId);
  return out;
}

// The hook the other routes call after a change: never awaited by them, one run in flight per workspace (a second
// call while one runs is folded into a follow-up run so the change it saw is scored), errors logged, never thrown.
// The in-memory test Supabase (testing/fakeSupabase.mjs, the one with a .db) never gets a background run - a suite
// that wants one calls recomputeScores itself, or passes force - so other routes' tests see only their own writes.
export function scheduleRecompute(supabase, businessId, trigger, { log = console.error, force = false } = {}) {
  if (supabase?.db && !force) return null;
  const key = businessId;
  const cur = inFlight.get(key);
  if (cur) { cur.again = trigger; return cur.promise; }
  const state = { again: null };
  state.promise = (async () => {
    try { await recomputeScores(supabase || getSupabase(), { businessId, trigger }); }
    catch (e) { log(`[scores/recompute ${trigger}]`, cleanText(String(e.message || e), 200)); }
    finally {
      inFlight.delete(key);
      if (state.again) scheduleRecompute(supabase, businessId, state.again, { log });
    }
  })();
  inFlight.set(key, state);
  return state.promise;
}
export const recomputeInFlight = () => inFlight.size;
