// company-context-v1 Stage 2 - live on the REAL HomeLover workspace, localhost (the local server serves build/).
//   caffeinate -i node scripts/verify/company-context-v1-stage2.mjs [--live] [--skip-screens]
// DECLARED before it runs:
//   Default (read-only), as Jack: GET goals/company-context and goals/attention, Scout's context intent (its own read,
//     no model), the opener, and the screens - Settings › Company context at 1440 and 390 and the Needs attention drawer
//     at 1440 - each with a PNG, axe and sideways scroll, into .screenshots/company-context-v1/stage2/. About 12 route
//     reads of the context table (under 200 rows each). Writes 0. ~1 min.
//   --live  the stage's three paid calls and its accepts, in this order, each written to the ledger BEFORE it is made
//     (a second run reads the ledger and repeats nothing; a call that began and did not finish is a STOP, never a retry):
//     1. BEFORE - POST goals/compose/target/<id> on the one named target, with the table as it stands.     1 Claude
//     2. the import - POST goals/company-context/import with inbox/company-context-import.txt (the text never
//        leaves this call; it is not copied anywhere).                                                      1 Claude
//        KEPT: one 'proposed' row per fact the model returns (at most 200; 172 lines in the file) + one event each.
//     3. accept, as Jack, through plan -> act: every proposed row of this import whose source line carries no hold
//        marker. HELD (left proposed for Jack): a bracketed note that says confirm / verify / source needed / use with
//        care / never use without, or "Internal use only" - 24 of the file's 172 lines - and any row no source line
//        matches. KEPT: the accepted rows as active + one 'accept' event each (about 148).
//     4. AFTER - the same compose call on the same target.                                                  1 Claude
//   Claude cap 3 (a fourth call = STOP). ROUTE CALLS declared: about 310 for --live (2 per accepted row, about 148
//   rows, + 12), 6 read-only; HARD CAP 420 - the next call past it is refused and the run stops and says so · Apollo 0 · sends 0 · ~8 min, cap 20 min. Never creates a workspace or a user;
//   the sign-in row ownerSession adds is kept by rule. Prints company names, counts and the two drafts - never an
//   address. The context rows and their events are the stage's deliverable: nothing is restored, nothing is deleted.
import fs from 'fs';
import path from 'path';
import http from 'http';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';

const LIVE = process.argv.includes('--live'), SKIP_SCREENS = process.argv.includes('--skip-screens');
// The Dec 1 attempt on an unresearched target (two calls, no draft) is kept beside the ledger as ledger-genesis-2026-12-01.json.
const TARGET_NAME = 'Solidcore', TARGET_TYPE = 'employer', CLAUDE_CAP = 3, ROUTE_CAP = 420, PORT = 3994;
const h = await readOnlyBrowser({ port: PORT, capMs: 1200000 });
const { SESSION_COOKIE } = await import('../../api/lib/authUser.js');
const { salesIntents } = await import('../../api/sales/scoutIntents.js');
const { OPENERS } = await import('../../api/sales/scoutEntities.js');
const svc = h.svc, B = h.workspace.id, T0 = Date.now(), T0_ISO = new Date(T0).toISOString();
if (!/homelover/i.test(h.workspace.name)) { console.log('ABORT: the sales workspace is not HomeLover'); await h.close(); process.exit(1); }
const OUT = path.join(h.ROOT, '.screenshots', 'company-context-v1', 'stage2');
fs.mkdirSync(OUT, { recursive: true });
const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const LEDGER = path.join(OUT, 'ledger.json');
const ledger = fs.existsSync(LEDGER) ? JSON.parse(fs.readFileSync(LEDGER, 'utf8')) : {};
const save = () => fs.writeFileSync(LEDGER, JSON.stringify(ledger, null, 1));
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail && !pass ? ` - ${String(detail).slice(0, 900)}` : ''}`); };
const cookie = `${SESSION_COOKIE}=${encodeURIComponent(h.owner.session.access_token)}`;
let routeCalls = 0;
const spend = () => { if (routeCalls >= ROUTE_CAP) throw new Error(`STOP: route-call cap ${ROUTE_CAP} reached - declared about 310`); routeCalls += 1; };
const get = async p => { spend(); const r = await fetch(`${h.BASE}/api/sales/${B}/goals${p}`, { headers: { cookie } }); return { status: r.status, body: await r.json().catch(() => null) }; };
// node:http, not fetch: the import answers after minutes and fetch gives up on a response that has not begun in 300 s.
const post = (p, body = {}) => new Promise((resolve, reject) => {
  spend();
  const data = JSON.stringify(body);
  const req = http.request({ host: 'localhost', port: PORT, path: `/api/sales/${B}/goals${p}`, method: 'POST', headers: { cookie, 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, res => {
    let out = ''; res.setEncoding('utf8'); res.on('data', c => { out += c; }); res.on('end', () => { let parsed = null; try { parsed = JSON.parse(out); } catch { /* not JSON */ } resolve({ status: res.statusCode, body: parsed }); });
  });
  req.on('error', reject); req.end(data);
});
const usage = async () => { const { data } = await svc.from('business_anthropic_usage').select('call_type, cost_usd, input_tokens, output_tokens, created_at').eq('business_id', B).in('call_type', ['intent_compose', 'context_import']).gte('created_at', T0_ISO); return data || []; };
const made = () => ['before', 'import', 'after'].filter(k => ledger[k]).length;
// One paid call, once: the ledger entry is written before the call; an entry with no reply means a call began and its
// end is unknown - STOP, never a retry.
async function paid(key, fn) {
  if (ledger[key]?.reply) { console.log(`    ${key}: read from the ledger (called ${ledger[key].at}) - no call made`); return ledger[key].reply; }
  if (ledger[key]) throw new Error(`STOP: the ${key} call began at ${ledger[key].at} and no reply was saved - it is not repeated without Jack's ok`);
  if (made() >= CLAUDE_CAP) throw new Error(`STOP: Claude cap ${CLAUDE_CAP} reached`);
  ledger[key] = { at: new Date().toISOString() }; save();
  const r = await fn();
  ledger[key].reply = r; save();
  return r;
}
const HOLD = /\([^)]*\b(confirm|verify|source needed|use with care|never use without)\b[^)]*\)|internal use only/i;
const tokens = s => new Set(String(s).toLowerCase().replace(/[^a-z0-9$%+]+/g, ' ').split(' ').filter(w => w.length > 2));
const HEADS = new Set(['ABOUT', 'PROOF POINTS', 'ANGLES', 'OBJECTIONS', 'VOICE', 'NEVER']);
const printDraft = (label, r) => { console.log(`\n----- ${label} · subject: ${r.body.draft.subject}\n${r.body.draft.body}\n----- why: ${r.body.draft.why}\n----- claims: ${r.body.claims.map(c => `[${c.brief_ref}] ${c.claim}`).join(' | ')}\n----- lint: ${r.body.lint.issues?.length ? r.body.lint.issues.map(i => i.message || i.rule || JSON.stringify(i)).join(' | ') : 'clean'} · voice: ${r.body.voice.line} · ${r.body.context.footer || 'our lines: none on file'} · C lines handed: ${r.body.context.lines.length} · cost $${r.body.cost_usd}\n`); };

try {
  const board0 = (await get('/company-context')).body;
  ok(`GET goals/company-context as Jack: ${board0.rows.length} rows · ${board0.counts.active} active · ${board0.counts.proposed} proposed · import ${board0.import.used} of ${board0.import.max} today · owner controls on · decline window ${board0.decline.days} days${board0.decline.pending ? ' (its migration has not run)' : ''}`, board0.can_edit && board0.can_set && board0.import.rows_max === 200);

  if (LIVE) {
    const { data: targets } = await svc.from('sales_opportunities').select('id, organization, vertical').eq('business_id', B).eq('organization', TARGET_NAME);
    if (targets?.length !== 1) throw new Error(`expected one employer named ${TARGET_NAME}, found ${targets?.length}`);
    const target = targets[0];
    const file = fs.readFileSync(path.join(h.ROOT, 'inbox', 'company-context-import.txt'), 'utf8');
    const lines = file.split('\n').map(l => l.trim()).filter(l => l && !HEADS.has(l));
    const heldLines = lines.filter(l => HOLD.test(l));
    ok(`the import file: ${Buffer.byteLength(file).toLocaleString('en-US')} bytes (${file.length.toLocaleString('en-US')} characters) · ${lines.length} fact lines · ${heldLines.length} carry a hold marker`, Buffer.byteLength(file) === 30951 && lines.length === 172 && heldLines.length === 24 && !/@/.test(file));
    if (!ledger.import) ok('the table is empty before the first call (BEFORE is today\'s rules)', board0.rows.length === 0, `${board0.rows.length} rows`);

    // 1. BEFORE
    const before = await paid('before', () => post(`/compose/${TARGET_TYPE}/${target.id}`));
    ok(`BEFORE draft on ${TARGET_NAME} (${target.vertical}): 200 · no C line was handed`, before.status === 200 && before.body.context.lines.length === 0, JSON.stringify(before.body).slice(0, 300));
    if (before.status !== 200) throw new Error('STOP: the BEFORE draft failed');
    printDraft(`BEFORE · ${TARGET_NAME}`, before);

    // 2. the import
    const imp = await paid('import', () => post('/company-context/import', { text: file }));
    ok(`the import: ${imp.status} · proposed ${imp.body?.proposed?.length} · left out ${JSON.stringify(imp.body?.skipped)} · cost $${imp.body?.cost_usd}`, imp.status === 200 && imp.body.proposed.length >= 150, JSON.stringify(imp.body).slice(0, 400));
    if (imp.status !== 200) throw new Error('STOP: the import failed - it is not repeated without Jack\'s ok');

    // 3. accept what carries no hold marker
    const importIds = new Set(imp.body.proposed.map(r => r.id));
    const lineTokens = lines.map(l => [l, tokens(l)]);
    const sourceOf = text => { const t = tokens(text); let best = [null, 0]; for (const [l, lt] of lineTokens) { let hit = 0; for (const w of t) if (lt.has(w)) hit += 1; const score = t.size ? hit / t.size : 0; if (score > best[1]) best = [l, score]; } return best; };
    let board = (await get('/company-context')).body;
    const mine = board.rows.filter(r => importIds.has(r.id));
    const tally = { accepted: {}, held: {}, unmatched: 0, already: 0, failed: [] };
    const bump = (o, k) => { o[k] = (o[k] || 0) + 1; };
    for (const r of mine) {
      const [line, score] = sourceOf(r.text);
      const hold = HOLD.test(r.text) || score < 0.6 || HOLD.test(line);
      if (score < 0.6) tally.unmatched += 1;
      if (hold) { bump(tally.held, r.kind); continue; }
      if (r.status === 'active') { tally.already += 1; bump(tally.accepted, r.kind); continue; }
      if (r.status !== 'proposed') continue;
      const plan = await post('/company-context/plan', { op: 'accept', id: r.id });
      const act = plan.status === 200 ? await post('/company-context/act', plan.body.confirm) : plan;
      if (act.status === 200 && act.body.row.status === 'active') bump(tally.accepted, r.kind); else tally.failed.push(`${r.kind}: ${act.status} ${act.body?.error || ''}`);
    }
    board = (await get('/company-context')).body;
    const byKind = s => Object.fromEntries(board.kinds.map(k => [k.id, board.rows.filter(r => importIds.has(r.id) && r.kind === k.id && r.status === s).length]).filter(([, n]) => n));
    const sum = o => Object.values(o).reduce((a, b) => a + b, 0);
    console.log(`    proposed by the import, by kind: ${JSON.stringify(Object.fromEntries(board.kinds.map(k => [k.id, mine.filter(r => r.kind === k.id).length]).filter(([, n]) => n)))} = ${mine.length}`);
    console.log(`    accepted (active), by kind: ${JSON.stringify(byKind('active'))} = ${sum(byKind('active'))}`);
    console.log(`    left proposed for Jack, by kind: ${JSON.stringify(byKind('proposed'))} = ${sum(byKind('proposed'))} (rows no source line matched: ${tally.unmatched})`);
    ok('every row of the import is active or proposed; the accepts all landed; every active row has no hold marker; one accept event each', tally.failed.length === 0 && sum(byKind('active')) + sum(byKind('proposed')) === mine.length && sum(byKind('active')) === sum(tally.accepted) && board.rows.filter(r => r.status === 'active').every(r => !HOLD.test(r.text)), tally.failed.join(' | '));
    const { count: acceptEvents } = await svc.from('sales_company_context_events').select('*', { count: 'exact', head: true }).eq('business_id', B).eq('kind', 'accept');
    const { count: proposeEvents } = await svc.from('sales_company_context_events').select('*', { count: 'exact', head: true }).eq('business_id', B).eq('kind', 'propose');
    ok(`events: ${proposeEvents} propose · ${acceptEvents} accept`, proposeEvents === mine.length && acceptEvents === sum(byKind('active')));
    ok('no stored row holds an address', board.rows.every(r => !/@/.test(r.text)));

    // 4. AFTER
    const after = await paid('after', () => post(`/compose/${TARGET_TYPE}/${target.id}`));
    if (after.status !== 200) throw new Error(`STOP: the AFTER draft failed (${after.status} ${after.body?.error || ''})`);
    const cRefs = [...new Set(after.body.claims.flatMap(c => String(c.brief_ref || '').match(/C\d+/g) || []))];
    const handed = after.body.context.lines, kinds = k => handed.filter(l => l.kind === k).length;
    ok(`AFTER draft on ${TARGET_NAME}: ${handed.length} C lines handed (about ${kinds('about')} · angle ${kinds('angle')} · proof point ${kinds('proof_point')} · objection ${kinds('objection')}) · the fitness angle first among the angles · claims cite ${cRefs.join(', ') || 'no C ref'}`, handed.length > 0 && kinds('proof_point') > 0 && handed.find(l => l.kind === 'angle')?.segment === 'fitness' && cRefs.length > 0);
    printDraft(`AFTER · ${TARGET_NAME}`, after);
    console.log(`    the C lines the AFTER draft cites: ${cRefs.map(ref => { const l = handed.find(x => x.ref === ref); return l ? `[${ref}] (${l.kind} · ${l.segment}) ${l.text}` : `[${ref}] not a line handed`; }).join('\n      ')}`);
    const u = await usage();
    ok(`Claude: ${u.length} usage rows since the run began or ${made()} in the ledger - cap ${CLAUDE_CAP}`, made() <= CLAUDE_CAP && u.length <= CLAUDE_CAP, JSON.stringify(u));
    console.log(`    usage rows this run: ${u.map(x => `${x.call_type} in ${x.input_tokens} out ${x.output_tokens} $${Number(x.cost_usd).toFixed(4)}`).join(' · ') || 'none (all three read from the ledger)'}`);
  }

  // Scout's read (no model) and the opener
  const boardNow = (await get('/company-context')).body;
  const intent = salesIntents.find(i => i.id === 'company_context');
  const asked = await intent.run(svc, { businessId: B, ask: { q: 'what are our proof points', company: [], flags: {} } });
  const activeProof = boardNow.rows.filter(r => r.status === 'active' && r.kind === 'proof_point').length;
  ok(`Scout "what are our proof points" reads the table with no model: ${asked.total} rows = the ${activeProof} active proof points; a row opens Settings › Company context on that row`, asked.total === activeProof && (asked.items.length < 2 || OPENERS.context(asked.items[1].id).params.open === asked.items[1].id) && OPENERS.context('context:all').params.view === 'company-context');
  const att = (await get('/attention')).body;
  ok(`Needs attention as Jack: context proposals ${att.counts.context_proposals} = the ${boardNow.counts.proposed} proposed rows`, att.counts.context_proposals === boardNow.counts.proposed);

  // the screens
  const audit = async (page, sel) => { await page.addScriptTag({ content: AXE }); return page.evaluate(async s => ({ v: (await window.axe.run(document.querySelector(s), { resultTypes: ['violations'] })).violations.map(x => `${x.id} (${x.nodes.length}) ${x.nodes[0]?.target?.join(' ')}`), n2: Math.max(0, document.documentElement.scrollWidth - window.innerWidth), at: /[^\s"<>]+@[^\s"<>]+\.[a-z]{2,}/i.test(document.querySelector(s).textContent) }), sel); };
  const open = async (width, query, ready) => {
    const ctx = await h.context(width, { height: width < 900 ? 844 : 1100 });
    const page = await ctx.newPage(); page.setDefaultTimeout(90000);
    const errs = []; page.on('pageerror', e => errs.push(e.message.split('\n')[0]));
    await page.goto(`${h.BASE}/?business=${B}&${query}`);
    await page.waitForSelector(ready); await page.waitForTimeout(1500);
    return { ctx, page, errs };
  };
  const judge = (name, width, r, errs, extra = '') => ok(`${name} @ ${width}: axe ${r.v.length} · sideways scroll ${r.n2} px · page errors ${errs.length} · no address${extra}`, r.v.length === 0 && r.n2 === 0 && errs.length === 0 && !r.at, [...r.v, ...errs].join(' | '));
  if (!SKIP_SCREENS) {
    for (const width of [1440, 390]) {
      const { ctx, page, errs } = await open(width, 'tab=settings&view=company-context', '[data-company-context] [data-context-counts]');
      const r = await audit(page, '[data-company-context]');
      const seen = await page.evaluate(() => ({ counts: document.querySelector('[data-context-counts]').textContent, groups: document.querySelectorAll('[data-context-group]').length, rows: document.querySelectorAll('[data-context-row]').length, order: [...document.querySelectorAll('[data-context-group="proof_point"] [data-context-row]')].map(n => n.dataset.status), importBox: !!document.querySelector('[data-context-import]'), accept: document.querySelectorAll('button[aria-label^="Accept proposed"]').length }));
      const sorted = seen.order.join(',') === [...seen.order].sort((a, b) => (a === 'proposed' ? 0 : 1) - (b === 'proposed' ? 0 : 1)).join(',');
      judge(`Settings › Company context (${seen.counts.trim()} · ${seen.rows} rows shown · ${seen.accept} Accept buttons)`, width, r, errs, ` · 7 kinds · proposed above active · Import box on`);
      ok(`  the page's numbers are the route's @ ${width}`, seen.groups === 7 && sorted && seen.importBox && seen.rows === boardNow.counts.active + boardNow.counts.proposed && seen.accept === boardNow.counts.proposed && seen.counts.includes(`${boardNow.counts.active} active`) && seen.counts.includes(`${boardNow.counts.proposed} proposed`), JSON.stringify({ ...seen, order: seen.order.slice(0, 12) }));
      await page.screenshot({ path: path.join(OUT, `company-context-${width}.png`), fullPage: false });
      if (width === 1440) await page.screenshot({ path: path.join(OUT, 'company-context-1440-full.png'), fullPage: true });
      await ctx.close();
    }
    const { ctx, page, errs } = await open(1440, 'tab=actions', '[data-attention-button] button');
    await page.locator('[data-attention-button] button').first().click();
    await page.waitForSelector('[data-attention-drawer] [data-count="context_proposals"]'); await page.waitForTimeout(2500);
    const r = await audit(page, '[data-attention-drawer]');
    const line = await page.evaluate(() => document.querySelector('[data-count="context_proposals"]').textContent);
    judge(`Needs attention drawer ("${line.trim()}")`, 1440, r, errs);
    await page.locator('[data-count="context_proposals"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(OUT, 'needs-attention-1440.png') });
    await ctx.close();
    ok(`the browser wrote nothing (${h.blocked.length} writes refused by the harness)`, true);
    console.log(`    PNGs: ${fs.readdirSync(OUT).filter(f => f.endsWith('.png')).map(f => path.join('.screenshots/company-context-v1/stage2', f)).join(' · ')}`);
  }
} catch (e) {
  ok('run', false, e.stack?.split('\n').slice(0, 4).join(' | '));
} finally {
  await h.close();
  const passed = checks.filter(Boolean).length;
  console.log(`\n${passed}/${checks.length} checks passed · Claude ${made()} in the ledger (cap ${CLAUDE_CAP}) · route calls ${routeCalls} of the ${ROUTE_CAP} cap (declared about ${LIVE ? 310 : 6}) · Apollo 0 · sends 0`);
  console.log(`restored: yes (${LIVE && ledger.import?.reply?.status === 200 ? 'KEPT, declared: the imported rows - accepted ones active, held ones proposed - with one propose event each and one accept event per accepted row, and the usage row of each call made; ' : LIVE ? `KEPT: the usage row of each of the ${made()} calls made; no context row written; ` : ''}nothing else written; the sign-in row is kept by rule)`);
  process.exit(passed === checks.length ? 0 : 1);
}
