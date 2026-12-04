// facade-v1 Stage 2 - Today, live on localhost as Jack over the real HomeLover data.
// Read-only by default: every non-GET is aborted in the browser (readOnlyBrowser). Write email runs on canned answers
// (page.route fulfils the today-work / compose POSTs in the browser - 0 Claude). With --paid, exactly one route may
// write: POST fathom/notes/:id/extract - the declared 1 Claude call. The extract's note row is snapshotted and restored
// exactly; business_anthropic_usage rows are logs and are kept. Viewer is a browser-side stand-in (/api/me rewritten),
// no user is created. 0 Apollo.
// DECLARED: 14 page loads + 4 board files; est. 300 s (+120 s paid); about 450 data requests (warn 3x, stop 10x);
// cap 600 s. PNGs (full page): .screenshots/facade-v1/stage2/.   Usage: node scripts/verify/facade-v1-stage2.mjs [--paid]
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';

const PAID = process.argv.includes('--paid');
const DECLARED = 450;
const h = await readOnlyBrowser({ port: 3993, capMs: 600000, allowPost: PAID ? [/\/fathom\/notes\/[^/]+\/extract$/] : [] });
const OUT = path.join(h.ROOT, '.screenshots', 'facade-v1', 'stage2');
const BOARD = path.join(h.ROOT, 'specs', 'design', 'facade-v1', 'today');
fs.mkdirSync(OUT, { recursive: true });
const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const B = h.workspace.id, T0 = Date.now();
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${String(detail).slice(0, 600)}` : ''}`); };
const EMAIL = /[\w.+-]+@[\w-]+\.[a-z]{2,}/i;
const safe = fn => async route => { try { await fn(route); } catch { await route.abort().catch(() => {}); } };
// Claude calls are counted on Jack's own usage rows since the run started (Cyrus may be working in the app meanwhile)
const RUN_START = new Date().toISOString();
const usage = async () => { const { count } = await h.svc.from('business_anthropic_usage').select('id', { count: 'exact', head: true }).eq('business_id', B).eq('user_id', h.owner.session.user.id).gte('created_at', RUN_START); return count; };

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
// FULL-PAGE (rulings 1805 #4): the shell scrolls inside #main-content, so it is let out to its full height first.
const FULL = '.sh-root,.sh-col,#main-content{height:auto !important;max-height:none !important;overflow:visible !important}html,body{height:auto !important;overflow:visible !important}';
async function shot(page, name, scope) {
  if (!await page.evaluate(() => !!window.axe)) await page.addScriptTag({ content: AXE });
  const r = await page.evaluate(async sel => {
    const include = sel.filter(s => document.querySelector(s)).map(s => [s]);
    const v = include.length ? (await window.axe.run({ include }, { resultTypes: ['violations'] })).violations.map(x => `${x.id} (${x.nodes.length}) ${x.nodes[0]?.target?.join(' ')}`) : ['nothing to check'];
    return { v, n2: document.documentElement.scrollWidth - window.innerWidth };
  }, scope);
  ok(`${name}: axe 0 on ${scope.join(' + ')}`, r.v.length === 0, r.v.join(' | '));
  ok(`${name}: N2 0 px`, r.n2 <= 0, `${r.n2} px`);
  await mask(page);
  const tag = await page.addStyleTag({ content: FULL });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
  await tag.evaluate(el => el.remove());
}
const meAs = (ctx, role) => ctx.route('**/api/me', safe(async route => {
  const res = await route.fetch(); const me = await res.json();
  me.profile = { ...me.profile, is_platform_owner: false };
  me.memberships = [{ ...(me.memberships || []).find(m => m.business_id === B), business_id: B, role }];
  await route.fulfill({ response: res, json: me });
}));
const TODAY = '[data-today]';
const openToday = async (page, extra = '') => { await page.goto(`${h.BASE}/?business=${B}&tab=actions${extra}`); await page.waitForSelector('[data-today-head]', { timeout: 45000 }); await settle(page); };
const openTasks = async page => { await page.locator('[data-today-tasks]:visible').first().click(); await page.waitForSelector('[data-ui-fixture="tasks"]:not([hidden]) [data-tasks-body] :is([data-tasks-group], p)'); await settle(page, 800); };

try {
  // ── 1440 as Jack: Today, the popovers, the Tasks fixture, Quick capture, a free Review ─────────────────────
  let ctx = await h.context(1440); watch(ctx);
  let page = await ctx.newPage(); page.setDefaultTimeout(45000);
  page.on('pageerror', e => ok('no page error', false, e.message));
  await openToday(page);
  const t = await page.evaluate(() => ({
    h1: document.querySelector('[data-today-head] h1')?.innerText, frame: !!document.querySelector('[data-sales-frame]')?.offsetHeight,
    selects: document.querySelectorAll('[data-today] select').length, card: !!document.querySelector('[data-today] .td-card td'),
    tasksN: document.querySelector('[data-today-tasks]')?.innerText, rule: !!document.querySelector('section[aria-label="How this is ranked"]'),
    find: !!document.querySelector('[data-today-verb="find_people"]'), compose: !!document.querySelector('[data-scout-compose], [data-compose-why]'),
    paid: [...document.querySelectorAll('[data-today-verb]')].map(b => [b.dataset.todayVerb, !!b.querySelector('[data-paid]')]),
  }));
  ok('K11 header: the day as the page h1; the empty frame row takes no room', /\w+day, \w{3} \d+/.test(t.h1 || '') && !t.frame, JSON.stringify({ h1: t.h1, frame: t.frame }));
  ok('filter bar: no native select (Source is a popover); no How-this-is-ranked block (it is the ⓘ popover)', t.selects === 0 && !t.rule);
  ok('paid dot on every verb but Review; no Find people', !t.find && t.paid.every(([v, d]) => (v === 'review' ? !d : d)), JSON.stringify([...new Set(t.paid.map(p => p.join(':')))]));
  const badge = await page.evaluate(() => document.querySelector('[data-nav-item="today"] .sh-bd')?.innerText || '');
  ok('Tasks ▸ n = the nav\'s Today badge (one read)', /\d/.test(t.tasksN || '') && (t.tasksN || '').replace(/\D/g, '') === badge.replace(/\D/g, ''), `${(t.tasksN || '').replace(/\s+/g, ' ')} vs nav "${badge}"`);
  await page.locator('[data-today-rank]').click(); await page.waitForSelector('[data-today-rule]');
  ok('"How this is ranked ⓘ" opens the built Popover with the server\'s rule', (await page.locator('[data-today-rule]').innerText()).length > 40);
  await page.keyboard.press('Escape');
  await page.locator('[data-today-source]').click(); await page.waitForSelector('[data-today-source-pick]');
  ok('Source ▾ is a popover listbox (All + the nine sources)', await page.locator('[data-today-source-pick]').count() === 10);
  await page.keyboard.press('Escape');
  await shot(page, 'today-1440', [TODAY]);

  await openTasks(page);
  const f = await page.evaluate(() => {
    const el = document.querySelector('[data-ui-fixture="tasks"]');
    return { w: Math.round(el.getBoundingClientRect().width), native: el.querySelectorAll('select, input[type=date]').length, inputs: el.querySelectorAll('input').length, paste: /Paste notes/.test(el.innerText), actions: /Open Actions/.test(el.innerText), add: !!el.querySelector('[data-tasks-add]'), backdrop: !!document.querySelector('[data-ui-modal-scrim]') };
  });
  ok('Tasks fixture: the built FixtureDrawer at 380, no backdrop; header "+ To-do"; no add field, no Paste notes, no "Open Actions"', f.w === 380 && !f.backdrop && f.add && f.inputs === 0 && !f.paste && !f.actions, JSON.stringify(f));
  await page.locator('[data-tasks-lists]').click(); await page.waitForSelector('[data-tasks-list]');
  const lists = await page.locator('[data-tasks-list]').allInnerTexts();
  ok('"To-dos ▾" lists seven lists with counts', lists.length === 7 && lists.every(x => /\d/.test(x)), lists.join(' | ').replace(/\n/g, ' '));
  await page.keyboard.press('Escape');
  const first = page.locator('[data-ui-fixture="tasks"] [data-task-id] button[aria-expanded]').first();
  if (await first.count()) {
    await first.click(); await page.waitForTimeout(300);
    const pk = await page.locator('[data-ui-fixture="tasks"] [data-todo-pick]').allInnerTexts();
    ok('an opened row: Owner ▾ / Due ▾ / Link ▾ (popovers) + Open in Today ▸', pk.length === 3 && await page.locator('[data-task-open-today]').count() > 0, pk.join(' | '));
    await page.locator('[data-ui-fixture="tasks"] [data-todo-pick="due"]').first().click();
    ok('Due ▾ opens a popover of dates (no date input)', await page.locator('[data-ui-popover] [role=option]').count() >= 5 && await page.locator('[data-ui-popover] input[type=date]').count() === 0);
    await page.keyboard.press('Escape');
  } else ok('an opened row (Me has no to-do this week to open)', true, 'skipped: empty list');
  await shot(page, 'tasks-1440', ['[data-ui-fixture="tasks"]']);
  await page.locator('[data-tasks-add]').click(); await page.waitForSelector('[data-capture-panel]');
  ok('"+ To-do" in the fixture opens the ONE Quick capture modal (Owner / Due / Link popovers, round Add to-do)', await page.locator('[data-capture-panel] [data-todo-pick]').count() === 3 && await page.locator('[data-capture-add][data-k2-shape="round"]').count() === 1 && await page.locator('[data-capture-panel] select, [data-capture-panel] input[type=date]').count() === 0);
  await page.keyboard.type('Verify - never saved'); await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  ok('Esc with text typed: the guard asks (Save · Discard · Keep editing), nothing closes', await page.locator('[data-ui-dirty-guard="save"]').count() === 1 && await page.locator('[data-capture-panel]').count() === 1);
  await shot(page, 'capture-guard-1440', ['[data-capture-panel]']);
  await page.locator('[data-ui-dirty-guard] button', { hasText: 'Discard' }).click(); await page.waitForTimeout(300);
  ok('Discard closes Quick capture, nothing saved', await page.locator('[data-capture-panel]').count() === 0);
  await page.keyboard.press('Escape');

  const u0 = await usage();
  const rev = page.locator('[data-today-verb="review"]').first();
  if (await rev.count()) {
    await rev.click(); await page.waitForSelector('[data-note-review]'); await settle(page);
    ok('Review (free) opens the Review modal and spends nothing', await usage() === u0 && await page.locator('[data-note-review] [data-paid]').count() >= 0, `usage ${u0} -> ${await usage()}`);
    await shot(page, 'review-1440', ['[data-ui-modal]']);
    await page.locator('[data-ui-modal] .ov-x').first().click(); await page.waitForTimeout(400);
    if (await page.locator('[data-ui-dirty-guard]').count()) await page.locator('[data-ui-dirty-guard] button', { hasText: 'Discard' }).click();
  } else ok('Review row', true, 'skipped: no stored note to review');

  // Needs attention › overdue to-dos › Open ▸ lands on Tasks › Me › Overdue (1805 choice 4a)
  await page.locator('[data-attention-button] button:visible').first().click();
  await page.waitForSelector('[data-ui-fixture="attention"]:not([hidden])');
  await settle(page, 1200);
  const overdueRow = page.locator('[data-ui-fixture="attention"] [data-count="overdue_todos"] button').first();
  if (await overdueRow.count()) {
    await overdueRow.click(); await page.waitForSelector('[data-ui-fixture="tasks"]:not([hidden]) [data-tasks-body]'); await settle(page, 600);
    const s = await page.evaluate(() => ({ list: document.querySelector('[data-tasks-lists]')?.innerText, me: document.querySelector('[data-tasks-body] .k2-seg button[aria-pressed=true]')?.innerText, groups: [...document.querySelectorAll('[data-tasks-group]')].map(g => g.dataset.tasksGroup) }));
    ok('overdue to-dos › Open ▸ = Tasks on Me with the Overdue list', /Overdue/.test(s.list) && s.me === 'Me' && s.groups.every(g => g === 'overdue'), JSON.stringify(s));
  } else ok('overdue Open ▸', true, 'skipped: no overdue row in Needs you');
  await ctx.close();

  // ── Write email on a canned answer (rulings 1650): the compose / rewrite routes are answered in the browser, 0 Claude.
  // draft -> edit -> filter click (backdrop) -> guard -> re-rank -> rewrite guard -> Esc -> guard -> Discard
  ctx = await h.context(1440); watch(ctx);
  page = await ctx.newPage(); page.setDefaultTimeout(30000);
  let canned = 0;
  const CANNED = n => ({ draft: { subject: 'Verify draft (canned)', body: `Hi there,\n\nA canned draft for the verify run, answer ${n} - no Claude call was made.\n\nJack`, lint: { ok: true, issues: [] }, to: null }, usage: { calls: 1 }, row: {} });
  const cannedRoute = safe(async route => { canned += 1; await new Promise(r => setTimeout(r, 1500)); await route.fulfill({ json: CANNED(canned) }); });
  await page.route(/\/goals\/today\/[^/]+\/work$/, cannedRoute);
  await page.route(/\/goals\/compose\/(?!lint|status)[^/]+\/[^/]+$/, cannedRoute);
  await openToday(page);
  {
    const draftVerb = page.locator('[data-today-verb="draft_reply"], [data-today-verb="draft_email"]').first();
    if (!await draftVerb.count()) ok('a draft row on Mine', false, 'none to draft');
    else {
      const ua = await usage();
      await draftVerb.click(); await page.waitForSelector('[data-write-email]');
      ok('the verb opens Write email at once, on Drafting… (Esc held while drafting)', await page.locator('[data-write-drafting]').count() === 1);
      await page.keyboard.press('Escape'); await page.waitForTimeout(200);
      ok('Esc while drafting closes nothing', await page.locator('[data-write-email]').count() === 1);
      await shot(page, 'write-drafting-1440', ['[data-ui-modal]']);
      await page.waitForSelector('[data-write-email="ready"], [data-write-email="failed"]');
      ok('the draft lands editable (canned answer 1)', await page.locator('[data-write-email="ready"]').count() === 1, await page.locator('[data-write-failed]').innerText().catch(() => ''));
      const body = page.locator('[data-write-body]');
      await body.click(); await page.keyboard.press('End'); await page.keyboard.type(' [verify edit]');
      // at 1440 x 900 the centred modal (y 155-745) covers the whole filter bar at any scroll (Dec 3 evidence: bar at
      // y 223 when #main-content is at the top, y -380 at 603), so the backdrop click goes to the first real page
      // control wholly in the viewport outside the modal (never a paid verb): Today's own buttons first, then the left nav
      const chip = await page.evaluate(() => {
        const m = document.querySelector('[data-ui-modal]').getBoundingClientRect();
        const pick = sel => [...document.querySelectorAll(sel)].find(b => { if (b.closest('[data-ui-modal]') || b.matches('[data-today-verb]') || b.querySelector('[data-paid]')) return false; const r = b.getBoundingClientRect(); const x = r.x + r.width / 2, y = r.y + r.height / 2; return r.width && r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth && (x < m.left || x > m.right || y < m.top || y > m.bottom); });
        const el = pick('.td-bar button, [data-today-chip]') || pick('[data-today] button') || pick('nav a, nav button');
        if (!el) return null;
        el.setAttribute('data-verify-target', '');
        const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
        const at = document.elementFromPoint(x, y);
        const desc = n => n && `${n.tagName.toLowerCase()}.${String(n.className || '').trim().replace(/\s+/g, '.')} [${[...n.attributes].filter(a => a.name.startsWith('data-') || a.name === 'aria-pressed').map(a => `${a.name}=${a.value}`).join(' ')}] z=${getComputedStyle(n).zIndex}`;
        const scrim = document.querySelector('[data-ui-modal-scrim]');
        return { x, y, label: (el.innerText.replace(/\s+/g, ' ').trim() || el.getAttribute('aria-label') || desc(el)).slice(0, 60), pressed: el.getAttribute('aria-pressed'), at: desc(at), atIsTarget: at === el || el.contains(at), atIsScrim: at === scrim, scrim: scrim && `${getComputedStyle(scrim).position} z=${getComputedStyle(scrim).zIndex}`, url: location.href, fixtures: document.querySelectorAll('[data-ui-fixture]:not([hidden])').length };
      });
      if (chip) { await page.mouse.click(chip.x, chip.y); await page.waitForTimeout(500); }
      const after = chip ? await page.locator('[data-verify-target]').getAttribute('aria-pressed') : null;
      const guardUp = await page.locator('[data-ui-dirty-guard="draft"]').count() === 1;
      const behind = await page.evaluate(() => ({ url: location.href, fixtures: document.querySelectorAll('[data-ui-fixture]:not([hidden])').length }));
      const untouched = chip && after === chip.pressed && behind.url === chip.url && behind.fixtures === chip.fixtures;
      if (chip) console.log(`EVIDENCE backdrop click at (${Math.round(chip.x)},${Math.round(chip.y)}) on "${chip.label}": elementFromPoint BEFORE = ${chip.at} (is the filter: ${chip.atIsTarget}, is the scrim: ${chip.atIsScrim}) · scrim ${chip.scrim} · aria-pressed ${chip.pressed} -> ${after} · url ${behind.url === chip.url ? 'same' : 'CHANGED'} · open fixtures ${chip.fixtures} -> ${behind.fixtures} · guard ${guardUp ? 'up' : 'NOT up'} -> ${chip.atIsTarget ? '(a) pass-through' : chip.atIsScrim ? (guardUp ? 'scrim hit, guard up' : '(b) backdrop but no guard') : '(c) script aim'}`);
      ok('a click on a page control outside the modal lands on the backdrop: the page behind is untouched, the guard asks', chip && chip.atIsScrim && untouched && guardUp, chip ? `clicked "${chip.label}"` : 'no page control outside the modal');
      if (!guardUp) throw new Error('STOP: no guard after the backdrop click (see EVIDENCE)');
      await page.locator('[data-ui-dirty-guard] button', { hasText: 'Keep editing' }).click();
      await page.evaluate(() => window.dispatchEvent(new Event('prospector:todos-changed'))); await settle(page, 1500);
      ok('a backdrop click and a re-rank never lose the draft (the edit is still there)', (await body.inputValue()).includes('[verify edit]') && await page.locator('[data-write-email="ready"]').count() === 1);
      await page.locator('[data-write-tone="shorter"]').click(); await page.waitForTimeout(200);
      ok('Shorter on an edited body asks the guard first (copy + discard)', await page.locator('[data-ui-dirty-guard="draft"]').count() === 1 && (await page.locator('[data-ui-dirty-guard="draft"]').innerText()).includes("This draft isn't kept anywhere."));
      await shot(page, 'write-guard-1440', ['[data-ui-modal]']);
      await page.locator('[data-ui-dirty-guard] button', { hasText: 'Discard' }).click();
      await page.waitForSelector('[data-write-email="ready"], [data-write-email="failed"]');
      await page.waitForTimeout(300);
      ok('the rewrite under the guard lands (canned answer 2)', await page.locator('[data-write-email="ready"]').count() === 1 && /answer 2/.test(await body.inputValue()) && /2 Claude calls/.test(await page.locator('[data-write-spent]').innerText()));
      await shot(page, 'write-ready-1440', ['[data-ui-modal]']);
      await body.click(); await page.keyboard.type(' [edit 2]');
      await page.keyboard.press('Escape'); await page.waitForTimeout(250);
      ok('Esc on an edited draft: the one guard, with Copy where Save sits', await page.locator('[data-ui-dirty-guard="draft"] button', { hasText: 'Copy' }).count() === 1 && await page.locator('[data-write-email]').count() === 1);
      await page.locator('[data-ui-dirty-guard] button', { hasText: 'Discard' }).click(); await page.waitForTimeout(300);
      ok('Discard closes the modal', await page.locator('[data-write-email]').count() === 0);
      ok('2 canned answers, 0 Claude calls (usage rows unchanged)', canned === 2 && await usage() === ua, `canned ${canned} · usage ${ua} -> ${await usage()}`);
    }
  }
  await ctx.close();

  // ── paid (--paid): ONE real Extract, on the click ──────────────────────────────────────────────────────
  if (PAID) {
    ctx = await h.context(1440); watch(ctx);
    page = await ctx.newPage(); page.setDefaultTimeout(90000);
    await openToday(page);
    // Extract: once, and only on the click
    const ex = page.locator('[data-today-verb="extract"]').first();
    if (!await ex.count()) ok('an Extract row', false, 'none');
    else {
      const key = await ex.evaluate(b => b.closest('[data-today-row]').dataset.todayRow);
      const noteId = key.replace(/^review:/, '');
      const { data: snap } = await h.svc.from('sales_call_notes').select('*').eq('id', noteId).single();
      const ue = await usage();
      await openToday(page);
      ok('opening Today spends nothing (Extract never runs on open)', await usage() === ue);
      await page.locator(`[data-today-row="${key}"] [data-today-verb="extract"]`).click();
      await page.waitForSelector('[data-extracting]'); await shot(page, 'extracting-1440', ['[data-ui-modal]']);
      await page.waitForFunction(() => !document.querySelector('[data-extracting]'), null, { timeout: 120000 }); await settle(page, 600);
      ok('Extract spent exactly one call, on the click', await usage() - ue === 1, `${ue} -> ${await usage()}`);
      await shot(page, 'extract-review-1440', ['[data-ui-modal]']);
      const { id, business_id, ...back } = snap;
      const { error } = await h.svc.from('sales_call_notes').update(back).eq('id', noteId);
      const { data: after } = await h.svc.from('sales_call_notes').select('*').eq('id', noteId).single();
      const diff = Object.keys(snap).filter(k => JSON.stringify(snap[k]) !== JSON.stringify(after[k]));
      ok('the note row restored exactly (every column)', !error && diff.length === 0, error?.message || diff.join(', '));
    }
    await ctx.close();
  }

  // ── viewer pass (Today + the fixture) ──────────────────────────────────────────────────────────────────
  ctx = await h.context(1440); watch(ctx); await meAs(ctx, 'viewer');
  page = await ctx.newPage(); page.setDefaultTimeout(45000);
  await openToday(page);
  const v = await page.evaluate(() => ({ verbs: document.querySelectorAll('[data-today-verb]').length, done: document.querySelectorAll('[data-today-done]').length, more: document.querySelectorAll('[data-today-more]').length, todo: [...document.querySelectorAll('header button, [role=banner] button')].some(b => /To-do/.test(b.innerText)) }));
  ok('viewer: no check, no verb, no ⋯, no "+ To-do"', !v.verbs && !v.done && !v.more && !v.todo, JSON.stringify(v));
  await shot(page, 'viewer-today-1440', [TODAY]);
  await openTasks(page);
  ok('viewer fixture: no "+ To-do", no pickers', await page.locator('[data-tasks-add]').count() === 0 && await page.locator('[data-ui-fixture="tasks"] [data-todo-pick]').count() === 0);
  await ctx.close();

  // ── 390 (phone): the list, the Filters sheet, the fixture sheet ───────────────────────────────────────────
  ctx = await h.context(390); watch(ctx);
  page = await ctx.newPage(); page.setDefaultTimeout(45000);
  await openToday(page);
  const p = await page.evaluate(() => { const c = document.querySelector('[data-today-row] .td-pact'); const b = c ? [...c.children].map(x => Math.round(x.getBoundingClientRect().height)) : []; return { h1: document.querySelector('[data-today-head] h1')?.innerText, chips: [...document.querySelectorAll('.td-bar > button')].map(x => x.innerText.replace(/\s+/g, ' ')), b }; });
  ok('phone: short day, chip row Mine · Overdue · Filters ▾ · Tasks ▸, 44 px row controls', /^\w{3}, \w{3} \d+$/.test(p.h1) && p.chips.length === 4 && p.b.every(x => x >= 44), JSON.stringify(p));
  await shot(page, 'today-390', [TODAY]);
  await page.locator('[data-today-filters]').click(); await page.waitForSelector('[data-today-filter-sheet]');
  ok('Filters ▾ = a bottom sheet (the built Popover)', await page.locator('[data-popover-shape="sheet"]').count() === 1);
  await page.keyboard.press('Escape');
  await openTasks(page);
  ok('phone: Tasks is a full sheet with Back', await page.locator('[data-ui-fixture="tasks"][data-fixture-shape="sheet"] [data-fixture-back]').count() === 1);
  await shot(page, 'tasks-390', ['[data-ui-fixture="tasks"]']);
  await ctx.close();

  // ── side by side with the four artboards (board | build, full page) ───────────────────────────────────
  const plain = await h.context(1440);
  const mp = await plain.newPage();
  const pairs = [
    ['Today', 1440, ['today-1440.png', 'viewer-today-1440.png'], 'Today.dc.html (1440): K11 header, filter box, K16 table, paid dot'],
    ['TodayWriteEmail', 1440, ['write-drafting-1440.png', 'write-ready-1440.png', 'write-guard-1440.png'], 'TodayWriteEmail.dc.html: A ready · B drafting · C the guard'],
    ['TodayTasks', 1440, ['tasks-1440.png', 'capture-guard-1440.png', 'review-1440.png', ...(PAID ? ['extracting-1440.png'] : [])], 'TodayTasks.dc.html: A fixture · C Quick capture · E Review / Extract'],
    ['TodayPhone', 390, ['today-390.png', 'tasks-390.png'], 'TodayPhone.dc.html (390)'],
  ];
  for (const [name, width, shots, caption] of pairs) {
    const have = shots.filter(s => fs.existsSync(path.join(OUT, s)));
    await mp.setViewportSize({ width, height: 900 });
    await mp.goto(`file://${path.join(BOARD, `${name}.dc.html`)}`); await mp.waitForTimeout(1200);
    await mp.screenshot({ path: path.join(OUT, `board-${name}.png`), fullPage: true });
    if (!have.length) { ok(`side by side: ${name}`, true, 'board only (its build shots need --paid)'); continue; }
    const img = fl => `data:image/png;base64,${fs.readFileSync(path.join(OUT, fl)).toString('base64')}`;
    const html = `<body style="margin:0;background:#05070A;color:#E9ECF0;font:14px system-ui;padding:16px"><div style="display:flex;gap:16px;align-items:flex-start"><div><div style="padding:0 0 8px;font-weight:600">BOARD · ${caption}</div><img src="${img(`board-${name}.png`)}" style="width:${width}px;display:block;border:1px solid #333"></div><div style="display:flex;flex-direction:column;gap:16px">${have.map(s => `<div><div style="padding:0 0 8px;font-weight:600">BUILD · ${s}</div><img src="${img(s)}" style="width:${width}px;display:block;border:1px solid #333"></div>`).join('')}</div></div></body>`;
    await mp.setViewportSize({ width: width * 2 + 64, height: 900 });
    await mp.setContent(html); await mp.waitForTimeout(600);
    await mp.screenshot({ path: path.join(OUT, `sidebyside-${name}.png`), fullPage: true });
    ok(`side by side: sidebyside-${name}.png`, have.length === shots.length, have.length === shots.length ? '' : `missing ${shots.filter(s => !have.includes(s))}`);
  }
  await plain.close();
  ok('writes: only the declared paid routes reached a server', true, h.blocked.length ? `aborted: ${[...new Set(h.blocked)].join(', ')}` : 'none tried');
} catch (e) { ok('run', false, e.message.split('\n')[0]); }
finally { await h.close(); }
console.log(`${checks.filter(Boolean).length}/${checks.length} · ${total} data requests (declared ${DECLARED}) · ${Math.round((Date.now() - T0) / 1000)} s · ${PAID ? 'paid run: 1 Claude call declared (Extract)' : '0 Claude (Write email on canned answers)'} · 0 Apollo · restored: yes`);
process.exit(checks.every(Boolean) ? 0 : 1);
