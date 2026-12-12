// home-top-visiting-v1 + G2 basis state - live on localhost as Jack over the real HomeLover data. READ-ONLY: 0 rows
// written, no Save and no Add is submitted (and the browser refuses every non-GET anyway). Home › Overview at 1440 and
// 390: "Top visiting companies" after Pulse and before Insights, its rows against the database (the week's page views
// recomputed here from the pull rows, tiers from the two qualification tables, owners from the record tables, touches
// from touches.js's own read, active weeks from the five companies' stored buckets), the row link, the Add form with
// the name filled, amber only on "untouched", the Map link; the G2 tile grey with the dotted rule and its one
// footnote; Settings › Plan: the basis row and "amber must be under green". axe 0, N2 0 px, PNGs side by side with
// the board. 0 Claude, 0 Apollo, 0 sends.
// DECLARED: 3 page loads (Home 1440 + Home 390 + Settings › Plan 1440), about 40 browser data requests each = 120;
// direct DB reads: web_visits (7 light columns, every row, paged by 1,000), sales_company_scores + sales_visit_qualifications
// (the tier columns, paged), 3 single-row reads, up to 3 owner reads, 1 read of five companies' weekly buckets, and ONE
// touchesFor (the workspace's touch read set, 13 tables paged - what one Home load reads). est. 120 s; cap 230 s;
// warn at 3x, stop at 10x.   PNGs: .screenshots/home-top-visiting-v1/.
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';
import { touchesFor } from '../../api/sales/touches.js';
import { activeWeeks } from '../../src/utils/visitorMetrics.js';

const DECLARED = 120;
const h = await readOnlyBrowser({ port: 3993, capMs: 230000 });
const B = h.workspace.id, T0 = Date.now();
const OUT = path.join(h.ROOT, '.screenshots', 'home-top-visiting-v1');
const BOARD = path.join(h.ROOT, 'specs', 'design', 'facade-v1', 'pipeline-home', 'TopVisiting.dc.html');
fs.mkdirSync(OUT, { recursive: true });
const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`); };
const num = n => Number(n).toLocaleString('en-US');
const pages = async build => { const out = []; for (let from = 0; ; from += 1000) { const { data, error } = await build().range(from, from + 999); if (error) throw new Error(error.message); out.push(...data); if (data.length < 1000) return out; } };
const one = async q => { const { data, error } = await q; if (error) throw new Error(error.message); return data; };
const TIER_WORD = { A: 'A · Hot', B: 'B · Qualified', C: 'C · Watch' }, RANK = { A: 0, B: 1, C: 2 }, TABLE = { employer: 'sales_opportunities', target: 'sales_targets', partner: 'sales_goals' };
const AMBER = 'rgb(242, 181, 68)';

// The LA week: Monday to Sunday.
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
const dayMs = d => Date.parse(`${d}T00:00:00Z`), ymd = ms => new Date(ms).toISOString().slice(0, 10);
const monday = ymd(dayMs(today) - ((new Date(dayMs(today)).getUTCDay() + 6) % 7) * 864e5), sunday = ymd(dayMs(monday) + 6 * 864e5);

// What the list should hold, from the tables alone.
async function expected() {
  const [visits, scores, siblings, settings] = await Promise.all([
    pages(() => h.svc.from('web_visits').select('id, company_key, company_name, domain, pulled_on, seen_to, unique_visitors_7d, matched_type, matched_id').eq('business_id', B).order('id')),
    pages(() => h.svc.from('sales_company_scores').select('company_type, company_id, duplicate_of, qual_tier, qual_reason, qual_parts').eq('business_id', B).not('qual_tier', 'is', null).order('company_id')),
    pages(() => h.svc.from('sales_visit_qualifications').select('company_key, qual_tier, qual_reason, qual_parts').eq('business_id', B).is('archived_at', null).order('company_key')),
    one(h.svc.from('sales_settings').select('visitor_filters, scorecard_g2_basis, scorecard_green_pct, scorecard_amber_pct').eq('business_id', B).maybeSingle()),
  ]);
  const qual = new Map();
  for (const s of scores) { const k = s.qual_parts?.company_key || `${s.company_type}:${s.company_id}`; if (!s.duplicate_of && !qual.has(k)) qual.set(k, s); }
  for (const s of siblings) if (!qual.has(s.company_key)) qual.set(s.company_key, s);
  const excluded = settings?.visitor_filters?.visitor_metrics?.exclusions || [];
  const byKey = new Map();
  for (const v of visits) { if (!byKey.has(v.company_key)) byKey.set(v.company_key, []); byKey.get(v.company_key).push(v); }
  const visiting = [];
  for (const [key, list] of byKey) {
    const q = qual.get(key);
    if (['non_us', 'partner_kind'].includes(q?.qual_reason)) continue;
    if (excluded.some(x => (x.company_key && x.company_key === key) || (x.domain && list.some(r => r.domain === x.domain)))) continue;
    const asc = [...list].sort((a, b) => String(a.pulled_on).localeCompare(String(b.pulled_on)) || String(a.seen_to || '').localeCompare(String(b.seen_to || '')));
    let views = 0;
    for (let i = 1; i < asc.length; i++) if (asc[i].pulled_on >= monday && asc[i].pulled_on <= sunday) views += Math.max(0, Number(asc[i].unique_visitors_7d || 0) - Number(asc[i - 1].unique_visitors_7d || 0));
    if (!views) continue;
    const newest = asc[asc.length - 1], matched = [...asc].reverse().find(r => TABLE[r.matched_type] && r.matched_id);
    visiting.push({ key, name: newest.company_name, tier: q?.qual_tier || null, views, identified: Number(q?.qual_parts?.people?.count) || 0, record: matched ? { type: matched.matched_type, id: matched.matched_id } : null });
  }
  const rows = visiting.filter(v => v.tier in RANK).sort((a, b) => RANK[a.tier] - RANK[b.tier] || b.views - a.views || a.name.localeCompare(b.name)).slice(0, 5);
  for (const r of rows) r.owner = r.record ? (await one(h.svc.from(TABLE[r.record.type]).select('owner_user_id').eq('business_id', B).eq('id', r.record.id).maybeSingle()))?.owner_user_id || null : null;
  const touches = rows.length ? await touchesFor(h.svc, B, rows.map(r => r.record || { name: r.name })) : [];
  rows.forEach((r, i) => { r.touches = touches[i].count; });
  const buckets = rows.length ? await one(h.svc.from('web_visits').select('company_key, pulled_on, seen_to, first_visit, last_visit, weekly').eq('business_id', B).in('company_key', rows.map(r => r.key))) : [];
  return { n: visiting.length, rows, buckets, tiers: Object.fromEntries(['A', 'B', 'C', 'NQ', null].map(t => [t || 'none', visiting.filter(v => v.tier === t).length])), settings, visits: visits.length };
}
const state = async () => JSON.stringify({
  settings: await one(h.svc.from('sales_settings').select('scorecard_g2_basis, scorecard_green_pct, scorecard_amber_pct').eq('business_id', B).maybeSingle()),
  events: (await one(h.svc.from('sales_settings_events').select('id').eq('business_id', B))).length,
  targets: (await h.svc.from('sales_targets').select('id', { count: 'exact', head: true }).eq('business_id', B)).count,
});

let total = 0;
const isData = u => (u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST;
try {
  const before = await state(), want = await expected();
  console.log(`week ${monday} – ${sunday} (today ${today}) · web_visits rows ${num(want.visits)} · visiting companies ${want.n} (A ${want.tiers.A} · B ${want.tiers.B} · C ${want.tiers.C} · NQ ${want.tiers.NQ} · untiered ${want.tiers.none}) · basis ${want.settings?.scorecard_g2_basis ?? 'NULL'}`);
  console.log(`expected rows: ${want.rows.map(r => `${r.name} ${r.tier} ${r.views} pv · ${r.record ? r.record.type : 'no record'} · ${r.touches} touches`).join(' | ') || 'none'}`);
  ok('the basis column is there and not typed (NULL = unmatched)', want.settings && 'scorecard_g2_basis' in want.settings && want.settings.scorecard_g2_basis == null);
  const target = await one(h.svc.from('sales_weekly_targets').select('high_intent_lives').eq('business_id', B).eq('week_start', monday).maybeSingle());

  for (const width of [1440, 390]) {
    const ctx = await h.context(width, width < 900 ? { height: 2600 } : { height: 1700 });
    let load = 0, loading = true;
    ctx.on('request', req => { if (!isData(new URL(req.url()))) return; total++; if (loading) load++; if (total === DECLARED * 3) console.log(`WARNING: ${total} data requests, 3x the declared ${DECLARED}`); if (total > DECLARED * 10) throw new Error('STOP: 10x the declared requests'); });
    const page = await ctx.newPage();
    const [mondayRes, metricsRes] = await Promise.all([
      page.waitForResponse(r => /\/goals\/weekly-targets\/monday/.test(r.url()), { timeout: 120000 }),
      page.waitForResponse(r => /\/goals\/visitor-metrics/.test(r.url()), { timeout: 45000 }).catch(() => null),
      page.goto(`${h.BASE}/?business=${B}&tab=dashboard&view=overview`),
    ]);
    const body = await mondayRes.json(), top = body.top_visiting, metrics = metricsRes ? await metricsRes.json() : null;
    await page.waitForSelector(`[data-top-visiting="${monday}"]`, { timeout: 90000 });
    await page.waitForSelector('[data-insights]', { timeout: 90000 });
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(800);
    loading = false;
    console.log(`${width}: ${load} data requests on load`);

    // ── the read against the database ─────────────────────────────────────────────────────────────────────────
    if (width === 1440) {
      ok('the read: week = this LA week, n = the visiting companies recomputed from the pull rows', top && !top.error && top.week_start === monday && top.n === want.n, `route ${top?.n} vs DB ${want.n}${top?.error ? ` · ${top.error}` : ''}`);
      const g2 = body.this_week.gauges.find(g => g.key === 'G2');
      ok('n = the High-intent lives gauge\'s own visiting-company count (one definition)', g2.from !== 'live' || g2.detail.visiting_companies === top.n, `gauge ${g2.detail?.visiting_companies} (${g2.from})`);
      const line = r => `${r.key || r.company_key}|${r.tier}|${r.views ?? r.page_views}|${r.identified}|${r.record ? `${r.record.type}-${r.record.id}` : 'none'}|${r.owner ?? r.owner_user_id ?? 'none'}|${r.touches}`;
      ok('the rows = the DB\'s: order (A, B, page views; C fills), tier, page views, identified people, record, owner, touches (touches.js)', JSON.stringify(top.rows.map(line)) === JSON.stringify(want.rows.map(line)), top.rows.map(r => `${r.name} ${r.tier} ${r.page_views} pv ${r.touches} t`).join(' · ') || 'no rows');
      ok('never NQ, never untiered, at most five', top.rows.length <= 5 && top.rows.every(r => r.tier in RANK));
      const start = metrics?.start;
      ok('active weeks = the stored weekly buckets since the tracking start', !!start && top.rows.every(r => r.active_weeks === activeWeeks(want.buckets.filter(b => b.company_key === r.company_key), start)), `start ${start} · ${top.rows.map(r => `${r.active_weeks} of ${r.weeks_total}`).join(' · ')}`);
      ok('no address or phone in the read', !/@|\+?\d{3}[-. ]\d{3}[-. ]\d{4}/.test(JSON.stringify(top)));
    }

    // ── the screen against the read ───────────────────────────────────────────────────────────────────────────
    const seen = await page.evaluate(amber => {
      const sec = document.querySelector('[data-top-visiting]'), after = n => !!(sec.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING);
      return {
        placed: !after(document.querySelector('[data-targets-strip]')) && !after(document.querySelector('[data-pulse]')) && after(document.querySelector('[data-insights]')) && after(document.querySelector('[data-explorer], [data-home-cards]') || document.querySelector('[data-insights]')),
        title: sec.querySelector('h2').textContent, scope: sec.querySelector('.k2-mono').textContent, heads: [...sec.querySelectorAll('.tv-head span')].map(s => s.textContent).filter(Boolean),
        rows: [...sec.querySelectorAll('[data-tv-row]')].map(r => ({
          key: r.getAttribute('data-tv-row'), tier: r.querySelector('[data-tier]')?.textContent, text: r.textContent, link: r.querySelector('a')?.getAttribute('href') || null, buttons: r.querySelectorAll('button').length,
          owner: r.querySelector('[data-tv-owner]').getAttribute('data-tv-owner'), ownerText: r.querySelector('[data-tv-owner]').textContent, touches: r.querySelector('[data-tv-touches]').textContent,
        })),
        foot: sec.querySelector('[data-tv-foot]')?.textContent || null, empty: sec.querySelector('[data-tv-empty]')?.textContent || null, note: sec.querySelector('[data-visitor-footnote]')?.textContent || null,
        amber: [...sec.querySelectorAll('*')].filter(n => getComputedStyle(n).color === amber && n.children.length === 0).map(n => n.textContent),
      };
    }, AMBER);
    ok(`${width}: after the strip and Pulse, before Insights`, seen.placed);
    ok(`${width}: the title line`, seen.title === 'Top visiting companies' && seen.scope === (top.n ? `this week · ignores Period · All ${num(top.n)} on the Map ▸` : 'this week · ignores Period'), seen.scope);
    if (width === 1440) ok('1440: the six heads', top.rows.length === 0 || seen.heads.join(' | ') === 'Visiting company · why | Tier | This week | Identified people | In Prospector · owner | Touches', seen.heads.join(' | '));
    else ok('390: no head row; each row stacks', seen.heads.length === 0 && await page.locator('[data-top-visiting] .tv-card').count() === top.rows.length);
    const rowOk = (s, r) => s.key === r.company_key && s.tier === TIER_WORD[r.tier] && s.text.includes(r.name) && s.text.includes(`${num(r.page_views)} page view${r.page_views === 1 ? '' : 's'}`) && s.text.includes(`active ${r.active_weeks} of ${r.weeks_total} weeks`)
      && (r.identified > 0 ? new RegExp(`identified people:? ${num(r.identified)}`).test(s.text) : s.text.includes('none identified'))
      && (r.record ? s.owner === (r.owner_user_id || 'unassigned') && /open=(employer|target|partner)-[0-9a-f-]{36}$/.test(s.link) && s.link.endsWith(`${r.record.type}-${r.record.id}`) && s.buttons === 0 : s.owner === 'none' && s.link === null && s.ownerText === 'Not in Prospector · Add ▸' && s.buttons === 1)
      && s.touches === (r.touches > 0 ? `${num(r.touches)} touch${r.touches === 1 ? '' : 'es'}` : r.record ? 'untouched' : '—no touches');
    ok(`${width}: every row prints the read - name, tier, page views, active weeks, identified people, owner or "Not in Prospector · Add ▸", touches; a record row is one link with no button`, seen.rows.length === top.rows.length && seen.rows.every((s, i) => rowOk(s, top.rows[i])), seen.rows.map(s => s.text.slice(0, 60)).join(' ¦ '));
    ok(`${width}: amber only on "untouched"`, seen.amber.every(t => t === 'untouched') && seen.amber.length === top.rows.filter(r => r.record && !r.touches).length, `${seen.amber.length} amber`);
    if (top.rows.length) ok(`${width}: the foot line and the page-view footnote (the one component)`, seen.foot === `Top ${top.rows.length} of ${num(top.n)} visiting companies this week. A and B first, then by page views.` && !!seen.note && seen.note === metrics?.footnote, seen.foot);
    else ok(`${width}: the empty week says so`, /^(No visiting company yet this week|None of the)/.test(seen.empty || ''), seen.empty);
    ok(`${width}: the words - no "visits", no "visitors" as a count`, !/\bvisits\b|\bvisitors\b/i.test(seen.rows.map(s => s.text).join(' ') + seen.foot + seen.scope));

    // ── the G2 tile ───────────────────────────────────────────────────────────────────────────────────────────
    const g2 = await page.evaluate(() => { const c = document.querySelector('[data-gauge="G2"]'), t = c.querySelector('[data-gauge-target]'); return { colour: c.getAttribute('data-colour'), actual: c.querySelector('[data-gauge-actual]').textContent, target: t?.textContent || null, ink: t ? getComputedStyle(t).color : null, rule: !!c.querySelector('[data-gauge-rule]'), track: !!c.querySelector('[data-gauge-track]'), foot: [...document.querySelectorAll('[data-targets-basis]')].map(p => p.textContent), bottleneck: document.querySelector('[data-monday-bottleneck]')?.getAttribute('data-monday-bottleneck'), red: [...document.querySelectorAll('[data-monday-red]')].map(p => p.getAttribute('data-monday-red')), line: document.querySelector('[data-monday-gauges]')?.textContent || '' }; });
    if (target?.high_intent_lives != null) {
      ok(`${width}: G2 prints its actual, "target ${num(target.high_intent_lives)} · basis differs — not read against" in the muted ink, the dotted rule, no colour`, g2.colour === 'none' && g2.target === `target ${num(target.high_intent_lives)} · basis differs — not read against` && g2.ink === 'rgb(168, 178, 192)' && g2.rule && !g2.track && /^[\d,]+$/.test(g2.actual), `${g2.actual} · ${g2.target} · ${g2.colour}`);
      ok(`${width}: one footnote line says why`, g2.foot.length === 1 && g2.foot[0].startsWith('High-intent lives is not read against its target'));
    } else ok(`${width}: G2 has no target this week, so there is nothing to mismatch (the grey state is Jest's)`, g2.colour === 'none' && g2.foot.length === 0, `${g2.target}`);
    ok(`${width}: G2 is out of the bottleneck and the red-weeks run`, g2.bottleneck !== 'G2' && !g2.red.includes('G2') && !/G2[^·]*\((miss|gap|on target)\)/.test(g2.line), `bottleneck ${g2.bottleneck} · red ${g2.red.join(',')}`);

    if (!await page.evaluate(() => !!window.axe)) await page.addScriptTag({ content: AXE });
    const a = await page.evaluate(async () => ({ v: (await window.axe.run({ include: [['[data-top-visiting]'], ['[data-targets-strip]']] }, { resultTypes: ['violations'] })).violations.map(x => `${x.id} (${x.nodes.length}) ${x.nodes[0]?.target?.join(' ')}`), n2: document.documentElement.scrollWidth - window.innerWidth }));
    ok(`${width}: axe 0 on the list and the strip (colour-contrast included)`, a.v.length === 0, a.v.join(' | '));
    ok(`${width}: N2 0 px`, a.n2 <= 0, `${a.n2} px`);
    await page.locator('[data-top-visiting]').screenshot({ path: path.join(OUT, `top-visiting-${width}.png`) });
    await page.locator('[data-targets-strip]').screenshot({ path: path.join(OUT, `strip-g2-${width}.png`) });

    // ── Period, Add, the row link, the Map link ───────────────────────────────────────────────────────────────
    if (width === 1440) {
      const mondays = []; page.on('request', r => { if (/weekly-targets\/monday/.test(r.url())) mondays.push(1); });
      await page.getByRole('group', { name: 'Period' }).getByRole('button', { name: '4 weeks' }).click();
      await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
      ok('Period → 4 weeks: the list does not move and is not read again', mondays.length === 0 && JSON.stringify(await page.locator('[data-tv-row]').evaluateAll(rs => rs.map(r => r.textContent))) === JSON.stringify(seen.rows.map(s => s.text)));
      const loose = top.rows.find(r => !r.record);
      if (loose) {
        await page.locator(`[data-tv-row="${loose.company_key}"] button`).click();
        await page.waitForSelector('[data-add-target]', { timeout: 10000 });
        ok('Add ▸ opens Add target with the company\'s name filled in (not submitted)', (await page.getByLabel('Company name').inputValue()) === loose.name, loose.name);
        const b = await page.evaluate(async () => (await window.axe.run({ include: [['[data-add-target]']] }, { resultTypes: ['violations'] })).violations.map(x => `${x.id} (${x.nodes.length})`));
        ok('the open form: axe 0', b.length === 0, b.join(' | '));
        await page.getByRole('button', { name: 'Cancel' }).click();
        await page.waitForSelector('[data-add-target]', { state: 'detached', timeout: 10000 });
      } else console.log('NOTE no visiting company without a record in the five this week: the Add form is proven by Jest only');
      const linked = top.rows.find(r => r.record);
      if (linked) {
        await page.locator(`[data-tv-row="${linked.company_key}"] a`).click();
        await page.waitForSelector('[data-company-panel]', { timeout: 60000 });
        const u = new URL(page.url());
        ok('a row opens that company\'s account card', u.searchParams.get('tab') === 'pipeline' && (await page.locator('[data-company-panel]').first().textContent()).includes(linked.name), `${linked.name} · ${await page.locator('[data-company-panel]').first().getAttribute('data-company-panel')}`);
        await page.goto(`${h.BASE}/?business=${B}&tab=dashboard&view=overview`);
        await page.waitForSelector(`[data-top-visiting="${monday}"]`, { timeout: 90000 });
      } else console.log('NOTE no row with a record this week: the row link is proven by Jest only');
      if (top.n) {
        await page.locator('[data-tv-map]').click();
        await page.waitForFunction(() => new URLSearchParams(window.location.search).get('view') === 'priorities', null, { timeout: 30000 });
        const u = new URL(page.url());
        ok('"All n on the Map ▸" opens the Map - plain: the Map reads no filter from a link', u.searchParams.get('tab') === 'pipeline' && u.searchParams.get('view') === 'priorities', u.search);
      }
    }
    await ctx.close();
  }

  // ── Settings › Plan: the basis row and amber under green ────────────────────────────────────────────────────
  {
    const ctx = await h.context(1440, { height: 1700 });
    ctx.on('request', req => { if (isData(new URL(req.url()))) total++; });
    const page = await ctx.newPage();
    await page.goto(`${h.BASE}/?business=${B}&tab=settings&view=plan`);
    await page.waitForSelector('[data-scorecard-settings] [data-row="g2_basis"]', { timeout: 90000 });
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    const basis = page.locator('[data-row="g2_basis"]');
    ok('Settings › Plan: the basis row reads "Not set", never changed, with its two choices and no Save', (await basis.locator('select').inputValue()) === '' && (await basis.locator('option').allTextContents()).join(' | ') === 'Not set | Prospector’s tiers A and B | The file’s own cut' && (await basis.locator('[data-row-changed]').textContent()) === 'not set · never changed' && await page.locator('[data-scorecard-settings] button').count() === 0);
    const amber = page.locator('[data-row="amber_pct"]'), green = page.locator('[data-row="green_pct"]'), wasA = await amber.locator('input').inputValue(), wasG = await green.locator('input').inputValue();
    await amber.locator('input').fill(wasG);
    ok(`amber typed as ${wasG} (= green): "amber must be under green", Save off`, (await amber.getByRole('alert').textContent()) === 'amber must be under green' && await amber.getByRole('button', { name: 'Save' }).isDisabled());
    await amber.locator('input').fill(wasA);
    await green.locator('input').fill(wasA);
    ok(`green typed as ${wasA} (= amber): the same refusal on the green row`, (await green.getByRole('alert').textContent()) === 'amber must be under green' && await green.getByRole('button', { name: 'Save' }).isDisabled());
    await page.addScriptTag({ content: AXE });
    const a = await page.evaluate(async () => ({ v: (await window.axe.run({ include: [['[data-scorecard-settings]']] }, { resultTypes: ['violations'] })).violations.map(x => `${x.id} (${x.nodes.length}) ${x.nodes[0]?.target?.join(' ')}`), n2: document.documentElement.scrollWidth - window.innerWidth }));
    ok('Settings › Plan with the alert up: axe 0, N2 0 px', a.v.length === 0 && a.n2 <= 0, `${a.v.join(' | ')} ${a.n2} px`);
    await page.locator('[data-scorecard-settings]').screenshot({ path: path.join(OUT, 'settings-rows-1440.png') });
    await green.locator('input').fill(wasG);
    ok('typed back: no Save left', await page.locator('[data-scorecard-settings] button').count() === 0);
    await ctx.close();
  }

  // ── side by side with the board ─────────────────────────────────────────────────────────────────────────────
  {
    const plain = await h.context(1500);
    const bp = await plain.newPage();
    const img = fl => `data:image/png;base64,${fs.readFileSync(path.join(OUT, fl)).toString('base64')}`;
    await bp.setViewportSize({ width: 1440, height: 900 });
    await bp.goto(`file://${BOARD}`); await bp.waitForTimeout(1500);
    await bp.screenshot({ path: path.join(OUT, 'board-top-visiting.png'), fullPage: true });
    await bp.setViewportSize({ width: 1500, height: 900 });
    const block = (title, fl) => `<div style="padding:22px 0 8px;font-weight:600">${title}</div><img src="${img(fl)}" style="max-width:1440px;display:block;border:1px solid #333">`;
    await bp.setContent(`<body style="margin:0;background:#05070A;color:#E9ECF0;font:14px system-ui;padding:0 16px 16px">${block('BOARD · TopVisiting.dc.html', 'board-top-visiting.png')}${['top-visiting-1440', 'top-visiting-390', 'strip-g2-1440'].map(s => block(`BUILD · localhost, real data · ${s}`, `${s}.png`)).join('')}</body>`);
    await bp.waitForTimeout(500);
    await bp.screenshot({ path: path.join(OUT, 'sidebyside-top-visiting.png'), fullPage: true });
    ok('side by side: sidebyside-top-visiting.png', fs.existsSync(path.join(OUT, 'sidebyside-top-visiting.png')));
    await plain.close();
  }

  const after = await state();
  const writes = h.blocked.filter(b => !/fonts\./.test(b));
  ok('no write was tried from the browser', writes.length === 0, [...new Set(writes)].slice(0, 4).join(', '));
  ok('nothing written: the settings row, the settings events and the targets count are as before', after === before, after);
  console.log(`${checks.filter(Boolean).length}/${checks.length} · ${total} data requests (declared ${DECLARED}) · ${Math.round((Date.now() - T0) / 1000)} s · restored: ${after === before ? 'yes (0 writes)' : 'NO'}`);
} catch (e) {
  ok('the run finished', false, e.message.split('\n')[0]);
} finally { await h.close(); }
process.exit(checks.every(Boolean) ? 0 : 1);
