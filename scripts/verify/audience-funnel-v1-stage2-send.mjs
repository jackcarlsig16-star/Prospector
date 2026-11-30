// audience-funnel-v1 Stage 2 - the ONE declared test send of the INVESTOR version, on PROD (the local server holds no
// Microsoft keys), as Jack (ownerSession).
// DECLARED before it runs:
//   Preflight (always, read-only, 4 reads): funnel_on exists · prod serves the Stage 2 route (GET
//     goals/account-funnel/email?version=investor = 200) · prod's Team emails state shows the funnel switch OFF, the
//     sender ready, and the sender is the signed-in owner (a test goes to the SENDING mailbox only).
//   --send  ONE POST goals/team-emails/test { kind: funnel, version: investor } to prod. Recorded in
//     .screenshots/audience-funnel-v1/stage2-send-ledger.json BEFORE it is made; a second run sends nothing.
//     Writes: ONE sales_team_email_sends row (kind funnel, test true) - kept, it is the send log. One mail, to the
//     sender's own mailbox. If any preflight check fails nothing is sent.
//   0 Claude, 0 Apollo. ~15 s, cap 90 s. Never prints an address.
//   node scripts/verify/audience-funnel-v1-stage2-send.mjs [--send]
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { ownerSession } from './lib/ownerSession.mjs';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
const { createClient } = require('@supabase/supabase-js');
const { SESSION_COOKIE } = await import('../../api/lib/authUser.js');
const { ORIGIN } = await import('../../api/sales/teamEmails/format.js');
setTimeout(() => { console.log('CAP: 90 s - aborted'); process.exit(1); }, 90000).unref();

const SEND = process.argv.includes('--send');
const svc = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const HL = (await svc.from('businesses').select('id').ilike('name', '%homelover%')).data[0].id;
const LEDGER = path.join(ROOT, '.screenshots', 'audience-funnel-v1', 'stage2-send-ledger.json');
const ledger = fs.existsSync(LEDGER) ? JSON.parse(fs.readFileSync(LEDGER, 'utf8')) : null;
const ADDRESS = /[^\s"<>]+@[^\s"<>]+\.[a-z]{2,}/i;
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${String(detail).slice(0, 400)}` : ''}`); };
const sends = async () => (await svc.from('sales_team_email_sends').select('*', { count: 'exact', head: true }).eq('business_id', HL)).count;

const owner = await ownerSession(svc);
try {
  const cookie = `${SESSION_COOKIE}=${encodeURIComponent(owner.session.access_token)}`;
  const prod = async (p, method = 'GET', body = null) => { const r = await fetch(`${ORIGIN}/api/sales/${HL}/goals${p}`, { method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
  const col = await svc.from('sales_team_email_settings').select('funnel_on').eq('business_id', HL).maybeSingle();
  ok(`migration: funnel_on exists and is ${col.data?.funnel_on}`, !col.error && col.data?.funnel_on === false, col.error?.message);
  const mail = await prod('/account-funnel/email?version=investor');
  ok(`prod serves Stage 2: GET account-funnel/email?version=investor = ${mail.status} · "${mail.body?.subject || ''}"`, mail.status === 200 && mail.body?.version === 'investor' && !ADDRESS.test(mail.body.text));
  const state = await prod('/team-emails');
  const mine = state.body?.sender?.user_id === owner.userId;
  ok(`prod Team emails: funnel switch ${state.body?.funnel_on === false ? 'OFF' : state.body?.funnel_on} · sender ready ${state.body?.ready} · the sender is the signed-in owner ${mine}${state.body?.banner ? ` · banner "${state.body.banner}"` : ''}`,
    state.status === 200 && state.body.funnel_on === false && state.body.ready === true && mine);
  const before = await sends();
  if (!SEND) console.log(`preflight only: nothing sent (send log ${before} rows)`);
  else if (ledger) ok(`send: already made ${ledger.at} (HTTP ${ledger.status} · ${ledger.result}) - not sent again`, ledger.result === 'sent');
  else if (checks.some(c => !c)) ok('send: NOT made - a preflight check failed', false);
  else {
    fs.mkdirSync(path.dirname(LEDGER), { recursive: true });
    fs.writeFileSync(LEDGER, JSON.stringify({ at: new Date().toISOString(), pending: true }, null, 1));
    const r = await prod('/team-emails/test', 'POST', { kind: 'funnel', version: 'investor' });
    const b = r.body || {};
    fs.writeFileSync(LEDGER, JSON.stringify({ at: new Date().toISOString(), status: r.status, result: b.status || b.error || null, recipients: b.recipients ?? null, version: b.version ?? null, subject: b.subject ?? null }, null, 1));
    ok(`PROD test send: HTTP ${r.status} · status ${b.status} · recipients ${b.recipients} · version ${b.version} · approached ${b.approached} · subject "${b.subject}"${b.error || b.reason ? ` · ${b.error || b.reason}` : ''}`,
      r.status === 200 && b.status === 'sent' && b.recipients === 1 && b.version === 'investor');
    ok('the reply carries no address', !ADDRESS.test(JSON.stringify(b)));
    const after = await sends();
    const row = (await svc.from('sales_team_email_sends').select('kind, test, recipients, status, error').eq('business_id', HL).order('created_at', { ascending: false }).limit(1)).data?.[0];
    ok(`send log ${before} → ${after}: the newest row is kind ${row?.kind} · test ${row?.test} · recipients ${row?.recipients} · ${row?.status}${row?.error ? ` · ${row.error}` : ''} (kept)`, after === before + 1 && row?.kind === 'funnel' && row?.test === true);
  }
} catch (e) {
  ok('run', false, e.message);
} finally {
  console.log(await owner.release());
  const passed = checks.filter(Boolean).length;
  console.log(`${passed}/${checks.length} checks passed`);
  console.log(SEND && !checks.some(c => !c) ? 'restored: yes (the one send-log row is kept by design; nothing else written)' : 'restored: yes (nothing written)');
  process.exit(passed === checks.length ? 0 : 1);
}
