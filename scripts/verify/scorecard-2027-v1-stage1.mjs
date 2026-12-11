// scorecard-2027-v1 Stage 1 - live on localhost as Jack over the real HomeLover data, through the real routes.
// Default run = READ-ONLY: the state, the import's diff for inbox/weekly_targets_2027.csv (a POST that writes nothing),
// the gauges + eight measures for the week of Nov 30, the export. 0 writes.
// --apply = the two declared KEPT writes, once each: ONE import of the file (the diff printed before, the event row
// after) and ONE write-now for the week of Nov 30 (asked without confirm first - a 409 that writes nothing - then
// confirmed); the eight rows print beside the Stage 0 figures. Nothing is restored: these rows are the product's.
// 0 Claude, 0 Apollo (the local server has no Apollo key), 0 sends.
// DECLARED: 1 page load; 6 route calls (read-only) or 9 (--apply); each gauges / write call reads the funnel read set
// once (about 50 SELECTs, about 10 s); est. 60 s; cap 240 s. Rows written with --apply: up to 63 target rows, up to 32
// imported actuals, up to 7 read actuals, 2 events.
// Usage: node scripts/verify/scorecard-2027-v1-stage1.mjs [--apply]
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';

const APPLY = process.argv.includes('--apply');
const WEEK = '2026-11-30';
const STAGE0 = { emails_delivered: 110, accounts_touched: 75, replies: 0, first_meetings: 0, high_intent_lives: 403900 };
const h = await readOnlyBrowser({ port: 3993, capMs: 240000, allowPost: [/\/goals\/weekly-targets\/(import|write-now)$/] });
const B = h.workspace.id, T0 = Date.now();
const api = `/api/sales/${B}/goals/weekly-targets`;
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`); };
const count = async t => (await h.svc.from(t).select('id', { count: 'exact', head: true }).eq('business_id', B)).count;
const counts = async () => `targets ${await count('sales_weekly_targets')} · actuals ${await count('sales_weekly_actuals')} · events ${await count('sales_weekly_events')}`;
const num = n => (n == null ? 'none' : Number(n).toLocaleString('en-US'));
let writes = 0;
try {
  const csv = fs.readFileSync(path.join(h.ROOT, 'inbox', 'weekly_targets_2027.csv'), 'utf8');
  console.log(`mode: ${APPLY ? 'APPLY (one import, one write-now)' : 'read-only'} · file lines ${csv.trim().split('\n').length} · before: ${await counts()}`);
  const ctx = await h.context(1440);
  const page = await ctx.newPage();
  await page.goto(`${h.BASE}/?business=${B}`, { waitUntil: 'networkidle' });
  const call = (url, method = 'GET', body = null) => page.evaluate(async ([u, m, b]) => {
    const r = await fetch(u, { method: m, headers: b ? { 'Content-Type': 'application/json' } : undefined, body: b ? JSON.stringify(b) : undefined });
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
    return { status: r.status, json, text };
  }, [url, method, body]);

  const state = await call(api);
  ok('GET weekly-targets answers', state.status === 200, `weeks ${state.json?.weeks} · with actuals ${state.json?.weeks_with_actuals} · closed week ${state.json?.closed_week} (rows ${state.json?.closed_week_rows})`);

  const dry = await call(`${api}/import`, 'POST', { csv, filename: 'weekly_targets_2027.csv' });
  ok('the import shows its diff and writes nothing', dry.status === 200 && dry.json.applied === false, dry.status === 200 ? '' : dry.text.slice(0, 300));
  if (dry.status === 200) console.log(`    DIFF BEFORE: ${dry.json.line} · TOTAL rows skipped ${dry.json.diff.total_skipped} · "Actual:" values to import ${dry.json.diff.actuals_imported} (kept ${dry.json.diff.actuals_kept} · in an open week, skipped ${dry.json.diff.actuals_open_skipped})\n    new weeks: ${dry.json.new[0] || 'none'} .. ${dry.json.new[dry.json.new.length - 1] || 'none'}`);
  ok('a file with a column taken out is refused by name', (await call(`${api}/import`, 'POST', { csv: csv.replace(',Registered users,', ','), filename: 'x.csv' })).json?.column === 'Registered users');

  if (APPLY) {
    const done = await call(`${api}/import`, 'POST', { csv, filename: 'weekly_targets_2027.csv', apply: true }); writes += 1;
    ok('ONE import applied', done.status === 200 && done.json.applied === true, done.status === 200 ? done.json.line : done.text.slice(0, 300));
    const { data: ev } = await h.svc.from('sales_weekly_events').select('id, kind, detail, by_user, origin, at, undone_at').eq('business_id', B).eq('kind', 'import_targets').order('at', { ascending: false }).limit(1);
    console.log(`    EVENTS ROW AFTER: ${JSON.stringify({ ...ev[0], by_user: ev[0].by_user === h.owner.userId ? 'Jack' : 'someone else' })}`);
    ok('the import is one event by Jack', ev.length === 1 && ev[0].by_user === h.owner.userId && !ev[0].undone_at);
    const again = await call(`${api}/import`, 'POST', { csv, filename: 'weekly_targets_2027.csv' });
    ok('the same file again would change nothing', again.json?.diff.new === 0 && again.json?.diff.changed === 0 && again.json?.diff.actuals_imported === 0, again.json?.line);
  }

  const g = await call(`${api}/gauges?week=${WEEK}`);
  ok('GET gauges for the week of Nov 30', g.status === 200 && g.json.gauges.length === 6, g.status === 200 ? '' : g.text.slice(0, 300));
  const live = Object.fromEntries((g.json?.measures || []).map(m => [m.measure, m]));
  for (const [m, want] of Object.entries(STAGE0)) ok(`${m} = the Stage 0 figure`, live[m]?.value === want, `${num(live[m]?.value)} vs ${num(want)}`);
  ok('no Fortune 500 list = no figure, never 0', live.fortune500_reached?.value == null && live.fortune500_reached?.text === 'No list yet');
  console.log(`    first meetings detail: ${JSON.stringify(live.first_meetings?.detail)}\n    high-intent detail: ${JSON.stringify(live.high_intent_lives?.detail)}`);
  for (const x of g.json?.gauges || []) console.log(`    ${x.key} ${x.label}: ${num(x.actual)} / ${x.target == null ? x.text || 'no target' : num(x.target)}${x.pct == null ? '' : ` · ${x.pct} %`} · ${x.text && x.target != null ? x.text : x.colour}`);

  if (APPLY) {
    const ask = await call(`${api}/write-now`, 'POST', { week: WEEK });
    ok('write-now asks first when the week has rows (nothing written)', ask.status === 409 && ask.json.code === 'confirm', ask.json?.error);
    const done = await call(`${api}/write-now`, 'POST', { week: WEEK, confirm: true }); writes += 1;
    ok('ONE write-now for the week of Nov 30', done.status === 200, done.status === 200 ? `written ${done.json.written.map(r => r.measure).join(', ')} · not written ${JSON.stringify(done.json.not_written)}` : done.text.slice(0, 300));
    const { data: rows } = await h.svc.from('sales_weekly_actuals').select('measure, value, source').eq('business_id', B).eq('week_start', WEEK);
    const by = Object.fromEntries(rows.map(r => [r.measure, r]));
    console.log('    THE EIGHT ROWS, week of Nov 30 - stored | Stage 0');
    for (const m of ['emails_delivered', 'accounts_touched', 'replies', 'first_meetings', 'high_intent_lives', 'lives_signed', 'fortune500_reached', 'linkedin_tasks']) {
      console.log(`      ${m.padEnd(20)} ${by[m] ? `${num(by[m].value)} (${by[m].source})` : 'no row'} | ${m in STAGE0 ? num(STAGE0[m]) : m === 'lives_signed' ? '0 (0 clients)' : m === 'fortune500_reached' ? 'no flag, no list' : 'not written by Prospector (the file says 150)'}`);
    }
    ok('the five Stage 0 figures are the stored read rows', Object.entries(STAGE0).every(([m, v]) => by[m]?.source === 'read' && Number(by[m].value) === v));
    ok('no Fortune 500 row and no LinkedIn row written by the writer', !by.fortune500_reached && by.linkedin_tasks?.source !== 'read');
  }

  const out = await call(`${api}/export.csv`);
  const lines = out.text.trim().split('\n');
  ok('the export answers in the file\'s shape', out.status === 200 && lines[0].startsWith('Week,Week starting,Quarter,') && lines[lines.length - 1].startsWith('TOTAL,'), `${lines.length} lines`);
  if (APPLY) ok('the export carries every week of the file + TOTAL', lines.length === csv.trim().split('\n').length, `${lines.length} vs ${csv.trim().split('\n').length}`);
  ok('no request was refused by the browser guard', h.blocked.length === 0, h.blocked.join(', '));
  console.log(`after: ${await counts()}`);
} finally {
  await h.close();
  console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks · ran ${Math.round((Date.now() - T0) / 1000)} s (declared 60 s) · writes ${writes} (${APPLY ? 'declared 2, kept' : 'declared 0'}) · Claude 0 · Apollo 0 · sends 0`);
  process.exit(checks.every(Boolean) ? 0 : 1);
}
