import { filedText } from '../../../../utils/filedText';
import { goalsApi } from '../goalsApi';
import { triggerSync } from '../../salesApi';

// facade-v1 P4 - the one runner behind every feed verb, for Needs attention and Settings › Connections alike: each verb
// calls the route its old button called (no new writer). Returns the line the surface prints after it.
export const BACKFILL_DAYS = 14; // REVISABLE (FIX visit-window-v1 W2)
const md = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

async function syncOutlook() {
  const r = await fetch('/api/microsoft/sync', { method: 'POST' });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `Outlook sync failed (${r.status})`);
  return d;
}

// id = a feed id, or 'backfill' (Site visitors, Admin). Throws with the route's own words.
export async function runFeed(businessId, id) {
  if (id === 'apollo') { await triggerSync(businessId); return 'Apollo sync: started'; }
  if (id === 'outlook') { await syncOutlook(); return 'Outlook sync: done'; }
  if (id === 'visitors') { const r = await goalsApi.visitPull(businessId, { force: true }); return r && r.ran === false ? `Site visitors: ${r.reason}` : 'Site visitors: pulled'; }
  if (id === 'backfill') {
    const r = await goalsApi.visitPull(businessId, { backfillDays: BACKFILL_DAYS });
    return r.ran ? `Backfilled ${md(r.window.window_start)}–${md(r.window.window_end)}: ${r.counts.companies} compan${r.counts.companies === 1 ? 'y' : 'ies'} · ${r.counts.signals} new signal${r.counts.signals === 1 ? '' : 's'}` : `Site visitors: ${r.reason}`;
  }
  if (id === 'visitor_people') {
    const r = await goalsApi.visitPeoplePull(businessId, { force: true });
    const c = r.counts || {};
    return r.ran ? `Visitor people: ${c.contacts} contact${c.contacts === 1 ? '' : 's'} on the list · ${filedText(c)} · ${c.created} compan${c.created === 1 ? 'y' : 'ies'} created` : `Visitor people: ${r.reason}`;
  }
  if (id === 'tidy') { await goalsApi.runTidy(businessId, { force: true }); return 'Tidy: done'; }
  if (id === 'headcount') { const r = await goalsApi.headcountFill(businessId, {}); return r.ran ? `Headcounts: ${r.line} · ${r.credits || 0} credits` : `Headcounts: ${r.reason}`; }
  if (id === 'visitor_email') {
    const r = await goalsApi.teamEmailSendNow(businessId);
    return `Visitor email: ${r.status === 'sent' ? `sent to ${r.recipients} recipient${r.recipients === 1 ? '' : 's'}` : `${r.status}${r.error ? ` — ${r.error}` : ''}`}`;
  }
  throw new Error(`${id} has no control`);
}

// N6 - "Sync all stale": the server's plan, run one feed at a time (each is its own route); headcounts only when an Admin
// ticked the box. -> { ran: [label], skipped: [{ label, why }], at }. A feed that throws is skipped with its reason.
export async function syncAllStale(businessId, plan, { headcounts = false } = {}) {
  const ran = [], skipped = [...plan.skip];
  const run = headcounts ? [...plan.run, { id: 'headcount', label: 'Headcounts' }] : plan.run;
  for (const f of run) {
    try { await runFeed(businessId, f.id); ran.push(f.label); }
    catch (e) { skipped.push({ id: f.id, label: f.label, why: e.message }); }
  }
  return { ran, skipped, at: new Date().toISOString() };
}

export const planWords = (plan, { headcounts = false } = {}) => {
  const run = [...plan.run.map(f => f.label), ...(headcounts ? ['Headcounts'] : [])];
  const skip = plan.skip.map(f => `${f.label} (${f.why})`);
  return [run.length ? `runs ${run.join(' · ')}` : 'nothing stale to run', skip.length ? `skips ${skip.join(' · ')}` : null].filter(Boolean).join(' · ');
};
export const doneWords = r => [`Ran ${r.ran.length}${r.ran.length ? `: ${r.ran.join(' · ')}` : ''}`, r.skipped.length ? `Skipped ${r.skipped.length}: ${r.skipped.map(s => `${s.label} — ${s.why}`).join(' · ')}` : null].filter(Boolean).join(' · ');

export const timeWords = iso => {
  if (!iso) return 'never';
  const d = new Date(iso), now = new Date();
  const mins = Math.round((now - d) / 60e3);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60 && d.getDate() === now.getDate()) return `${Math.round(mins / 60)} h ago`;
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};
// The one mono "last …" line a feed carries (drawer + Connections).
export function feedLast(s) {
  if (s.status === 'not_connected') return 'not connected';
  if (s.id === 'outlook' && s.grant_broken) return 'the grant needs reconnecting';
  if (s.status === 'failed' && s.error) return s.error;
  const word = { visitors: 'last pull', visitor_people: 'last pull', apollo: 'last sync', outlook: 'last sync', call_notes: 'last note' }[s.id] || 'last run';
  return s.last_at ? `${word} ${timeWords(s.last_at)}` : 'no run yet';
}
export const STATUS_WORD = { ok: 'OK', stale: 'Stale', failed: 'Failed', running: 'Running', not_connected: 'Not connected' };
export const isBroken = s => s.status === 'stale' || s.status === 'failed';
