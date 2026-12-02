// facade-v1 Stage 0 - the shell after the rebuild, measured the way AUDIT facade-v1 measured it before (this is that
// audit's crawl, trimmed: no click pass, no company window). Read-only: localhost as Jack over the real HomeLover data
// through readOnlyBrowser (every non-GET to /api, /proxy and Supabase is aborted in the browser - the page-open POST
// among them, which is how the run sees that a nav click files one; schedulers off; no Apollo key). 0 writes.
//   node scripts/verify/facade-v1-stage0.mjs <outDir> <declared> [--before <dir of the audit's crawl-final-<w>.json>]
//        [--board <dir of KitV2Screen.dc.html>] [--only id,id] [--widths 1440,390]
// <declared> = the data-request total declared BEFORE the run; the run warns at 3x and STOPS at 10x.
// Data request = any request to localhost /api or /proxy, or to the Supabase host. Static assets are not counted.
// Per screen and width: cold-load requests, visible controls, sideways scroll (N2), axe on the shell (the nav, the
// header, any open overlay primitive) and a PNG in .screenshots/facade-v1-stage0/.
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';

const OUT = process.argv[2], DECLARED = Number(process.argv[3]);
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const ONLY = arg('--only')?.split(','), BEFORE = arg('--before'), BOARD = arg('--board');
const NAME = 'facade-v1-stage0.json';
const WIDTHS = arg('--widths') ? arg('--widths').split(',').map(Number) : [1440, 390];
if (!OUT || !DECLARED) { console.log('usage: crawl.mjs <outDir> <declared>'); process.exit(1); }
const STOP = DECLARED * 10, WARN = DECLARED * 3;
const h = await readOnlyBrowser({ port: 3994, capMs: 3000000 });
const B = h.workspace.id, T0 = Date.now();
if (!/homelover/i.test(h.workspace.name)) { console.log('ABORT: the sales workspace is not HomeLover'); await h.close(); process.exit(1); }
const SHOTS = path.join(h.ROOT, '.screenshots', 'facade-v1-stage0');
const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
fs.mkdirSync(SHOTS, { recursive: true }); fs.mkdirSync(OUT, { recursive: true });
const log = m => console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${m}`);

let total = 0, warned = false, stopped = false, cur = [], flying = 0;
const norm = u => u.pathname.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id').replace(/\/\d{3,}(?=\/|$)/g, '/:n');
const open = new Set();
const closeReq = req => { if (open.delete(req)) flying = Math.max(0, flying - 1); };
const watch = ctx => { ctx.on('requestfinished', closeReq); ctx.on('requestfailed', closeReq); ctx.on('request', req => {
  const u = new URL(req.url());
  const data = (u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST;
  if (!data) return;
  flying++; open.add(req);
  total++; cur.push(`${req.method()} ${u.host === h.SUPA_HOST ? 'supabase:' : ''}${norm(u)}`);
  if (total > WARN && !warned) { warned = true; log(`WARNING: ${total} data requests, over 3x the declared ${DECLARED}`); }
  if (total > STOP) stopped = true;
}); };
const settle = async (page, quiet = 1500, max = 45000) => { const t = Date.now(); let last = -1, since = Date.now(); while (Date.now() - t < max) { if (cur.length !== last || (flying > 0 && Date.now() - t < 12000)) { last = cur.length; since = Date.now(); } else if (Date.now() - since > quiet) return; await page.waitForTimeout(250); } };

// Runs in the page: mask addresses, then list every visible interactive element.
const INVENTORY = () => {
  const AT = /[^\s"<>()]+@[^\s"<>()]+\.[a-z]{2,}/gi;
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let masked = 0;
  for (let n = w.nextNode(); n; n = w.nextNode()) if (AT.test(n.nodeValue)) { n.nodeValue = n.nodeValue.replace(AT, '[address]'); masked++; }
  for (const el of document.querySelectorAll('input, textarea')) if (AT.test(el.value || '')) { el.value = el.value.replace(AT, '[address]'); masked++; }
  const SEL = 'button, a[href], select, input:not([type=hidden]), textarea, summary, [role=button], [role=tab], [role=link], [role=checkbox], [role=switch], [role=menuitem], [role=option], [role=radio], [contenteditable=true], th[aria-sort], [tabindex]:not([tabindex="-1"])';
  const vw = window.innerWidth, vh = window.innerHeight;
  const clean = s => String(s || '').replace(AT, '[address]').replace(/\s+/g, ' ').trim().slice(0, 70);
  const seen = new Set(), out = [];
  for (const el of document.querySelectorAll(SEL)) {
    if (seen.has(el)) continue; seen.add(el);
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    if (r.width === 0 || r.height === 0 || cs.visibility === 'hidden' || cs.display === 'none') continue;
    let blocks = [], overlay = null, rowed = false;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const d = [...p.attributes].filter(a => a.name.startsWith('data-') && !/^data-(key|id|testid|open|count|size|source|layout|state)$/.test(a.name)).map(a => a.name.slice(5));
      if (d.length && blocks.length < 3) blocks.push(d[0]);
      if (!overlay && (p.matches('[data-drawer], [data-center-window], [role=dialog], [role=menu], [role=listbox], [data-attention-drawer], [data-shell-panel]') || getComputedStyle(p).position === 'fixed')) overlay = p.getAttribute('aria-label') || [...p.attributes].find(a => a.name.startsWith('data-'))?.name || p.className?.toString().slice(0, 30) || 'fixed';
      if (p.tagName === 'TR' || p.tagName === 'LI' || p.getAttribute('role') === 'row') rowed = true;
    }
    const lab = clean(el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || el.getAttribute('title') || el.value || el.getAttribute('name'));
    // reachable = some scroll brings it into the viewport: off to the side with no scrollable ancestor = not reachable.
    let offX = r.right <= 0 || r.left >= vw, scrollX = false;
    if (offX) for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if ((o === 'auto' || o === 'scroll') && p.scrollWidth > p.clientWidth) { scrollX = true; break; } }
    let covered = false;
    if (!offX && r.top >= 0 && r.bottom <= vh) { const t = document.elementFromPoint(Math.min(vw - 1, Math.max(0, r.left + r.width / 2)), r.top + r.height / 2); covered = !!t && t !== el && !el.contains(t) && !t.contains(el); }
    out.push({ tag: el.tagName.toLowerCase(), role: el.getAttribute('role') || '', type: el.getAttribute('type') || '', label: lab, block: blocks.reverse().join(' > '), overlay: overlay || '', rowed, disabled: el.disabled || el.getAttribute('aria-disabled') === 'true',
      w: Math.round(r.width), h: Math.round(r.height), offX: offX && !scrollX, needsScrollX: offX && scrollX, clipped: !offX && (r.left < -1 || r.right > vw + 1), covered, font: parseFloat(cs.fontSize) });
  }
  const fixed = [...document.querySelectorAll('[data-drawer], [data-center-window], [role=dialog], [data-attention-drawer], [data-shell-more], [data-person-detail]')].map(p => { const r = p.getBoundingClientRect(); return r.width ? { what: p.getAttribute('aria-label') || [...p.attributes].find(a => a.name.startsWith('data-'))?.name, w: Math.round(r.width), h: Math.round(r.height), share: Math.round(100 * Math.min(vw, r.width) * Math.min(vh, r.height) / (vw * vh)) } : null; }).filter(Boolean);
  const words = s => (s.trim().match(/\S+/g) || []).length;
  return { controls: out, masked, sideways: Math.max(0, document.documentElement.scrollWidth - vw), overlays: fixed, words: words(document.querySelector('main')?.innerText || ''), title: document.querySelector('h1')?.innerText?.slice(0, 60) || '' };
};

const q = s => `${h.BASE}/?business=${B}&${s}`;
const click = async (page, sel, opt = {}) => { const l = typeof sel === 'string' ? page.locator(sel).first() : sel; await l.waitFor({ state: 'visible', timeout: opt.timeout || 15000 }); await l.click(); };
const more = async (page, w) => { if (w < 900) await click(page, '[data-shell-morebtn]'); };
const nav = id => async (page, w) => { await more(page, w); await click(page, `[data-nav-item="${id}"]`); };
const settingsItem = id => async (page, w) => { await more(page, w); await click(page, '[data-nav-item="settings"]'); await click(page, `[data-settings-item="${id}"]`); };
const SCREENS = [
  ['home', 'tab=dashboard&view=overview'], ['dashboard-email', 'tab=dashboard&view=analytics'], ['dashboard-scorecard', 'tab=dashboard&view=scorecard'],
  ['dashboard-sources', 'tab=dashboard&view=sources'], ['dashboard-calls', 'tab=dashboard&view=calls'], ['dashboard-funnel', 'tab=dashboard&view=funnel'], ['dashboard-plan', 'tab=dashboard&view=plan'],
  ['today', 'tab=actions'],
  ['pipeline-top-targets', 'tab=pipeline&view=top-targets'], ['pipeline-companies', 'tab=pipeline&view=companies'], ['pipeline-companies-visitors', 'tab=pipeline&view=companies&channel=website_visit'],
  ['pipeline-clients', 'tab=pipeline&view=clients'], ['pipeline-map', 'tab=pipeline&view=priorities'], ['pipeline-people', 'tab=pipeline&view=people'], ['pipeline-partners', 'tab=pipeline&view=partners'], ['pipeline-campaigns', 'tab=pipeline&view=campaigns'],
  ['settings-team-emails', 'tab=settings&view=team-emails'], ['settings-funnel-model', 'tab=settings&view=funnel-model'], ['settings-company-context', 'tab=settings&view=company-context'], ['settings-plan', 'tab=settings&view=plan'],
  ['settings-voice-profile', 'tab=actions', settingsItem('voice-profile')], ['settings-connections', 'tab=actions', settingsItem('connections')],
  ['admin-team', 'tab=actions', settingsItem('team')], ['admin-switches', 'tab=actions', settingsItem('switches')],
  ['overlay-needs-attention', 'tab=actions', async page => { await click(page, '[data-attention-button] button'); await page.waitForSelector('[data-attention-drawer]'); }],
  ['overlay-add-todo', 'tab=actions', async page => { await click(page, '[data-add-todo]'); }],
  ['overlay-scout-window', 'tab=actions', async (page, w) => { if (w < 900) await click(page, '[data-shell-centre]'); else await click(page, '[data-shell-star]'); }],
  ['overlay-search-panel', 'tab=actions', async (page, w) => { if (w < 900) await click(page, '[data-shell-centre]'); else await click(page, '[data-shell-search] input'); }],
  ['overlay-account-menu', 'tab=actions', async (page, w) => { if (w < 900) { await click(page, '[data-shell-morebtn]'); await click(page, '[data-shell-more] button[aria-expanded]:last-of-type'); } else await click(page, '[aria-label^="Account menu"]'); }],
  ['overlay-workspace-switcher', 'tab=actions', async (page, w) => { if (w < 900) { await click(page, '[data-shell-morebtn]'); await click(page, '[data-shell-more] .sh-wscard'); } else await click(page, '[aria-label^="Workspace:"]'); }],
  ['overlay-more-sheet', 'tab=actions', async (page, w) => { if (w < 900) await click(page, '[data-shell-morebtn]'); else throw new Error('phone only'); }],
];

const results = [];
try {
  for (const width of WIDTHS) {
    const ctx = await h.context(width); watch(ctx);
    for (const [id, query, step] of SCREENS) {
      if (ONLY && !ONLY.includes(id)) continue;
      if (id === 'overlay-more-sheet' && width >= 900) continue; // More is the phone shell's
      if (stopped) break;
      const page = await ctx.newPage(); page.setDefaultTimeout(60000);
      // In this harness a tab opened after the first re-seeds the session and the page loads itself a second time, so
      // the boot reads are counted per document load, not per screen.
      let docs = 0; page.on('request', req => { if (req.isNavigationRequest() && req.frame() === page.mainFrame()) docs++; });
      const errs = []; page.on('pageerror', e => errs.push(e.message.split('\n')[0].slice(0, 160)));
      cur = []; flying = 0; open.clear(); const blockedAt = h.blocked.length; const rec = { id, width };
      try {
        await page.goto(q(query)); await page.waitForSelector('[data-shell]', { timeout: 60000 }); await settle(page);
        rec.loadRequests = cur.slice(); cur = []; rec.docs = docs;
        if (step) { await step(page, width); await settle(page, 1200, 30000); rec.stepRequests = cur.slice(); cur = []; }
        await page.waitForFunction(() => !/Loading\.\.\.|Loading…/.test(document.querySelector('main')?.innerText || ''), null, { timeout: 25000 }).catch(() => {});
        await settle(page, 1200, 20000);
        if (step) cur = (rec.stepRequests = (rec.stepRequests || []).concat(cur), []);
        const inv = await page.evaluate(INVENTORY);
        Object.assign(rec, inv);
        rec.shell = await page.evaluate(() => ({ nav: [...document.querySelectorAll('[data-shell-nav] [data-nav-item]')].map(e => e.getAttribute('data-nav-item')), subtabs: [...document.querySelectorAll('[data-sales-subviews] [role=tab]')].map(e => e.innerText.trim()), account: [...document.querySelectorAll('[data-account-item]')].map(e => e.getAttribute('data-account-item')) }));
        await page.addScriptTag({ content: AXE });
        rec.axe = await page.evaluate(async () => { const parts = [...document.querySelectorAll('[data-shell-nav], [data-shell-header], [data-ui-popover], [data-ui-modal], [data-ui-toast-host]')]; return parts.length ? (await window.axe.run(parts, { resultTypes: ['violations'] })).violations.map(v => `${v.id} (${v.nodes.length}) ${v.nodes[0].target.join(' ')}`) : ['no shell element found']; });
        // the shell scrolls inside <main>: grow the viewport to the page's full length for the shot (pages only, not overlays), then put it back
        const vp = page.viewportSize();
        const tall = await page.evaluate(() => { const m = document.querySelector('main'); return Math.min(16000, window.innerHeight + Math.max(0, (m ? m.scrollHeight - m.clientHeight : 0), document.documentElement.scrollHeight - window.innerHeight)); });
        const grow = !step || /^(settings-|admin-)/.test(id);
        if (grow && tall > vp.height + 20) { await page.setViewportSize({ width: vp.width, height: tall }); await page.waitForTimeout(900); await page.evaluate(() => { const AT = /[^\s"<>()]+@[^\s"<>()]+\.[a-z]{2,}/gi; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) if (AT.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(AT, '[address]'); }); }
        rec.shotHeight = grow ? tall : vp.height;
        await page.screenshot({ path: path.join(SHOTS, `${id}-${width}.png`), fullPage: true, animations: 'disabled' });
        if (grow && tall > vp.height + 20) { await page.setViewportSize(vp); await page.waitForTimeout(300); }
      } catch (e) { rec.error = e.message.split('\n')[0].slice(0, 200); await page.screenshot({ path: path.join(SHOTS, `${id}-${width}.png`), fullPage: true, animations: 'disabled' }).catch(() => {}); }
      rec.errors = errs; rec.blocked = h.blocked.slice(blockedAt);
      results.push(rec);
      log(`${id} @ ${width}: load ${rec.loadRequests?.length ?? '-'} · step ${rec.stepRequests?.length ?? '-'} · controls ${rec.controls?.length ?? '-'} · blocked ${rec.blocked.length} · total ${total}/${DECLARED}${rec.error ? ` · ERROR ${rec.error}` : ''}`);
      await page.close();
      fs.writeFileSync(path.join(OUT, NAME), JSON.stringify({ declared: DECLARED, total, stopped, blocked: h.blocked, results }, null, 1));
    }
    await ctx.close();
    if (stopped) { log(`STOPPED: ${total} data requests passed 10x the declared ${DECLARED}`); break; }
  }
  // board | build: the kit's own screen beside the shell on Today, one PNG per width.
  if (BOARD && !stopped) for (const width of WIDTHS) {
    const built = path.join(SHOTS, `today-${width}.png`);
    if (!fs.existsSync(built)) continue;
    const ctx = await h.context(width), page = await ctx.newPage();
    await page.goto(`file://${path.resolve(BOARD, 'KitV2Screen.dc.html')}`); await page.waitForTimeout(1200);
    const board = (await page.screenshot({ animations: 'disabled' })).toString('base64');
    await page.setViewportSize({ width: width * 2 + 16, height: page.viewportSize().height });
    await page.setContent(`<body style="margin:0;display:flex;gap:16px;background:#000;align-items:flex-start"><img src="data:image/png;base64,${board}" width="${width}"><img src="data:image/png;base64,${fs.readFileSync(built).toString('base64')}" width="${width}"></body>`);
    await page.screenshot({ path: path.join(SHOTS, `board-vs-build-${width}.png`), fullPage: true });
    log(`board | build @ ${width}: ${path.join(SHOTS, `board-vs-build-${width}.png`)}`);
    await ctx.close();
  }
} finally {
  fs.writeFileSync(path.join(OUT, NAME), JSON.stringify({ declared: DECLARED, total, stopped, blocked: h.blocked, results }, null, 1));
  log(`DONE: ${total} data requests against a declared ${DECLARED} (${(total / DECLARED).toFixed(2)}x) · blocked writes ${h.blocked.length} · screens ${results.length}`);
  await h.close();
}

const before = {};
if (BEFORE) for (const w of WIDTHS) { const p = path.join(BEFORE, `crawl-final-${w}.json`); if (fs.existsSync(p)) for (const r of JSON.parse(fs.readFileSync(p, 'utf8')).results) before[`${r.id}@${r.width}`] = r; }
let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${cond || !detail ? '' : ` - ${detail}`}`); };
const n = a => (a ? a.length : '-');
console.log('\nscreen @ width | load requests before -> after | controls before -> after | sideways px | axe');
for (const r of results) { const b = before[`${r.id}@${r.width}`]; console.log(`${r.id} @ ${r.width} | ${n(b?.loadRequests)} -> ${n(r.loadRequests)} | ${n(b?.controls)} -> ${n(r.controls)} | ${r.sideways ?? '-'} | ${n(r.axe)}`); }
const sum = (rs, k) => rs.reduce((t, r) => t + (r?.[k]?.length || 0), 0), paired = results.filter(r => before[`${r.id}@${r.width}`]);
console.log(`\ntotals over the ${paired.length} screens measured both times: load requests ${sum(paired.map(r => before[`${r.id}@${r.width}`]), 'loadRequests')} -> ${sum(paired, 'loadRequests')} · controls ${sum(paired.map(r => before[`${r.id}@${r.width}`]), 'controls')} -> ${sum(paired, 'controls')}\n`);
const wide = results.filter(r => r.width >= 900 && !r.error), today = wide.find(r => r.id === 'today'), home = wide.find(r => r.id === 'home'), menu = wide.find(r => r.id === 'overlay-account-menu');
ok('no screen failed to load', results.every(r => !r.error), results.filter(r => r.error).map(r => `${r.id}@${r.width}: ${r.error}`).join(' | '));
ok('no page error', results.every(r => !r.errors?.length), results.filter(r => r.errors?.length).map(r => `${r.id}@${r.width}: ${r.errors[0]}`).join(' | '));
ok('N2: 0 px sideways on every screen at every width', results.every(r => r.error || r.sideways === 0), results.filter(r => r.sideways).map(r => `${r.id}@${r.width}: ${r.sideways}`).join(' | '));
ok('axe 0 on the shell on every screen', results.every(r => r.error || r.axe?.length === 0), results.filter(r => r.axe?.length).map(r => `${r.id}@${r.width}: ${r.axe.join('; ')}`).join(' | '));
ok('P1: the nav reads home · today · pipeline · settings', !!today && today.shell.nav.join(' ') === 'home today pipeline settings', today?.shell.nav.join(' '));
ok('P1: Home opens on Overview with the sub-tab bar (Overview · Email · Scorecard · Sources · Calls · Funnel · Plan)', !!home && home.shell.subtabs.join(' · ') === 'Overview · Email · Scorecard · Sources · Calls · Funnel · Plan', home?.shell.subtabs.join(' · '));
ok('P1: the account menu is Voice profile · Connections · Keyboard shortcuts · Sign out', !!menu && menu.shell.account.join(' ') === 'voice-profile connections shortcuts sign-out', menu?.shell.account.join(' '));
const meCount = r => r.loadRequests.filter(q => q === 'GET /api/me').length, membersCount = r => r.loadRequests.filter(q => /\/goals\/members$/.test(q)).length;
ok('P3: /api/me once per document load on every screen', results.every(r => r.error || meCount(r) === r.docs), results.filter(r => !r.error && meCount(r) !== r.docs).map(r => `${r.id}@${r.width}: ${meCount(r)} in ${r.docs} loads`).join(' | '));
ok('P3: goals/members once per cold load on every screen', results.every(r => r.error || membersCount(r) === 1), results.filter(r => !r.error && membersCount(r) !== 1).map(r => `${r.id}@${r.width}: ${membersCount(r)}`).join(' | '));
ok('J-4: a Settings click files one page-open (seen as the POST the read-only browser refused)', results.some(r => r.blocked?.some(b => b.endsWith('/goals/page-open'))));
ok('nothing but page-open was attempted as a write', results.every(r => (r.blocked || []).every(b => b.endsWith('/goals/page-open'))), [...new Set(results.flatMap(r => r.blocked || []).filter(b => !b.endsWith('/goals/page-open')))].join(' | '));
console.log(`\n${pass}/${pass + fail} · data requests ${total} of a declared ${DECLARED} · restored: yes (read-only: 0 writes reached the server)`);
process.exit(fail ? 1 : 0);
