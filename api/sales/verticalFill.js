import { selectAllPages } from '../lib/selectAllPages.js';
import { RECORD_TABLE } from './leadSource.js';
import { cleanText } from './scrubText.js';
import { normName } from './normName.js';
import { accountFunnel } from './accountFunnel.js';
import { loadAccountFunnelRows, forgetFunnel } from './accountFunnelRoutes.js';
import { classifyRecords } from './planMath.js';
import { headcountWrite } from './headcountFill.js';
import { CODE_VERTICALS } from '../../src/constants/verticals.js';

// campaign-tracking-v1 Stage 2b.2 K7 - FILL FROM STORED DATA. 0 Apollo credits, never a new call: every source is a row
// already kept.
//   (a) headcount  an approached company of unknown size takes sales_sequenced_accounts.employees - joined by one of its
//                  records' Apollo account id, else by an equal normalised name; two different numbers = no fill. It is
//                  written into the company's own record the way every headcount fill is (source apollo, stamped; an
//                  empty slot only, never over a manual value).
//   (b) vertical   an employer record no rule classifies (no typed vertical, no industry that names one, no hospitality
//                  cohort) takes, in order: the NAICS sector of its site visits (by matched record, then domain, then
//                  name) · its cohort text (COHORT_VERTICAL) · the name of the campaign it was in (one vertical, never a
//                  tie). Written as DERIVED: vertical + vertical_via, and one flow event (vertical_fill, undone through
//                  the record's Activity). A typed value is never touched and wins over a fill on every read.
// planFills is pure; runFills loads, and writes only when apply is true (a dry run is the default).
const CHUNK = 100;
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const VIA_SAYS = { industry: (v, why) => `Apollo industry “${cleanText(why, 60)}”`, naics: (v, why) => `NAICS ${why}`, cohort: (v, why) => `cohort text “${cleanText(why, 60)}”`, campaign: (v, why) => `the campaign “${cleanText(why, 80)}”`, apollo_list: (v, why) => `the Apollo list “${cleanText(why, 80)}”` };
export const fillText = (f, { VERTICAL_WORD } = CODE_VERTICALS) => `Vertical derived from ${VIA_SAYS[f.via](f.vertical, f.why)}: ${VERTICAL_WORD[f.vertical]}`;
const has = v => Array.isArray(v) && v.length > 0;
const whole = v => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : null);

// rows: the funnel's row set · visits: web_visits { matched_type, matched_id, domain, company_name, naics_codes } ·
// sequenced: sales_sequenced_accounts { account_id, name, employees } · campaigns: sales_campaigns { sequence_id, name }.
export function planFills({ rows, visits = [], sequenced = [], campaigns = [] }) {
  const V = rows.verticals || CODE_VERTICALS, { naicsVertical, nameVertical, cohortVertical, industryVertical } = V;
  const records = classifyRecords({ opportunities: rows.opportunities, targets: rows.targets, partners: rows.partners, verticals: V });
  const byRec = new Map(), byDomain = new Map(), byName = new Map();
  const push = (map, key, v) => { if (!key) return; if (!map.has(key)) map.set(key, []); map.get(key).push(v); };
  for (const v of visits) { if (!has(v.naics_codes)) continue; if (v.matched_id) push(byRec, `${v.matched_type}:${v.matched_id}`, v); push(byDomain, String(v.domain || '').toLowerCase(), v); push(byName, normName(v.company_name || ''), v); }
  const inCampaign = new Map();
  for (const c of campaigns) for (const co of accountFunnel(rows, { sequence: c.sequence_id })) for (const a of co.aliases) push(inCampaign, a, c.name);

  const employers = [...rows.opportunities.filter(r => !r.archived_at).map(r => ['employer', r, r.organization]), ...rows.targets.map(r => ['target', r, r.name])].filter(([type, r]) => records.get(`${type}:${r.id}`)?.kind === 'employer');
  const open = employers.filter(([type, r]) => !records.get(`${type}:${r.id}`).vertical && !r.vertical);
  const vertical = [], unmapped = { naics: 0, cohort: 0, campaign: 0 };
  const codesOf = (type, r, name) => (byRec.get(`${type}:${r.id}`) || (r.domain && byDomain.get(String(r.domain).toLowerCase())) || byName.get(normName(name || '')) || []).flatMap(v => v.naics_codes.map(String));
  // The tiers above a campaign's name, strongest first: the record's industry, its visits' NAICS sector, its cohort text.
  const stronger = (type, r, name) => {
    const industry = industryVertical(r.apollo_firmographics?.industry, 'employer');
    if (industry) return { vertical: industry, via: 'industry', why: String(r.apollo_firmographics.industry) };
    const code = codesOf(type, r, name).find(c => naicsVertical(c, 'employer'));
    if (code) return { vertical: naicsVertical(code, 'employer'), via: 'naics', why: code };
    const cohort = type === 'employer' ? String(r.cohort || '').trim() : '';
    return cohortVertical(cohort) ? { vertical: cohortVertical(cohort), via: 'cohort', why: cohort } : null;
  };
  // Rulings 1440 #1: a record filed from a campaign's name is filed again when a stronger tier has appeared since.
  const refills = employers.filter(([, r]) => r.vertical && r.vertical_via === 'campaign').map(([type, r, name]) => ({ type, id: r.id, name, was: r.vertical, s: stronger(type, r, name) })).filter(x => x.s).map(({ s, ...x }) => ({ ...x, ...s }));
  for (const [type, r, name] of open) {
    const key = `${type}:${r.id}`, base = { type, id: r.id, name, no_industry: !String(r.apollo_firmographics?.industry || '').trim() };
    const codes = codesOf(type, r, name);
    const code = codes.find(c => naicsVertical(c, 'employer'));
    if (code) { vertical.push({ ...base, vertical: naicsVertical(code, 'employer'), via: 'naics', why: code }); continue; }
    if (codes.length) unmapped.naics += 1;
    const cohort = type === 'employer' ? String(r.cohort || '').trim() : '';
    if (cohortVertical(cohort)) { vertical.push({ ...base, vertical: cohortVertical(cohort), via: 'cohort', why: cohort }); continue; }
    if (cohort) unmapped.cohort += 1;
    const named = [...new Set(inCampaign.get(key) || [])].map(n => [n, nameVertical(n, 'employer')]).filter(([, v]) => v);
    const said = [...new Set(named.map(([, v]) => v))];
    if (said.length === 1) { vertical.push({ ...base, vertical: said[0], via: 'campaign', why: named[0][0] }); continue; }
    if (said.length > 1) unmapped.campaign += 1;
  }
  const tally = (list, key) => Object.fromEntries([...new Set(list.map(key))].sort().map(k => [k, list.filter(x => key(x) === k).length]));

  const byAccount = new Map(sequenced.map(s => [s.account_id, s])), seqByName = new Map();
  for (const s of sequenced) push(seqByName, normName(s.name || ''), s);
  const recOf = key => { const type = key.slice(0, key.indexOf(':')), id = key.slice(type.length + 1); return type === 'employer' ? rows.opportunities.find(o => o.id === id) : type === 'target' ? rows.targets.find(t => t.id === id) : null; };
  const unknown = accountFunnel(rows).filter(c => c.type !== 'partner' && !c.employees), headcount = [];
  let conflicts = 0, noRecord = 0, held = 0;
  for (const c of unknown) {
    const recs = c.aliases.map(recOf).filter(Boolean);
    const byId = recs.map(r => byAccount.get(r.apollo_account_id)).filter(Boolean), named = seqByName.get(normName(c.name)) || [];
    const values = [...new Set([...byId, ...named].map(s => whole(s.employees)).filter(Boolean))];
    if (!values.length) continue;
    if (values.length > 1) { conflicts += 1; continue; }
    if (!c.id) { noRecord += 1; continue; }
    const rec = recOf(c.key);
    if (!rec || !headcountWrite(rec, values[0], 'apollo')) { held += 1; continue; }
    headcount.push({ type: c.type, id: c.id, name: c.name, employees: values[0], by: byId.some(s => whole(s.employees)) ? 'account id' : 'name' });
  }
  return {
    vertical: { employers: employers.length, unclassified: open.length, no_industry_no_vertical: open.filter(([, r]) => !String(r.apollo_firmographics?.industry || '').trim()).length, fills: vertical, by_via: tally(vertical, f => f.via), by_vertical: tally(vertical, f => f.vertical), still: open.length - vertical.length, unmapped, refills },
    headcount: { unknown: unknown.length, fills: headcount, by: tally(headcount, f => f.by), conflicts, no_record: noRecord, held },
  };
}

// Tests swap these.
export const fillReads = {
  rows: loadAccountFunnelRows,
  visits: (supabase, businessId) => selectAllPages(() => supabase.from('web_visits').select('id, matched_type, matched_id, domain, company_name, naics_codes').eq('business_id', businessId).order('id')),
  sequenced: (supabase, businessId) => selectAllPages(() => supabase.from('sales_sequenced_accounts').select('account_id, name, employees').eq('business_id', businessId).order('account_id')),
  campaigns: (supabase, businessId) => selectAllPages(() => supabase.from('sales_campaigns').select('id, sequence_id, name').eq('business_id', businessId).is('archived_at', null).order('id')),
};

// refillOnly (the campaign sync's call): only the re-derivations of name-filed records are written.
export async function runFills(supabase, { businessId, apply = false, refillOnly = false, rows: given = null, now = Date.now() }) {
  const [rows, visits, sequenced, campaigns] = await Promise.all([given || fillReads.rows(supabase, businessId), fillReads.visits(supabase, businessId), fillReads.sequenced(supabase, businessId), fillReads.campaigns(supabase, businessId)]);
  const plan = planFills({ rows, visits, sequenced, campaigns }), V = rows.verticals || CODE_VERTICALS;
  if (!apply) return { applied: false, plan };
  const at = new Date(now).toISOString(), wrote = { vertical: 0, events: 0, headcount: 0, refilled: 0 };
  for (const f of plan.vertical.refills) {
    // Only while the record still holds the name-derived value: a member's typed vertical since then stays.
    const done = must(await supabase.from(RECORD_TABLE[f.type]).update({ vertical: f.vertical, vertical_via: f.via }).eq('business_id', businessId).eq('id', f.id).eq('vertical_via', 'campaign').select('id'));
    if (!done.length) continue;
    wrote.refilled += 1;
    must(await supabase.from('sales_flow_events').insert({ business_id: businessId, record_type: f.type, record_id: String(f.id), kind: 'vertical_fill', text: cleanText(`${fillText(f, V)} (was ${V.VERTICAL_WORD[f.was]}, derived from a campaign name)`, 300), prev: { vertical: f.was, vertical_via: 'campaign' }, meta: { source: f.via, why: f.why, refill: true, set: { vertical: f.vertical, vertical_via: f.via } }, by_user: null, at }).select('id'));
  }
  if (refillOnly) { if (wrote.refilled) forgetFunnel(businessId); return { applied: true, plan, wrote }; }
  const groups = new Map();
  for (const f of plan.vertical.fills) { const k = `${f.type}|${f.vertical}|${f.via}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(f); }
  for (const list of groups.values()) {
    const { type, vertical, via } = list[0];
    for (let i = 0; i < list.length; i += CHUNK) {
      const part = list.slice(i, i + CHUNK), byId = new Map(part.map(f => [f.id, f]));
      // Only a record that still holds no vertical takes the fill - a value typed since the plan was read stays.
      const done = must(await supabase.from(RECORD_TABLE[type]).update({ vertical, vertical_via: via }).eq('business_id', businessId).is('vertical', null).in('id', part.map(f => f.id)).select('id'));
      wrote.vertical += done.length;
      if (!done.length) continue;
      wrote.events += must(await supabase.from('sales_flow_events').insert(done.map(r => ({ business_id: businessId, record_type: type, record_id: String(r.id), kind: 'vertical_fill', text: cleanText(fillText(byId.get(r.id), V), 300), prev: { vertical: null, vertical_via: null }, meta: { source: via, why: byId.get(r.id).why, set: { vertical, vertical_via: via } }, by_user: null, at }))).select('id')).length;
    }
  }
  for (const f of plan.headcount.fills) wrote.headcount += must(await supabase.from(RECORD_TABLE[f.type]).update({ employees: f.employees, employees_source: 'apollo', employees_at: at }).eq('business_id', businessId).eq('id', f.id).is('employees', null).select('id')).length;
  forgetFunnel(businessId);
  return { applied: true, plan, wrote };
}
