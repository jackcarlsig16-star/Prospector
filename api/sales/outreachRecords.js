import { selectAllPages } from '../lib/selectAllPages.js';
import { companyJoin } from './funnelMath.js';
import { loadTouchRows } from './touches.js';
import { findDupes, loadDupeContext } from './partnerDupeCheck.js';
import { insertCompanyRecord } from './companyPanel.js';
import { hasPii, cleanText } from './scrubText.js';
import { laDateString } from './laDate.js';
import { normName } from './normName.js';
import { wholeNumber } from './companyFields.js';

// audience-funnel-v1 ruling Q3 - an Apollo account we delivered email to that has no record becomes a target, so its
// touches, visits and headcount have a row to land on. One target per normalised company name (two Apollo accounts with
// one name fold into one target, which carries the account with the most mail); a name any partner / employer / target
// already holds - archived or not - is never created again. Owner unassigned, source 'outreach', lead source HomeLover
// outreach, channel Apollo outbound, headcount from the Apollo account when it has one. Nothing is deleted here.
export const OUTREACH_SOURCE = 'outreach';
export const OUTREACH_CHANNEL = 'apollo_outbound';
const RECORD_HIT = ['partner', 'opportunity', 'target'];
const laDay = iso => (iso ? laDateString(new Date(iso)) : null);

// Pure. rows = the touch reader's read set, sequenced rows carrying employees. ->
// { create: [{ name, apollo_account_id, account_ids, employees, emails, first_day }], folded, already, refused, no_account }
export function planOutreachRecords(rows, dupeCtx) {
  const { companyOf } = companyJoin(rows);
  const employeesOf = new Map((rows.sequenced || []).map(a => [a.account_id, wholeNumber(a.employees)]));
  const groups = new Map();
  const add = (d, at) => {
    const c = companyOf(d);
    if (!c || c.id) return;
    const key = normName(c.name);
    if (!groups.has(key)) groups.set(key, { name: c.name, accounts: new Map(), emails: 0, first_day: null });
    const g = groups.get(key);
    g.emails++;
    const day = laDay(at);
    if (day && (!g.first_day || day < g.first_day)) g.first_day = day;
    if (d.account_id) g.accounts.set(d.account_id, (g.accounts.get(d.account_id) || 0) + 1);
  };
  const seen = new Set();
  for (const d of rows.delivered || []) { seen.add(d.apollo_message_id); add(d, d.delivered_at); }
  for (const m of rows.messages || []) if (m.delivered_at && !seen.has(m.apollo_message_id)) add({ account_id: null, contact_id: m.contact_id }, m.delivered_at);

  const out = { create: [], folded: [], already: [], refused: [], no_account: 0 };
  for (const g of [...groups.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    if (!g.accounts.size) { out.no_account++; continue; }
    const name = cleanText(g.name, 160).trim().replace(/\s+/g, ' ');
    if (!name || hasPii(g.name)) { out.refused.push({ name: name || '(empty)', why: 'the name holds an address or a number' }); continue; }
    const hit = findDupes({ name, domain: null }, dupeCtx).exact.find(h => RECORD_HIT.includes(h.type));
    if (hit) { out.already.push({ name, type: hit.type === 'opportunity' ? 'employer' : hit.type, id: hit.id }); continue; }
    const accounts = [...g.accounts.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).map(([id]) => id);
    if (accounts.length > 1) out.folded.push({ name, accounts: accounts.length });
    out.create.push({ name, apollo_account_id: accounts[0], account_ids: accounts, employees: accounts.map(id => employeesOf.get(id)).find(n => n) || null, emails: g.emails, first_day: g.first_day });
  }
  return out;
}

export async function loadOutreachPlan(supabase, businessId) {
  const [rows, sequenced, dupeCtx] = await Promise.all([
    loadTouchRows(supabase, businessId),
    selectAllPages(() => supabase.from('sales_sequenced_accounts').select('account_id, name, employees').eq('business_id', businessId).order('account_id')),
    loadDupeContext(supabase, businessId),
  ]);
  return { plan: planOutreachRecords({ ...rows, sequenced }, dupeCtx), dupeCtx };
}

// Applies a plan, at most `cap` creates. -> { created: [{ id, name, apollo_account_id, employees }], already, failed }
export async function applyOutreachRecords(supabase, { businessId, plan, dupeCtx, cap, now = new Date() }) {
  const out = { created: [], already: [], failed: [] };
  for (const item of plan.create.slice(0, cap)) {
    try {
      const r = await insertCompanyRecord(supabase, {
        businessId, userId: null, name: item.name, to: 'target', kind: 'employer', channel: OUTREACH_CHANNEL,
        evidence: `Emailed through Apollo since ${item.first_day} · ${item.emails} email${item.emails === 1 ? '' : 's'} · no record until now`,
        source: { source_kind: 'homelover_outreach', source_note: 'Apollo outreach - the account had no record' }, owner: null,
        employees: item.employees, employeesSource: 'apollo', dupeCtx, now,
      });
      if (r.already) { out.already.push({ name: item.name, ...r.already }); continue; }
      const { error } = await supabase.from('sales_targets').update({ apollo_account_id: item.apollo_account_id, source: OUTREACH_SOURCE, updated_at: now.toISOString() }).eq('business_id', businessId).eq('id', r.created.id);
      if (error) throw new Error(error.message);
      dupeCtx.targets.push({ id: r.created.id, name: item.name, status: 'researching', kind: 'employer' });
      out.created.push({ id: r.created.id, name: item.name, apollo_account_id: item.apollo_account_id, employees: item.employees, visits_matched: r.visits_matched || 0, people_moved: r.people_moved || 0 });
    } catch (e) { out.failed.push({ name: item.name, error: cleanText(String(e.message || e), 200) }); }
  }
  return out;
}
