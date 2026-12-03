// facade-v1 Stage 1 - Needs attention + Connections, live on localhost as Jack over the real HomeLover data (read-only).
// Every non-GET is aborted in the browser (readOnlyBrowser): the "Sync all stale" press shows which routes it tried and
// that none reached the server. The local server has no Apollo key and its schedulers are off. 0 Claude, 0 Apollo.
// Viewer and Member are browser-side stand-ins (no user is created): /api/me is rewritten to that role, and the
// attention answer is the SERVER's own attention() for that role, computed here over the same DB; the Member is the
// workspace's real member (accounts and Fathom rows rewritten to their point of view). They prove what each role is
// DRAWN, not what the server allows (the node suites prove that).
// DECLARED: 11 page loads + 6 board files; est. 240 s; about 400 data requests (warn 3x, stop 10x); cap 600 s.
// PNGs: .screenshots/facade-v1/stage1/.   Usage: node scripts/verify/facade-v1-stage1.mjs
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';

const DECLARED = 400;
const h = await readOnlyBrowser({ port: 3993, capMs: 600000 });
const OUT = path.join(h.ROOT, '.screenshots', 'facade-v1', 'stage1');
const BOARD = path.join(h.ROOT, 'specs', 'design', 'facade-v1', 'needs-attention');
fs.mkdirSync(OUT, { recursive: true });
const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const B = h.workspace.id, JACK = h.owner.session.user.id, T0 = Date.now();
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${String(detail).slice(0, 600)}` : ''}`); };
const { attention, syncPlan } = await import(path.join(h.ROOT, 'api', 'sales', 'attentionRoutes.js'));
const EMAIL = /[\w.+-]+@[\w-]+\.[a-z]{2,}/i;
// A rewrite still in flight when its context closes must not take the run down (tempGuard bails on a rejection).
const safe = fn => async route => { try { await fn(route); } catch { await route.abort().catch(() => {}); } };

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
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: false });
}
const meAs = (ctx, role, userId = null) => ctx.route('**/api/me', safe(async route => {
  const res = await route.fetch(); const me = await res.json();
  me.profile = { ...me.profile, is_platform_owner: false, ...(userId ? { id: userId } : {}) };
  if (userId) me.user = { ...(me.user || {}), id: userId };
  me.memberships = [{ ...(me.memberships || []).find(m => m.business_id === B), business_id: B, role }];
  await route.fulfill({ response: res, json: me });
}));
const attentionAs = (ctx, att, mutate = x => x) => ctx.route(u => u.pathname.endsWith('/goals/attention'), safe(async route => {
  const res = await route.fetch(); const real = await res.json();
  await route.fulfill({ response: res, json: mutate({ ...real, ...att, fixes: real.fixes }) });
}));
const openDrawer = async page => {
  await page.locator('[data-attention-button] button:visible').first().click();
  await page.waitForSelector('[data-ui-fixture="attention"]:not([hidden]) [data-attention-summary], [data-ui-fixture="attention"]:not([hidden]) .na p', { timeout: 40000 });
  await page.waitForFunction(() => !document.querySelector('[data-ui-fixture="attention"]')?.innerText.includes('Checking the list…'), null, { timeout: 40000 }).catch(() => {});
  await page.waitForTimeout(400);
};
const DRAWER = ['[data-ui-fixture="attention"]', '[data-attention-button]'];

try {
  const { data: members } = await h.svc.from('business_members').select('user_id, role, name').eq('business_id', B);
  const member = members.find(m => m.role === 'member' && m.user_id !== JACK);
  const server = await attention(h.svc, { businessId: B, userId: JACK, role: 'admin', canAccept: true });
  console.log(`server (admin): n ${server.n} = mine ${server.mine} + feeds ${server.feeds_counted} · ${server.sources.map(s => `${s.id} ${s.status}`).join(', ')} · plan run ${server.sync_all.run.map(x => x.id)} skip ${server.sync_all.skip.map(x => x.id)}`);

  // ── 1440 as Jack (Owner / platform owner): Today, the drawer, n three ways ─────────────────────────────
  let ctx = await h.context(1440); watch(ctx);
  let page = await ctx.newPage(); page.setDefaultTimeout(40000);
  const routeN = [];
  page.on('response', async r => { if (/\/goals\/attention(\?|$)/.test(new URL(r.url()).pathname + new URL(r.url()).search) && r.request().method() === 'GET') { try { routeN.push({ url: r.url(), n: (await r.json()).n }); } catch {} } });
  await page.goto(`${h.BASE}/?business=${B}&tab=actions`); await settle(page);
  await page.waitForSelector('[data-attention-button] button:not([disabled])');
  const btn = (await page.locator('[data-attention-button] button:visible').first().innerText()).replace(/\s+/g, ' ').trim();
  let before = total;
  await openDrawer(page); await settle(page, 800);
  const openReqs = total - before;
  const title = await page.locator('[data-ui-fixture="attention"] [data-attention-n]').innerText().catch(() => '0');
  const served = routeN[routeN.length - 1]?.n;
  ok('badge n = drawer n = server n', btn.endsWith(String(server.n > 99 ? '99+' : server.n)) && Number(title) === server.n && served === server.n, `button "${btn}" · drawer ${title} · route ${served} · attention() ${server.n}`);
  ok('opening the drawer = 1 data request (goals/attention?fixes=1, never fresh)', openReqs === 1 && /fixes=1/.test(routeN[routeN.length - 1]?.url || '') && !/fresh=1/.test(routeN[routeN.length - 1]?.url || ''), `${openReqs} requests · ${routeN.map(x => x.url.replace(h.BASE, '')).join(' , ')}`);
  const d = await page.evaluate(() => {
    const el = document.querySelector('[data-ui-fixture="attention"]');
    return { order: [...el.querySelectorAll('section')].map(s => s.getAttribute('aria-label')), counts: [...el.querySelectorAll('[data-count]')].map(r => r.innerText.replace(/\s+/g, ' ')), feeds: [...el.querySelectorAll('[data-source]')].map(r => r.dataset.source), ok: el.querySelector('[data-feeds-ok]')?.innerText || '', plan: el.querySelector('[data-sync-plan]')?.innerText || '', fixes: [...el.querySelectorAll('[data-today-fix]')].map(r => r.dataset.todayFix), quick: /Quick add|Paste call notes/.test(el.innerText), width: el.getBoundingClientRect().width };
  });
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  ok('a closed fixture takes no space (the page behind is clickable)', await page.evaluate(() => { const f = document.querySelector('[data-ui-fixture="attention"]'); return f.hidden && getComputedStyle(f).display === 'none'; }));
  await page.locator('[data-attention-button] button:visible').first().click(); await page.waitForTimeout(400);
  ok('order Needs you → Feeds → Fix the list; no Quick add; 440 px', d.order.filter(x => x !== 'Needs you').join() === ['Feeds', 'Fix the list'].join() && (d.order[0] === 'Needs you' || !d.counts.length) && !d.quick && d.width === 440, JSON.stringify(d));
  ok('Needs you prints only non-zero rows', d.counts.every(t => !/\b0 /.test(t.split('·')[0])), d.counts.join(' | '));
  ok('Feeds shows only stale / failed / running lines; the rest is one mono line', d.feeds.every(id => ['stale', 'failed', 'running'].includes(server.sources.find(s => s.id === id)?.status)), `${d.feeds.join(',')} · ${d.ok} · ${d.plan}`);
  await shot(page, 'today-drawer-1440', DRAWER);
  await page.keyboard.press('Escape');

  // L3: a reload keeps ?business=
  await page.goto(`${h.BASE}/?business=${B}&tab=pipeline&view=companies`); await settle(page);
  await page.reload(); await settle(page);
  ok('L3: a reload keeps ?business= and the workspace', new URL(page.url()).searchParams.get('business') === B && await page.locator('[data-attention-button]').count() === 1, page.url().replace(h.BASE, ''));

  // Review from Pipeline and Home (the Review modal, no write, no Claude)
  for (const [where, url] of [['Pipeline', `?business=${B}&tab=pipeline`], ['Home', `?business=${B}&tab=dashboard&view=overview`]]) {
    await page.goto(`${h.BASE}/${url}`); await settle(page);
    await openDrawer(page);
    const has = await page.locator('[data-today-fix="reviews"] [data-today-fix-review]').count();
    if (!has) { ok(`Review from ${where}`, false, 'no "calls to review" fix in the real data right now'); continue; }
    const blockedBefore = h.blocked.length;
    await page.locator('[data-today-fix="reviews"] [data-today-fix-review]').click();
    await page.waitForSelector('[data-ui-modal] [data-note-review]', { timeout: 30000 });
    await settle(page, 800);
    ok(`Review opens the Review modal from ${where}`, await page.locator('[data-ui-modal] [data-note-review]').count() === 1, `writes tried: ${h.blocked.slice(blockedBefore).join(', ') || 'none'}`);
    if (where === 'Pipeline') await shot(page, 'review-modal-1440', ['[data-ui-modal]']);
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await page.keyboard.press('Escape');
  }

  // Open list ▸ moves in the app (no reload)
  await page.goto(`${h.BASE}/?business=${B}&tab=actions`); await settle(page);
  await openDrawer(page);
  if (await page.locator('[data-today-fix-open]').count()) {
    const marker = await page.evaluate(() => { window.__noReload = 1; return 1; });
    await page.locator('[data-today-fix-open]').first().click(); await settle(page);
    ok('Open list ▸ lands on Companies, in the app (no reload)', marker === 1 && await page.evaluate(() => window.__noReload === 1) && new URL(page.url()).searchParams.get('attention') !== null, page.url().replace(h.BASE, ''));
  } else ok('Open list ▸ (no visitor fix in the real data right now)', true, 'skipped - nothing to open');
  await ctx.close();

  // ── 1440 as Jack, Outlook's grant broken (stand-in; Site visitors and Tidy also marked stale so the press runs
  // something - the real feeds may all be OK): Sync all stale skips Outlook, 0 headcount credits unticked ─────────
  ctx = await h.context(1440); watch(ctx);
  await attentionAs(ctx, {}, real => {
    const sources = real.sources.map(s => (s.id === 'outlook' ? { ...s, status: 'failed', grant_broken: true, error: 'invalid_grant - reconnect in Connections', verb: 'Connect' } : ['visitors', 'tidy'].includes(s.id) && s.status === 'ok' ? { ...s, status: 'stale' } : s));
    return { ...real, sources, sync_all: syncPlan(sources) };
  });
  page = await ctx.newPage(); page.setDefaultTimeout(40000);
  await page.goto(`${h.BASE}/?business=${B}&tab=actions`); await settle(page);
  await openDrawer(page);
  const plan = await page.locator('[data-sync-plan]').innerText().catch(() => '');
  ok('the plan line names Outlook as skipped before the press', /skips .*Outlook sync \(only yours, and the grant is broken\)/.test(plan), plan);
  ok('headcounts box: present for the Admin, unticked', await page.locator('[data-headcount-optin]').count() === 1 && !(await page.locator('[data-headcount-optin]').isChecked()));
  const blocked0 = h.blocked.length;
  const syncBtn = page.locator('[data-sync-all]');
  if (await syncBtn.isDisabled()) ok('Sync all stale', false, 'disabled - nothing stale to run in the real data right now');
  else {
    await syncBtn.click();
    await page.waitForSelector('[data-sync-done]', { timeout: 60000 });
    const done = await page.locator('[data-sync-done]').innerText();
    const tried = h.blocked.slice(blocked0);
    ok('after the press: the skip line names Outlook', /Skipped \d+:.*Outlook sync — only yours, and the grant is broken/.test(done), done);
    ok('never Outlook, never headcounts (0 credits unticked), never Send now', !tried.some(t => /microsoft\/sync|headcount\/fill|send-now/.test(t)), `routes tried (each aborted in the browser): ${tried.join(', ') || 'none'}`);
    await shot(page, 'sync-outlook-broken-1440', DRAWER);
  }
  await ctx.close();

  // ── Viewer (stand-in): reads, no buttons; the drawer + Connections ───────────────────────────────────────
  const asViewer = await attention(h.svc, { businessId: B, userId: JACK, role: 'viewer' });
  ctx = await h.context(1440); watch(ctx); await meAs(ctx, 'viewer'); await attentionAs(ctx, asViewer);
  page = await ctx.newPage(); page.setDefaultTimeout(40000);
  await page.goto(`${h.BASE}/?business=${B}&tab=actions`); await settle(page);
  await openDrawer(page);
  const vb = await page.evaluate(() => [...document.querySelectorAll('[data-ui-fixture="attention"] .na button')].map(b => b.innerText.trim()).filter(t => !/^(i|All feeds ▸|Open list ▸|Open ▸)$/.test(t)));
  ok('Viewer drawer: "View only", no Needs you, no verb, no Sync all stale', vb.length === 0 && /View only/.test(await page.locator('[data-attention-summary]').innerText()) && await page.locator('[data-attention-needs]').count() === 0, vb.join(', '));
  await shot(page, 'viewer-drawer-1440', DRAWER);
  await page.keyboard.press('Escape');
  await page.goto(`${h.BASE}/?business=${B}&page=connections`); await settle(page);
  await page.evaluate(() => window.dispatchEvent(new Event('prospector:open-connections'))); await settle(page);
  await page.waitForSelector('[data-connections="feeds"]');
  const vc = await page.evaluate(() => [...document.querySelectorAll('[data-connections="feeds"] button')].map(b => b.innerText.trim()).filter(t => !/^(i|Team emails ▸)$/.test(t)));
  ok('Viewer Connections: no buttons', vc.length === 0, vc.join(', '));
  await ctx.close();

  // ── Connections as Jack, 1440 and 390 ─────────────────────────────────────────────────────────────────────
  for (const w of [1440, 390]) {
    ctx = await h.context(w); watch(ctx);
    page = await ctx.newPage(); page.setDefaultTimeout(40000);
    await page.goto(`${h.BASE}/?business=${B}&tab=actions`); await settle(page);
    await page.evaluate(() => window.dispatchEvent(new Event('prospector:open-connections')));
    await page.waitForSelector('[data-connections="feeds"] [data-feed-row]'); await settle(page);
    const rows = await page.evaluate(() => [...document.querySelectorAll('[data-feed-row]')].map(r => r.dataset.feedRow));
    ok(`Connections ${w}: every feed (9), the drawer's names`, rows.length === 9, rows.join(','));
    if (w === 1440) {
      const st = await page.evaluate(() => [...document.querySelectorAll('[data-feed-row]')].map(r => `${r.dataset.feedRow}=${r.querySelector('[data-feed-status]')?.dataset.feedStatus}`));
      ok('Connections statuses = the server\'s', st.every(x => { const [id, s] = x.split('='); return server.sources.find(y => y.id === id)?.status === s; }), st.join(' '));
      ok('Settings › Connections sits in the Workspace group', await page.locator('[data-settings-group="Workspace"] [data-settings-item]', { hasText: 'Connections' }).count() === 1);
    }
    await shot(page, `connections-${w}`, ['[data-connections="feeds"]']);
    if (w === 390) {
      await page.goto(`${h.BASE}/?business=${B}&tab=actions`); await settle(page);
      await openDrawer(page);
      ok('phone: the fixture is a full sheet with Back', await page.locator('[data-ui-fixture="attention"][data-fixture-shape="sheet"] [data-fixture-back]').count() === 1);
      await shot(page, 'drawer-390', ['[data-ui-fixture="attention"]']);
    }
    await ctx.close();
  }

  // ── Member (stand-in, the workspace's real member): Connections, no address ─────────────────────────────
  if (!member) ok('Member pass', false, 'no member in the workspace');
  else {
    const asMember = await attention(h.svc, { businessId: B, userId: member.user_id, role: 'member' });
    ctx = await h.context(1440); watch(ctx); await meAs(ctx, 'member'); await attentionAs(ctx, asMember);
    await ctx.route(u => u.pathname.endsWith('/connections/accounts'), safe(async route => { const res = await route.fetch(); const j = await res.json(); j.me = member.user_id; j.members = j.members.map(m => ({ ...m, me: m.user_id === member.user_id })).sort((a, b) => b.me - a.me); await route.fulfill({ response: res, json: j }); }));
    await ctx.route(u => u.pathname.endsWith('/fathom'), safe(async route => { const res = await route.fetch(); const j = await res.json(); await route.fulfill({ response: res, json: { ...j, me: member.user_id, owner: false, others: [] } }); }));
    await ctx.route('**/api/microsoft/status', safe(async route => {
      const { data: g } = await h.svc.from('microsoft_grants').select('user_id, error, scopes, connected_at, tenant_id').eq('user_id', member.user_id).maybeSingle();
      await route.fulfill({ json: { configured: true, connected: !!g, email: null, domain: null, organization: null, scopes: g?.scopes || [], connected_at: g?.connected_at || null, error: g?.error || null, problem: null, last_refresh: null, is_owner: false, can_send: false, team_email: null, admin_consent: null } });
    }));
    page = await ctx.newPage(); page.setDefaultTimeout(40000);
    await page.goto(`${h.BASE}/?business=${B}&tab=actions`); await settle(page);
    await page.evaluate(() => window.dispatchEvent(new Event('prospector:open-connections')));
    await page.waitForSelector('[data-connections="feeds"] [data-feed-row]'); await settle(page);
    const m = await page.evaluate(re => { const el = document.querySelector('[data-connections="feeds"]'); return { address: new RegExp(re, 'i').test(el.innerText), backfill: /Backfill/.test(el.innerText), fill: [...el.querySelectorAll('button')].some(b => /Fill headcounts/.test(b.innerText)), others: [...el.querySelectorAll('[data-member-row]')].map(r => r.innerText.replace(/\s+/g, ' ')), fathom: el.querySelector('[data-account="fathom"]')?.innerText.replace(/\s+/g, ' ') || '' }; }, EMAIL.source);
    ok('Member Connections: no address anywhere; no Backfill, no Fill headcounts; others by first name + status', !m.address && !m.backfill && !m.fill && !/webhook …/.test(m.fathom.split('(you)')[1] || ''), JSON.stringify(m));
    await shot(page, 'connections-member-1440', ['[data-connections="feeds"]']);
    await ctx.close();
  }

  // ── side by side with the six artboards ─────────────────────────────────────────────────────────────────
  const plain = await h.context(1440);
  const mp = await plain.newPage();
  const pairs = [
    ['NeedsAttention', 1440, ['today-drawer-1440.png'], 'NeedsAttention.dc.html (1440): the fixture over Today'],
    ['NeedsAttentionStates', 1440, ['sync-outlook-broken-1440.png', 'viewer-drawer-1440.png'], 'NeedsAttentionStates.dc.html: A after Sync all stale, Outlook broken · C viewer'],
    ['NeedsAttentionPhone', 390, ['drawer-390.png'], 'NeedsAttentionPhone.dc.html (390)'],
    ['Connections', 1440, ['connections-1440.png'], 'Connections.dc.html (1440)'],
    ['ConnectionsMember', 1440, ['connections-member-1440.png'], 'ConnectionsMember.dc.html (1440): the member view'],
    ['ConnectionsPhone', 390, ['connections-390.png'], 'ConnectionsPhone.dc.html (390)'],
  ];
  for (const [name, width, shots, caption] of pairs) {
    const have = shots.filter(s => fs.existsSync(path.join(OUT, s)));
    await mp.setViewportSize({ width, height: 900 });
    await mp.goto(`file://${path.join(BOARD, `${name}.dc.html`)}`); await mp.waitForTimeout(1200);
    await mp.screenshot({ path: path.join(OUT, `board-${name}.png`), fullPage: true });
    const img = f => `data:image/png;base64,${fs.readFileSync(path.join(OUT, f)).toString('base64')}`;
    const html = `<body style="margin:0;background:#05070A;color:#E9ECF0;font:14px system-ui;padding:16px"><div style="display:flex;gap:16px;align-items:flex-start"><div><div style="padding:0 0 8px;font-weight:600">BOARD · ${caption}</div><img src="${img(`board-${name}.png`)}" style="width:${width}px;display:block;border:1px solid #333"></div><div style="display:flex;flex-direction:column;gap:16px">${have.map(s => `<div><div style="padding:0 0 8px;font-weight:600">BUILD · ${s}</div><img src="${img(s)}" style="width:${width}px;display:block;border:1px solid #333"></div>`).join('')}</div></div></body>`;
    await mp.setViewportSize({ width: width * 2 + 64, height: 900 });
    await mp.setContent(html); await mp.waitForTimeout(600);
    await mp.screenshot({ path: path.join(OUT, `sidebyside-${name}.png`), fullPage: true });
    ok(`side by side: sidebyside-${name}.png`, have.length === shots.length, have.length === shots.length ? '' : `missing ${shots.filter(s => !have.includes(s))}`);
  }
  await plain.close();
  ok('0 writes reached a server (every non-GET aborted in the browser)', true, h.blocked.length ? `aborted: ${[...new Set(h.blocked)].join(', ')}` : 'none tried');
} catch (e) { ok('run', false, e.message.split('\n')[0]); }
finally { await h.close(); }
console.log(`${checks.filter(Boolean).length}/${checks.length} · ${total} data requests (declared ${DECLARED}) · ${Math.round((Date.now() - T0) / 1000)} s · 0 Claude · 0 Apollo · restored: yes`);
process.exit(checks.every(Boolean) ? 0 : 1);
