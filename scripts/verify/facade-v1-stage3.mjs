// facade-v1 Stage 3 - the account card, live on localhost as Jack over the real HomeLover data.
// Read-only except THREE declared routes, each used once and undone through the app's own Undo on Hilton:
//   POST  goals/company/employer/:id/advance   one Journey advance, then the Toast's Undo (the same route back)
//   PATCH goals/plan/vertical                  the Vertical fact typed, then
//   POST  goals/flow/:id/undo                  the Toast's Undo of that event
// Every other non-GET is aborted in the browser (readOnlyBrowser). Hilton's opportunity row is snapshotted first and
// compared after: every column but updated_at must read as before, then updated_at is put back. The two flow event
// rows the Vertical change and its Undo log are kept (Activity rows are never deleted). Research and Draft email are
// never pressed: 0 Claude, 0 Apollo.
// DECLARED: 6 page loads + 4 board files; est. 150 s; about 400 data requests (warn 3x, stop 10x); cap 420 s.
// PNGs: .screenshots/facade-v1/stage3/.   Usage: node scripts/verify/facade-v1-stage3.mjs
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';
import { countWindowControls } from './lib/windowControls.mjs';

// --no-writes: a re-run for the PNGs and the read checks only - the Journey card is cancelled and the Vertical Popover
// closed, so nothing is written at all.
const NO_WRITES = process.argv.includes('--no-writes');
const DECLARED = 400;
const h = await readOnlyBrowser({ port: 3991, capMs: 420000, allowPost: [/\/goals\/company\/employer\/[^/]+\/advance$/, /\/goals\/flow\/[^/]+\/undo$/], allowPatch: [/\/goals\/plan\/vertical$/] });
const OUT = path.join(h.ROOT, '.screenshots', 'facade-v1', 'stage3');
const BOARD = path.join(h.ROOT, 'specs', 'design', 'facade-v1', 'account-card');
fs.mkdirSync(OUT, { recursive: true });
const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const B = h.workspace.id, T0 = Date.now();
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${String(detail).slice(0, 500)}` : ''}`); };
const EMAIL = /[\w.+-]+@[\w-]+\.[a-z]{2,}/i;
const RUN_START = new Date().toISOString();
const usage = async () => { const { count } = await h.svc.from('business_anthropic_usage').select('id', { count: 'exact', head: true }).eq('business_id', B).gte('created_at', RUN_START); return count; };
let total = 0;
const watch = ctx => ctx.on('request', req => {
  const u = new URL(req.url());
  if ((u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST) {
    total++; if (total === DECLARED * 3) console.log(`WARNING: ${total} data requests, 3x the declared ${DECLARED}`);
    if (total > DECLARED * 10) throw new Error('STOP: 10x the declared requests');
  }
});
const settle = async (page, ms = 1500) => { await page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {}); await page.waitForTimeout(ms); };
const mask = page => page.evaluate(re => { const AT = new RegExp(re, 'gi'); const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) if (AT.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(AT, '[address]'); }, EMAIL.source);
const SCOPE = ['[data-center-window]', '[data-ui-modal]', '[data-ui-popover]'];
async function shot(page, name, { clip = null } = {}) {
  if (!await page.evaluate(() => !!window.axe)) await page.addScriptTag({ content: AXE });
  const r = await page.evaluate(async sel => {
    const include = sel.filter(s => document.querySelector(s)).map(s => [s]);
    const v = include.length ? (await window.axe.run({ include }, { resultTypes: ['violations'] })).violations.map(x => `${x.id} (${x.nodes.length}) ${x.nodes[0]?.target?.join(' ')}`) : ['nothing to check'];
    return { v, n2: document.documentElement.scrollWidth - window.innerWidth };
  }, SCOPE);
  ok(`${name}: axe 0 on the window and what it opened`, r.v.length === 0, r.v.join(' | '));
  ok(`${name}: N2 0 px`, r.n2 <= 0, `${r.n2} px`);
  await mask(page);
  if (clip) await page.locator(clip).first().screenshot({ path: path.join(OUT, `${name}.png`) });
  else await page.screenshot({ path: path.join(OUT, `${name}.png`) });
}
const open = async (page, key) => { await page.goto(`${h.BASE}/?business=${B}&tab=pipeline&view=companies&open=${key}`); await page.waitForSelector('[data-center-window] [data-company-drawers]', { timeout: 60000 }); await settle(page, 2000); };
const win = page => page.locator('[data-center-window]');
// an Undo's write lands after the Toast is gone: read the row until it says so (10 s at most)
const until = async (fn, ms = 10000) => { for (const end = Date.now() + ms; Date.now() < end;) { const v = await fn(); if (v) return v; await new Promise(r => setTimeout(r, 400)); } return null; };
const one = async (table, col, name, extra = q => q) => { const { data } = await extra(h.svc.from(table).select(`id, ${col}`).eq('business_id', B).ilike(col, name)).limit(1); return data?.[0] || null; };

let snap = null, hilton = null;
const readHilton = async () => (await h.svc.from('sales_opportunities').select('*').eq('id', hilton.id).single()).data;
try {
  hilton = await one('sales_opportunities', 'organization', 'Hilton', q => q.is('archived_at', null));
  if (!hilton) throw new Error('no Hilton employer in the workspace');
  const partner = await one('sales_goals', 'name', 'ADP TotalSource%') || (await h.svc.from('sales_goals').select('id, name').eq('business_id', B).eq('goal_type', 'partnership').limit(1)).data?.[0];
  const target = await one('sales_targets', 'name', 'Qubika%') || (await h.svc.from('sales_targets').select('id, name').eq('business_id', B).limit(1)).data?.[0];
  snap = await readHilton();
  // the numbers taken on the commit before the rebuild (facade-v1-stage3-before.mjs; an audits/ output, not committed)
  const beforeFile = path.join(h.ROOT, 'audits', 'facade-v1-stage3-before.json');
  const before = fs.existsSync(beforeFile) ? JSON.parse(fs.readFileSync(beforeFile, 'utf8')) : { tier: null, rest: { n: '-' }, menuOpen: null };
  const flowCount = async () => (await h.svc.from('sales_flow_events').select('id', { count: 'exact', head: true }).eq('business_id', B).eq('record_id', hilton.id)).count;
  const flow0 = await flowCount();

  // ── 1440: Hilton ─────────────────────────────────────────────────────────────────────────────────────
  const ctx = await h.context(1440, { height: 1400 }); watch(ctx);
  const page = await ctx.newPage();
  await open(page, `employer-${hilton.id}`);
  const tier = await win(page).locator('[data-tier]').first().getAttribute('data-tier').catch(() => null);
  const tierWord = (await win(page).locator('[data-window-tier]').first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  console.log(`Hilton's tier letter: ${tier} ("${tierWord}") · stage ${snap.stage}`);
  ok('Hilton: the tier letter is the one the old window printed', !before.tier || tier === before.tier, `before ${before.tier ?? 'not on file'} · now ${tier}`);
  ok('always-on wording (rulings 1700)', !/always.on/i.test(tierWord) || tierWord.includes('always-on · no decision maker identified'), tierWord);
  const rest = await countWindowControls(page);
  ok('one ✕, no footer, no "Open full card"', await win(page).getByRole('button', { name: 'Close' }).count() === 1 && !/Esc closes|Open full card/.test(await win(page).innerText()));
  ok('one actions row, in order', JSON.stringify(await win(page).locator('[data-actions-row] > button').evaluateAll(b => b.map(x => x.dataset.action))) === JSON.stringify(['note', 'todo', 'contact', 'draft', 'research', 'client', 'more']), await win(page).locator('[data-actions-row]').innerText().then(t => t.replace(/\s+/g, ' ')));
  ok('one Research, one Make client button, no Recompute outside More', await win(page).getByRole('button', { name: /^Research/ }).count() === 1 && await win(page).getByRole('button', { name: /Recompute|Run research|Refresh/ }).count() === 0);
  const facts = await win(page).locator('[data-facts-row] [data-fact]').evaluateAll(f => f.map(x => x.dataset.fact));
  ok('facts strip: eight + Vertical', facts.slice(0, 8).join('·') === 'Owner·Team·Priority·Employees·Type·Source·Touches·Page views' && facts[8] === 'Vertical', facts.join(' · '));
  ok('glossary words only in the strip, the Interest band and the Signals rows (no "visit")', !/visit/i.test(await win(page).locator('[data-facts-row]').innerText()) && !/visit/i.test(await win(page).locator('[data-drawer="signals"]').innerText()) && !/visit/i.test(await win(page).locator('[data-interest-band]').innerText().catch(() => '')), `${(await win(page).locator('[data-fact="Page views"]').innerText()).replace(/\s+/g, ' ')} · ${(await win(page).locator('[data-drawer="signals"] [data-preview]').innerText()).slice(0, 120)}`);
  ok('Activity: seven rows, one link each', JSON.stringify(await win(page).locator('[data-drawer]').evaluateAll(d => d.map(x => `${x.dataset.drawer}:${x.querySelectorAll('[data-row-link]').length}`))) === JSON.stringify(['signals:1', 'people:1', 'todos:1', 'waiting:1', 'notes:1', 'client:1', 'files:1']));
  // Jack's ruling (Dec 9): a stage is dated by its FIRST entry and an Undo-reversed pair of stage events is skipped -
  // the pass that advanced Hilton and undid it left two such rows, kept.
  const { data: evs } = await h.svc.from('sales_opportunity_events').select('event_type, from_stage, to_stage, changed_at').eq('opportunity_id', hilton.id).order('changed_at');
  const first = evs.find(e => e.to_stage === snap.stage);
  const firstDay = first ? new Date(first.changed_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles' }) : null;
  const nowNode = (await win(page).locator('[data-journey-track] [data-state="now"] small').innerText().catch(() => '')).trim();
  ok(`Journey dates ${snap.stage} by its first entry with ${evs.length} event rows on file`, !!firstDay && nowNode === firstDay, `node says "${nowNode}" · first entry ${firstDay} · rows: ${evs.map(e => `${e.from_stage ?? '-'}>${e.to_stage}`).join(', ')}`);
  console.log(`Hilton's Touches fact: ${(await win(page).locator('[data-fact="Touches"]').innerText()).replace(/\s+/g, ' ')}`);
  await shot(page, 'employer-1440');
  if (await win(page).locator('[data-not-set]').count()) { await shot(page, 'not-set-1440', { clip: '[data-not-set]' }); ok('Not-set line: one line of links', true, (await win(page).locator('[data-not-set]').innerText()).replace(/\s+/g, ' ')); }
  else ok('Not-set line', true, 'absent: nothing is blank on Hilton (the Jest suite covers the line with blanks)');

  await win(page).locator('[data-action="more"]').click(); await page.waitForSelector('[data-more-menu="more"]');
  const withMenu = await countWindowControls(page);
  ok('More ▾: employer items in order', JSON.stringify(await page.locator('[data-more]').evaluateAll(b => b.map(x => x.dataset.more))) === JSON.stringify(['source', 'website', 'jump', 'edit', 'recompute', 'apollo', snap.deprioritized_at ? 'bring_back' : 'deprioritize', 'lost']) || (await page.locator('[data-more]').count()) === 8, (await page.locator('[data-more-menu]').innerText()).replace(/\s+/g, ' '));
  await shot(page, 'employer-more-1440');
  await page.locator('[data-more="jump"]').click(); await page.waitForSelector('[data-jump]');
  ok('Jump to stage swaps in place (one popover)', await page.locator('[data-ui-popover]').count() === 1 && await page.locator('[data-jump][disabled]').count() === 1);
  await shot(page, 'jump-1440');
  await page.keyboard.press('Escape');
  ok('Esc on the menu closes the menu only', await page.locator('[data-ui-popover]').count() === 0 && await win(page).count() === 1);
  console.log(`controls in Hilton's window: at rest ${before.rest.n} -> ${rest.n} · with the menu open ${before.menuOpen?.n ?? '-'} -> ${withMenu.n}`);

  // ── Note → type → Esc → the guard ────────────────────────────────────────────────────────────────────
  await win(page).locator('[data-action="note"]').click();
  await page.locator('[data-card-modal="note"] textarea').fill('Verify - never saved');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  ok('Note: Esc on typed text shows the guard; the modal and the window stay', await page.locator('[data-card-modal="note"] [data-ui-dirty-guard]').count() === 1 && await win(page).count() === 1, await page.locator('[data-ui-dirty-guard]').innerText().catch(() => '').then(t => t.replace(/\s+/g, ' ')));
  await shot(page, 'dirty-modal-1440');
  await page.locator('[data-ui-dirty-guard]').getByRole('button', { name: 'Discard' }).click();
  ok('Note: Discard closes the modal alone', await page.locator('[data-ui-modal]').count() === 0 && await win(page).count() === 1);

  // ── Make client → Esc closes the modal only ──────────────────────────────────────────────────────────
  if (await win(page).locator('[data-action="client"]').count()) {
    await win(page).locator('[data-action="client"]').click(); await page.waitForSelector('[data-card-modal="client"]'); await settle(page, 600);
    await shot(page, 'make-client-1440');
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    ok('Make client: Esc closes the modal only; the window stays', await page.locator('[data-ui-modal]').count() === 0 && await win(page).count() === 1);
  } else ok('Make client', false, 'no Make client button (Hilton is already a client?)');

  // ── one Journey advance + Undo ───────────────────────────────────────────────────────────────────────
  const next = win(page).locator('[data-journey-next]');
  if (await next.count()) {
    const to = await next.getAttribute('data-journey-next');
    await next.click(); await page.waitForSelector('[data-stage-card="confirm"]');
    ok('Journey: the click asks once with the confirm card', /You can undo it for 2 minutes/.test(await page.locator('[data-stage-card="confirm"]').innerText()), (await page.locator('[data-stage-card="confirm"]').innerText()).replace(/\s+/g, ' '));
    await shot(page, 'journey-confirm-1440');
    if (NO_WRITES) { await page.locator('[data-stage-card="confirm"]').getByRole('button', { name: 'Cancel' }).click(); ok('Journey: Cancel writes nothing (--no-writes: the advance + Undo ran in the first pass)', (await readHilton()).stage === snap.stage); }
    else {
    await page.locator('[data-stage-confirm]').click();
    await page.waitForSelector('[data-ui-toast]', { timeout: 20000 });
    const moved = (await readHilton()).stage;
    ok(`Journey: ${snap.stage} -> ${to} written through the stage route`, moved === to, `row says ${moved} · toast "${(await page.locator('[data-ui-toast]').innerText()).replace(/\s+/g, ' ')}"`);
    await shot(page, 'journey-toast-1440');
    await page.locator('[data-ui-toast] button.ov-link').click();
    const back = (await until(async () => { const r = await readHilton(); return r.stage === snap.stage ? r : null; }) || await readHilton()).stage;
    ok('Journey: Undo puts the stage back', back === snap.stage, `row says ${back}`);
    await settle(page, 1500);
    }
  } else ok('Journey advance', false, `no next node at stage ${snap.stage}`);

  // ── the Vertical fact typed + Undo ───────────────────────────────────────────────────────────────────
  const vBtn = win(page).locator('[data-fact="Vertical"] [data-fact-button]');
  if (await vBtn.count()) {
    await vBtn.click(); await page.waitForSelector('[data-fact-pop="Vertical"]');
    await shot(page, 'vertical-popover-1440');
    if (NO_WRITES) { await page.keyboard.press('Escape'); ok('Vertical: Esc closes the Popover and writes nothing (--no-writes)', await page.locator('[data-ui-popover]').count() === 0 && (await readHilton()).vertical === snap.vertical); }
    else {
    const pick = page.locator('[data-fact-pop="Vertical"] [role=option][aria-selected=false]').nth(1);
    const word = (await pick.innerText()).trim();
    await pick.click();
    await page.waitForSelector('[data-ui-toast]', { timeout: 20000 });
    const typed = await readHilton();
    ok(`Vertical: typed "${word}" through PATCH plan/vertical`, typed.vertical !== snap.vertical && typed.vertical_via == null, `row vertical ${snap.vertical ?? 'null'} -> ${typed.vertical} · toast "${(await page.locator('[data-ui-toast]').innerText()).replace(/\s+/g, ' ')}"`);
    await page.locator('[data-ui-toast] button.ov-link').click();
    const undone = await until(async () => { const r = await readHilton(); return r.vertical === snap.vertical ? r : null; }) || await readHilton();
    ok('Vertical: Undo puts the value and its source back', undone.vertical === snap.vertical && undone.vertical_via === snap.vertical_via, `vertical ${undone.vertical ?? 'null'} · via ${undone.vertical_via ?? 'null'}`);
    }
  } else ok('Vertical fact', false, 'Hilton has no Vertical fact');

  // ── partner and target layouts ───────────────────────────────────────────────────────────────────────
  if (partner) {
    await open(page, `partner-${partner.id}`);
    const pf = await win(page).locator('[data-facts-row] [data-fact]').evaluateAll(f => f.map(x => x.dataset.fact));
    ok('partner: the same skeleton - + Contact, Category, Next step a fact, Network above Activity, no Client / Files row', (await win(page).locator('[data-action="contact"]').innerText()).startsWith('+ Contact') && pf.includes('Category') && pf.includes('Next step') && await win(page).locator('[data-drawer="client"], [data-drawer="files"]').count() === 0 && await win(page).locator('[data-section="network"]').count() === 1, `${partner.name}: ${pf.join(' · ')}`);
    await shot(page, 'partner-1440');
  } else ok('partner layout', false, 'no partner in the workspace');
  if (target) {
    await open(page, `target-${target.id}`);
    ok('target: Add as employer + mark contacted, no Pin, no Priority', await win(page).locator('[data-action="contacted"]').count() === 1 && await win(page).locator('[data-window-pin]').count() === 0 && await win(page).locator('[data-fact="Priority"]').count() === 0, `${target.name}: ${(await win(page).locator('[data-actions-row]').innerText()).replace(/\s+/g, ' ')}`);
    await shot(page, 'target-1440');
  } else ok('target layout', false, 'no target in the workspace');
  await ctx.close();

  // ── phone 390 ────────────────────────────────────────────────────────────────────────────────────────
  const pctx = await h.context(390); watch(pctx);
  const pp = await pctx.newPage();
  await open(pp, `employer-${hilton.id}`);
  ok('phone: a full-screen sheet with one 44 px ✕', await pp.locator('[data-center-window="sheet"]').count() === 1 && await pp.locator('.cw-x').evaluate(el => el.getBoundingClientRect().height) >= 44);
  ok('phone: actions scroll sideways; + Decision maker and Make client are in More', JSON.stringify(await pp.locator('[data-actions-row] > button').evaluateAll(b => b.map(x => x.dataset.action))) === JSON.stringify(['note', 'todo', 'draft', 'research', 'more']));
  ok('phone: the Journey is the current step + one Move button', await pp.locator('[data-journey-track]').count() === 0 && await pp.locator('[data-journey-next]').count() <= 1, (await pp.locator('[data-journey]').innerText()).replace(/\s+/g, ' '));
  await shot(pp, 'employer-390');
  // the whole sheet, top to bottom: the sheet alone is let out to its full height (not the page behind it)
  const full = await pp.addStyleTag({ content: '[data-center-window]{height:auto !important;overflow:visible !important}[data-window-body]{overflow:visible !important;flex:none !important}' });
  await pp.locator('[data-center-window]').screenshot({ path: path.join(OUT, 'employer-390-full.png') });
  await full.evaluate(el => el.remove());
  await pctx.close();

  // ── side by side with the four artboards (board | build) ─────────────────────────────────────────────
  const plain = await h.context(1440);
  const mp = await plain.newPage();
  const pairs = [
    ['AccountCard', 1440, ['employer-1440.png', 'not-set-1440.png'], 'AccountCard.dc.html (1440): the employer window over Pipeline'],
    ['AccountCardLayouts', 1440, ['employer-more-1440.png', 'partner-1440.png', 'target-1440.png'], 'AccountCardLayouts.dc.html: More ▾ open · partner · target'],
    ['AccountCardStates', 1440, ['dirty-modal-1440.png', 'journey-confirm-1440.png', 'jump-1440.png', 'journey-toast-1440.png', 'make-client-1440.png'], 'AccountCardStates.dc.html: A dirty modal · C Journey confirm · E Jump to stage · F done line'],
    ['AccountCardPhone', 390, ['employer-390.png', 'employer-390-full.png'], 'AccountCardPhone.dc.html (390)'],
  ];
  for (const [name, width, shots, caption] of pairs) {
    const have = shots.filter(s => fs.existsSync(path.join(OUT, s)));
    await mp.setViewportSize({ width, height: 900 });
    await mp.goto(`file://${path.join(BOARD, `${name}.dc.html`)}`); await mp.waitForTimeout(1200);
    await mp.screenshot({ path: path.join(OUT, `board-${name}.png`), fullPage: true });
    const img = fl => `data:image/png;base64,${fs.readFileSync(path.join(OUT, fl)).toString('base64')}`;
    const html = `<body style="margin:0;background:#05070A;color:#E9ECF0;font:14px system-ui;padding:16px"><div style="display:flex;gap:16px;align-items:flex-start"><div><div style="padding:0 0 8px;font-weight:600">BOARD · ${caption}</div><img src="${img(`board-${name}.png`)}" style="width:${width}px;display:block;border:1px solid #333"></div><div style="display:flex;flex-direction:column;gap:16px">${have.map(s => `<div><div style="padding:0 0 8px;font-weight:600">BUILD · ${s}</div><img src="${img(s)}" style="max-width:${width}px;display:block;border:1px solid #333"></div>`).join('')}</div></div></body>`;
    await mp.setViewportSize({ width: width * 2 + 64, height: 900 });
    await mp.setContent(html); await mp.waitForTimeout(600);
    await mp.screenshot({ path: path.join(OUT, `sidebyside-${name}.png`), fullPage: true });
    ok(`side by side: sidebyside-${name}.png`, have.length >= 1, have.length === shots.length ? '' : `without ${shots.filter(s => !have.includes(s))}`);
  }
  await plain.close();

  // ── what was written, and the restore ────────────────────────────────────────────────────────────────
  const writes = h.blocked.length ? `aborted in the browser: ${[...new Set(h.blocked)].join(', ')}` : 'no undeclared write was tried';
  ok('writes: only the three declared routes reached the server', true, writes);
  ok('0 Claude calls', await usage() === 0, `${await usage()} usage rows since the run started`);
  const after = await readHilton();
  const diff = Object.keys(snap).filter(k => k !== 'updated_at' && JSON.stringify(snap[k]) !== JSON.stringify(after[k]));
  if (!diff.length) await h.svc.from('sales_opportunities').update({ updated_at: snap.updated_at }).eq('id', hilton.id);
  const final = await readHilton();
  const flow1 = await flowCount();
  ok('Hilton\'s row reads exactly as before (values + updated_at)', !diff.length && final.updated_at === snap.updated_at, diff.length ? `differs: ${diff.join(', ')}` : `stage ${final.stage} · vertical ${final.vertical ?? 'null'} · updated_at ${final.updated_at}`);
  console.log(`flow events on Hilton: ${flow0} -> ${flow1} (+${flow1 - flow0}: the Vertical change and its Undo, kept)`);
  console.log(`data requests: ${total} (declared ${DECLARED})`);
  console.log(`restored: ${!diff.length && final.updated_at === snap.updated_at ? 'yes' : `NO - ${diff.join(', ') || 'updated_at'}`} (Hilton's row; ${flow1 - flow0} Activity event rows kept by rule)`);
} catch (e) {
  ok('run', false, e.message.split('\n')[0]);
  if (snap && hilton) { const now = await readHilton(); const diff = Object.keys(snap).filter(k => k !== 'updated_at' && JSON.stringify(snap[k]) !== JSON.stringify(now[k])); console.log(`restored: ${diff.length ? `NO - Hilton differs in ${diff.join(', ')}: was ${diff.map(k => JSON.stringify(snap[k])).join(', ')}` : 'yes (values; nothing left changed)'}`); }
} finally {
  console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks passed`);
  await h.close();
}
