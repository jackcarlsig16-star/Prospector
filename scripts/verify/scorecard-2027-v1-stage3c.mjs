// scorecard-2027-v1 Stage 3c - live on localhost as Jack over the real HomeLover data. READ-ONLY: 0 rows written, no
// Save is clicked (and the browser refuses every non-GET anyway). Settings › Plan at 1440 and 390: the ten scorecard
// settings rows under the action rows, three groups, each value against the sales_settings row in the DB (NULL = the
// code default), last changed against sales_settings_events, no Save until a value is typed, the range alert, axe 0,
// N2 0 px, a PNG of the rows. 0 Claude, 0 Apollo, 0 sends.
// DECLARED: 2 page loads (1440 + 390), about 40 browser data requests each = 80; 4 direct DB reads; est. 60 s;
// cap 230 s; warn at 3x, stop at 10x.   PNGs: .screenshots/scorecard-2027-v1/stage3c/.
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';
import { SCORECARD_ROWS, SCORECARD_DEFAULTS, SCORECARD_SETTING_KEYS } from '../../src/utils/weeklyTargets.js';

const DECLARED = 80;
const h = await readOnlyBrowser({ port: 3994, capMs: 230000 });
const B = h.workspace.id, T0 = Date.now();
const OUT = path.join(h.ROOT, '.screenshots', 'scorecard-2027-v1', 'stage3c');
fs.mkdirSync(OUT, { recursive: true });
const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`); };
const state = async () => {
  const { data: row } = await h.svc.from('sales_settings').select(SCORECARD_SETTING_KEYS.join(', ')).eq('business_id', B).maybeSingle();
  const { data: events } = await h.svc.from('sales_settings_events').select('id, key, at').eq('business_id', B).in('key', SCORECARD_SETTING_KEYS).order('at', { ascending: false });
  return { row, events };
};
let total = 0;
const isData = u => (u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST;
try {
  const before = await state();
  console.log(`before: settings ${JSON.stringify(before.row)} · scorecard events ${before.events.length}`);
  for (const width of [1440, 390]) {
    const ctx = await h.context(width, width < 900 ? { height: 2400 } : { height: 1500 });
    ctx.on('request', req => { if (!isData(new URL(req.url()))) return; total++; if (total === DECLARED * 3) console.log(`WARNING: ${total} data requests, 3x the declared ${DECLARED}`); if (total > DECLARED * 10) throw new Error('STOP: 10x the declared requests'); });
    const page = await ctx.newPage();
    await page.goto(`${h.BASE}/?business=${B}&tab=settings&view=plan`);
    await page.waitForSelector('[data-scorecard-settings] [data-row="engine_target_partners"]', { timeout: 90000 });
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(800);
    const seen = await page.evaluate(() => ({
      order: [...document.querySelectorAll('[data-weekly-targets], [data-scorecard-settings]')].map(s => (s.hasAttribute('data-weekly-targets') ? 'actions' : 'settings')),
      groups: [...document.querySelectorAll('[data-scorecard-group]')].map(g => `${g.getAttribute('data-scorecard-group')} ${g.querySelectorAll('[data-row]').length}`),
      rows: [...document.querySelectorAll('[data-scorecard-settings] [data-row]')].map(r => ({ key: r.getAttribute('data-row'), value: r.querySelector('input')?.value ?? null, changed: r.querySelector('[data-row-changed]').textContent, says: r.children[0].children[1].textContent, label: r.querySelector('label').textContent })),
      saves: [...document.querySelectorAll('[data-scorecard-settings] button')].length,
    }));
    ok(`${width}: the rows sit under the action rows`, seen.order.join(' > ') === 'actions > settings', seen.order.join(' > '));
    ok(`${width}: three groups, ten rows`, seen.groups.join(' · ') === 'Thresholds 3 · Email capacity 4 · Meetings by engine 3', seen.groups.join(' · '));
    const want = SCORECARD_ROWS.map(r => { const v = before.row?.[`scorecard_${r.key}`] ?? SCORECARD_DEFAULTS[r.key]; return v == null ? '' : r.date ? String(v).slice(0, 10) : String(Number(v)); });
    ok(`${width}: every value = the DB row, the default where NULL`, JSON.stringify(seen.rows.map(r => r.value)) === JSON.stringify(want), seen.rows.map(r => `${r.label} ${r.value || '—'}`).join(' · '));
    const never = SCORECARD_ROWS.filter(r => !before.events.some(e => e.key === `scorecard_${r.key}`)).map(r => r.key);
    ok(`${width}: a row with no event says "never changed"`, never.every(k => seen.rows.find(r => r.key === k).changed.endsWith('never changed')), `${never.length} of 10 never changed`);
    ok(`${width}: the engine rows say where the number comes from`, seen.rows.filter(r => r.key.startsWith('engine_')).every(r => r.says === 'a week, from the plan’s meeting ramp'));
    ok(`${width}: no Save on a clean page`, seen.saves === 0, `${seen.saves} buttons`);
    if (!await page.evaluate(() => !!window.axe)) await page.addScriptTag({ content: AXE });
    const a = await page.evaluate(async () => ({ v: (await window.axe.run({ include: [['[data-scorecard-settings]']] }, { resultTypes: ['violations'] })).violations.map(x => `${x.id} (${x.nodes.length}) ${x.nodes[0]?.target?.join(' ')}`), n2: document.documentElement.scrollWidth - window.innerWidth }));
    ok(`${width}: axe 0 (colour-contrast included)`, a.v.length === 0, a.v.join(' | '));
    ok(`${width}: N2 0 px`, a.n2 <= 0, `${a.n2} px`);
    await page.locator('[data-scorecard-settings]').screenshot({ path: path.join(OUT, `rows-${width}.png`) });
    const green = page.locator('[data-row="green_pct"]'), was = await green.locator('input').inputValue();
    await green.locator('input').fill('101');
    ok(`${width}: out of range - the alert names the range, Save is off`, (await green.getByRole('alert').textContent()) === '1 to 100' && await green.getByRole('button', { name: 'Save' }).isDisabled());
    await green.locator('input').fill('85');
    ok(`${width}: a typed value - one Save, on that row`, await page.locator('[data-scorecard-settings] button').count() === 1 && await green.getByRole('button', { name: 'Save' }).isEnabled());
    const b = await page.evaluate(async () => ({ v: (await window.axe.run({ include: [['[data-scorecard-settings]']] }, { resultTypes: ['violations'] })).violations.map(x => `${x.id} (${x.nodes.length})`), n2: document.documentElement.scrollWidth - window.innerWidth }));
    ok(`${width}: dirty row - axe 0, N2 0 px`, b.v.length === 0 && b.n2 <= 0, `${b.v.join(' | ')} ${b.n2} px`);
    await page.locator('[data-scorecard-settings]').screenshot({ path: path.join(OUT, `rows-${width}-dirty.png`) });
    await green.locator('input').fill(was);
    ok(`${width}: typed back - Save is gone`, await page.locator('[data-scorecard-settings] button').count() === 0);
    await ctx.close();
  }
  const after = await state();
  ok('nothing written: the settings row and the scorecard events are as before', JSON.stringify(after) === JSON.stringify(before), `events ${after.events.length}`);
  ok('no write left the browser', h.blocked.filter(x => /scorecard-settings/.test(x)).length === 0, `${h.blocked.length} other refused: ${[...new Set(h.blocked)].slice(0, 4).join(', ')}`);
  console.log(`${checks.filter(Boolean).length}/${checks.length} · ${total} data requests (declared ${DECLARED}) · ${Math.round((Date.now() - T0) / 1000)} s · restored: ${JSON.stringify(after) === JSON.stringify(before) ? 'yes (0 writes)' : 'NO'}`);
} finally { await h.close(); }
process.exit(checks.every(Boolean) ? 0 : 1);
