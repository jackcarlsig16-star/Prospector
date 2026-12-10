// facade-v1 Stage 3 colour (Board 3 REV 3: A32-A37, K23, K24) - a live READ of Hilton's card on localhost as Jack.
// Nothing is written: every non-GET is aborted in the browser (readOnlyBrowser); Research and Draft email are never
// pressed: 0 Claude, 0 Apollo.
// DECLARED: 3 page loads (employer 1440, employer 390, one partner 1440); est. 60 s; about 200 data requests (warn 3x,
// stop 10x); cap 200 s. PNGs: .screenshots/facade-v1/stage3-colour/.   Usage: node scripts/verify/facade-v1-stage3-colour.mjs
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';

const DECLARED = 200;
const h = await readOnlyBrowser({ port: 3992, capMs: 200000 });
const OUT = path.join(h.ROOT, '.screenshots', 'facade-v1', 'stage3-colour');
fs.mkdirSync(OUT, { recursive: true });
const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const B = h.workspace.id, T0 = Date.now();
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${String(detail).slice(0, 700)}` : ''}`); };
let total = 0;
const watch = ctx => ctx.on('request', req => {
  const u = new URL(req.url());
  if ((u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST) {
    total++; if (total === DECLARED * 3) console.log(`WARNING: ${total} data requests, 3x the declared ${DECLARED}`);
    if (total > DECLARED * 10) throw new Error('STOP: 10x the declared requests');
  }
});
const EMAIL = /[\w.+-]+@[\w-]+\.[a-z]{2,}/i;
const mask = page => page.evaluate(re => { const AT = new RegExp(re, 'gi'); const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) if (AT.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(AT, '[address]'); }, EMAIL.source);
const open = async (page, key) => { await page.goto(`${h.BASE}/?business=${B}&tab=pipeline&view=companies&open=${key}`); await page.waitForSelector('[data-center-window] [data-company-drawers]', { timeout: 60000 }); await page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {}); await page.waitForTimeout(2000); };
const HEX = { signals: '#B692F6', people: '#5AA9FF', todos: '#2FD3E0', waiting: '#F08BD0', notes: '#B8D94A', client: '#3DD68C', files: '#A8B2C0' }, EMPTY = '#8A93A0';
const rgb = hex => `rgb(${hex.slice(1).match(/../g).map(x => parseInt(x, 16)).join(', ')})`;

// what the browser painted: each row's bar and count, the ground under them, the AI buttons, the Intel line
const read = page => page.evaluate(() => {
  const lum = c => { const [r, g, b] = c.match(/\d+/g).slice(0, 3).map(v => v / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ground = el => { for (let n = el; n; n = n.parentElement) { const bg = getComputedStyle(n).backgroundColor; if (bg && !/rgba\(.*, 0\)$|transparent/.test(bg)) return bg; } return 'rgb(0, 0, 0)'; };
  const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return Math.round(((hi + 0.05) / (lo + 0.05)) * 10) / 10; };
  const rows = [...document.querySelectorAll('[data-center-window] [data-drawer]')].map(d => {
    const bar = d.querySelector('[data-bar]'), count = d.querySelector('[data-count]'), bs = getComputedStyle(bar), cs = getComputedStyle(count), g = ground(count);
    return { id: d.dataset.drawer, bar: bs.backgroundColor, w: bar.offsetWidth, h: bar.offsetHeight, radius: bs.borderTopLeftRadius, text: count.textContent, ink: cs.color, ground: g, ratio: ratio(cs.color, g), rowH: d.querySelector('.cw-drrow').offsetHeight };
  });
  const ai = [...document.querySelectorAll('[data-center-window] [data-actions-row] .k2-btn')].map(b => { const e = getComputedStyle(b, '::before'); return { id: b.dataset.action, label: b.textContent.trim(), ring: e.content !== 'none' && /linear-gradient/.test(e.backgroundImage) ? e.backgroundImage : null, pad: e.paddingTop, dot: !!b.querySelector('[data-paid]'), ink: getComputedStyle(b).color, edge: getComputedStyle(b).borderTopColor }; });
  const lines = [...document.querySelectorAll('[data-center-window] hr.k2-fade')].map(l => ({ section: l.closest('[data-section],[data-company-drawers]')?.getAttribute('data-section') || 'activity', ai: l.classList.contains('k2-fade--ai'), h: l.offsetHeight }));
  return { rows, ai, lines, dots: document.querySelectorAll('[data-center-window] [data-drawer] .cw-dot').length };
});
async function axe(page, name) {
  if (!await page.evaluate(() => !!window.axe)) await page.addScriptTag({ content: AXE });
  const r = await page.evaluate(async () => ({ v: (await window.axe.run({ include: [['[data-center-window]']] }, { resultTypes: ['violations'] })).violations.map(x => `${x.id} (${x.nodes.length}) ${x.nodes[0]?.target?.join(' ')}`), n2: document.documentElement.scrollWidth - window.innerWidth }));
  ok(`${name}: axe 0 on the window (colour-contrast included)`, r.v.length === 0, r.v.join(' | '));
  ok(`${name}: N2 0 px`, r.n2 <= 0, `${r.n2} px`);
}
const RING = /rgb\(255, 138, 61\).*rgb\(226, 65, 138\).*rgb\(182, 146, 246\).*rgb\(90, 169, 255\).*rgb\(61, 214, 140\)/;
function judge(name, r, { phone = false, employer = true } = {}) {
  const want = employer ? ['signals', 'people', 'todos', 'waiting', 'notes', 'client', 'files'] : null;
  if (want) ok(`${name}: the seven Activity rows in order`, r.rows.map(x => x.id).join() === want.join(), r.rows.map(x => x.id).join(' · '));
  ok(`${name}: every row has a 3 x 16 px SQUARE bar in its section colour (K24)`, r.rows.every(x => x.bar === rgb(HEX[x.id]) && x.w === 3 && x.h === 16 && x.radius === '0px'), r.rows.map(x => `${x.id} ${x.bar} ${x.w}x${x.h} r${x.radius}`).join(' | '));
  ok(`${name}: a count is its section colour when the row holds something, the empty grey otherwise`, r.rows.every(x => x.ink === rgb(Number(x.text) > 0 ? HEX[x.id] : EMPTY)), r.rows.map(x => `${x.id} "${x.text}" ${x.ink}`).join(' | '));
  ok(`${name}: every count reads at 4.5:1 or better on its ground`, r.rows.every(x => x.ratio >= 4.5), r.rows.map(x => `${x.id} ${x.ratio}:1 on ${x.ground}`).join(' · '));
  if (phone) ok(`${name}: the rows are 52 px`, r.rows.every(x => x.rowH >= 52), r.rows.map(x => x.rowH).join(' '));
  const ringed = r.ai.filter(b => b.ring);
  ok(`${name}: the rainbow edge (1 px, five stops) is on Draft email and Research only, the paid dot inside both`, ringed.map(b => b.id).join() === 'draft,research' && ringed.every(b => RING.test(b.ring) && b.pad === '1px' && b.dot), r.ai.map(b => `${b.id}${b.ring ? ' ring' : ''}${b.dot ? ' dot' : ''}`).join(' | '));
  const green = r.ai.filter(b => b.ink === rgb('#3DD68C'));
  if (employer && !phone) ok(`${name}: Make client is the one green-edged, green-labelled button`, green.length <= 1 && (green.length === 0 ? !r.ai.some(b => b.id === 'client') : green[0].id === 'client' && /61, 214, 140/.test(green[0].edge)), green.length ? `${green[0].label} ${green[0].ink} edge ${green[0].edge}` : 'already a client: no Make client button');
  else ok(`${name}: no green-edged button in the row`, green.length === 0, green.map(b => b.id).join());
  const intel = r.lines.filter(l => l.ai);
  ok(`${name}: Intel's line is the 2 px rainbow; Activity and Fit keep the plain faded line`, intel.length <= 1 && intel.every(l => l.section === 'research' && l.h === 2) && r.lines.filter(l => !l.ai).every(l => l.h === 1), r.lines.map(l => `${l.section}${l.ai ? ' rainbow' : ''} ${l.h}px`).join(' | '));
}

try {
  const { data: [hilton] } = await h.svc.from('sales_opportunities').select('id, organization').eq('business_id', B).ilike('organization', 'Hilton').is('archived_at', null).limit(1);
  const { data: [partner] } = await h.svc.from('sales_goals').select('id, name').eq('business_id', B).eq('goal_type', 'partnership').ilike('name', 'ADP TotalSource%').limit(1);
  const ctx = await h.context(1440, { height: 1400 }); watch(ctx);
  const page = await ctx.newPage();
  await open(page, `employer-${hilton.id}`);
  const e = await read(page);
  judge('employer 1440', e);
  console.log(`coloured counts, as painted: ${e.rows.map(x => `${x.id} "${x.text}" ${x.ratio}:1`).join(' · ')}`);
  await axe(page, 'employer 1440');
  await mask(page);
  await page.locator('[data-center-window]').screenshot({ path: path.join(OUT, 'employer-1440.png') });

  if (partner) {
    await open(page, `partner-${partner.id}`);
    judge('partner 1440', await read(page), { employer: false });
    await axe(page, 'partner 1440');
    await mask(page);
    await page.locator('[data-center-window]').screenshot({ path: path.join(OUT, 'partner-1440.png') });
  } else ok('a partner to read', false, 'ADP TotalSource not found');

  const pctx = await h.context(390); watch(pctx);
  const pp = await pctx.newPage();
  await open(pp, `employer-${hilton.id}`);
  judge('employer 390', await read(pp), { phone: true });
  await axe(pp, 'employer 390');
  await mask(pp);
  await pp.screenshot({ path: path.join(OUT, 'employer-390-top.png') });
  await pp.locator('[data-company-drawers]').evaluate(el => el.scrollIntoView({ block: 'start' }));
  await pp.waitForTimeout(300);
  await pp.screenshot({ path: path.join(OUT, 'employer-390.png') });

  ok('nothing was written: no non-GET left the browser', h.blocked.length === 0, h.blocked.join(' | '));
  console.log(`data requests: ${total} (declared ${DECLARED})`);
  console.log('restored: yes (nothing written)');
} catch (err) {
  ok('run', false, err.message.split('\n')[0]);
} finally {
  console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks passed`);
  await h.close();
}
