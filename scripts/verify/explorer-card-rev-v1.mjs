// explorer-card-rev-v1 - live on localhost as Jack over the real HomeLover data. READ-ONLY: 0 rows written (saving a
// view is not exercised; Jest covers it). The Explorer card on Home › Overview and Home › Email at 1440 and 390: opens
// on Who › Team (Email: Tall, its six email measures), two control rows, no card; Members › Alone and Over the team
// against the route's body (panels = members, heads, the one chip, the table), the body's member totals against the
// email rows in the DB, a member's colour only ever on a dot, View ▾ and Measure ▾, a breakdown as a table, axe 0,
// N2 0 px, the page's data requests before / after, PNGs beside the four boards (specs/design/explorer-rev/).
//   --before   counts both pages' data requests at 1440 on whatever bundle is in build/ and stops (run before a rebuild).
// 0 Claude, 0 Apollo (the local server has no Apollo key), 0 sends.
// DECLARED: 4 page loads (two pages × 1440 and 390), each then 2 more explorer reads (person, mailbox; 9 weeks of
// daily counts, cached 5 min server-side) = about 230 browser data requests; 1 DB read of the 9 weeks' daily count
// rows (≤ 5,000 rows, paged) + 2 one-row reads; 4 board files; est. 170 s; cap 290 s; warn at 3x, stop at 10x.
// --before: 2 page loads, about 90 requests, est. 50 s.
// PNGs: .screenshots/explorer-card-rev-v1/.   Usage: node scripts/verify/explorer-card-rev-v1.mjs [--before]
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';

const BEFORE = process.argv.includes('--before'), DECLARED = BEFORE ? 90 : 230;
const h = await readOnlyBrowser({ port: 3994, capMs: 290000 });
const B = h.workspace.id, T0 = Date.now();
const OUT = path.join(h.ROOT, '.screenshots', 'explorer-card-rev-v1');
fs.mkdirSync(OUT, { recursive: true });
const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const BOARD_DIR = path.join(h.ROOT, 'specs', 'design', 'explorer-rev');
const PAGES = { overview: 'tab=dashboard&view=overview', email: 'tab=dashboard&view=analytics' };
const EMAIL_MEASURES = ['sent', 'delivered_rate', 'human_open_rate', 'reply_rate', 'hard_bounce_rate', 'spam_rate'], HOME_MEASURES = ['sent', 'human_open_rate', 'reply_rate', 'visitors'];
const explorerPath = `/api/sales/${B}/goals/explorer`;
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`); };
let total = 0;
const isData = u => (u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST;
const watch = ctx => ctx.on('request', req => {
  if (!isData(new URL(req.url()))) return;
  total++; if (total === DECLARED * 3) console.log(`WARNING: ${total} data requests, 3x the declared ${DECLARED}`);
  if (total > DECLARED * 10) throw new Error('STOP: 10x the declared requests');
});
const settle = async (page, ms = 1000) => { await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {}); await page.waitForTimeout(ms); };
async function a11y(page, name, scope) {
  if (!await page.evaluate(() => !!window.axe)) await page.addScriptTag({ content: AXE });
  const r = await page.evaluate(async sel => ({ v: (await window.axe.run({ include: [[sel]] }, { resultTypes: ['violations'] })).violations.map(x => `${x.id} (${x.nodes.length}) ${x.nodes[0]?.target?.join(' ')}`), n2: document.documentElement.scrollWidth - window.innerWidth }), scope);
  ok(`${name}: axe 0 · N2 0 px`, r.v.length === 0 && r.n2 <= 0, [r.v.join(' | '), `${r.n2} px`].filter(Boolean).join(' · '));
}
async function load(view, width) {
  const ctx = await h.context(width, width < 900 ? { height: 1500 } : {}); watch(ctx);
  const page = await ctx.newPage();
  const seen = { requests: 0, explorer: [], bodies: {} };
  page.on('request', req => { const u = new URL(req.url()); if (isData(u)) seen.requests++; if (u.pathname === explorerPath) seen.explorer.push(u.searchParams.get('split') || 'team'); });
  page.on('response', async res => { const u = new URL(res.url()); if (u.pathname === explorerPath) seen.bodies[u.searchParams.get('split') || 'team'] = await res.json().catch(() => null); });
  await page.goto(`${h.BASE}/?business=${B}&${PAGES[view]}`);
  await page.waitForSelector('[data-explorer] svg[data-explorer-chart]', { timeout: 90000 });
  await settle(page);
  return { ctx, page, seen, atLoad: seen.requests };
}
const ex = page => page.locator('[data-explorer]');
const shot = async (page, name, sel = '[data-explorer]') => { await page.locator(sel).first().screenshot({ path: path.join(OUT, `${name}.png`) }); return `${name}.png`; };
// Everything inside the card that wears one of the members' colours, by tag; only a dot may.
const wearers = (page, colors) => page.evaluate(list => {
  const rgb = c => `rgb(${c.slice(1).match(/../g).map(x => parseInt(x, 16)).join(', ')})`;
  const out = [];
  for (const el of document.querySelectorAll('[data-explorer] *')) {
    const cs = getComputedStyle(el);
    for (const c of list) {
      const hit = [el.getAttribute('stroke'), el.getAttribute('fill')].some(v => v && v.toLowerCase() === c.toLowerCase()) || [cs.backgroundColor, cs.color, cs.borderTopColor, cs.stroke, cs.fill].includes(rgb(c));
      if (hit) out.push({ color: c, dot: el.hasAttribute('data-member-dot'), tag: el.tagName.toLowerCase() });
    }
  }
  return out;
}, colors);
const num = n => Number(n).toLocaleString('en-US');
const headOf = (body, m, s, n) => (!s || !s.values.some(v => v) ? `no sends in these ${n} weeks` : [`${num(s.total)} sent`, s.share == null ? null : `${Math.round(s.share * 100)} % of the team`].filter(Boolean).join(' · '));

let savedBefore = '';
const savedViews = async () => JSON.stringify((await h.svc.from('sales_settings').select('saved_views').eq('business_id', B).maybeSingle()).data?.saved_views ?? null);
try {
  savedBefore = await savedViews();
  console.log(`mode: read-only${BEFORE ? ' · --before (the bundle in build/ as it stands)' : ''} · saved views ${savedBefore.length} bytes`);

  if (BEFORE) {
    const was = {};
    for (const view of ['overview', 'email']) {
      const ctx = await h.context(1440); watch(ctx);
      const page = await ctx.newPage();
      let requests = 0, explorer = 0;
      page.on('request', req => { const u = new URL(req.url()); if (isData(u)) requests++; if (u.pathname === explorerPath) explorer++; });
      await page.goto(`${h.BASE}/?business=${B}&${PAGES[view]}`);
      await page.waitForSelector('[data-explorer] svg', { timeout: 90000 });
      await settle(page);
      was[view] = { requests, explorer };
      console.log(`BEFORE Home › ${view} 1440: ${requests} data requests · explorer reads ${explorer}`);
      await ctx.close();
    }
    fs.writeFileSync(path.join(OUT, 'requests-before.json'), JSON.stringify({ at: new Date().toISOString(), ...was }, null, 1));
    ok('before: each page made one explorer read', was.overview.explorer === 1 && was.email.explorer === 1);
  } else {
    const was = fs.existsSync(path.join(OUT, 'requests-before.json')) ? JSON.parse(fs.readFileSync(path.join(OUT, 'requests-before.json'), 'utf8')) : null;
    const after = {};
    let person = null;
    for (const view of ['overview', 'email']) for (const width of [1440, 390]) {
      const tag = `${view} ${width}`, phone = width === 390;
      const { ctx, page, seen, atLoad } = await load(view, width);
      // ── Team: what opens ────────────────────────────────────────────────────────────────────────────────
      const open = await ex(page).evaluate(el => ({
        who: el.dataset.explorerWho, state: el.dataset.explorerState, rows: el.querySelectorAll('.ex-ctl').length, fade: !!el.querySelector('.k2-fade'),
        bg: getComputedStyle(el).backgroundColor, border: getComputedStyle(el).borderTopWidth, on: [...el.querySelectorAll('[data-layer-chip][aria-pressed=true]')].map(c => c.dataset.layerChip), tags: el.querySelectorAll('[data-layer-chip]').length,
        first: el.querySelector('[data-explorer-controls] [role=group]')?.getAttribute('aria-label'), text: el.textContent, scope: el.querySelector('[data-explorer-scope]').textContent,
      }));
      const want = view === 'email' ? EMAIL_MEASURES : HOME_MEASURES;
      ok(`${tag}: opens on Who › Team${view === 'email' ? ', Tall, its six email measures' : ''}`, open.who === 'team' && open.state === `lines|week|team|${view === 'email' ? 'tall' : 'standard'}` && open.first === 'Who' && [...open.on].sort().join() === [...want].sort().join(), `${open.state} · ${open.on.join(', ')} · "${open.scope}"`);
      ok(`${tag}: one explorer read on load (split team)`, seen.explorer.join() === 'team', `${seen.explorer.join(', ')} · ${atLoad} data requests on load`);
      ok(`${tag}: two control rows, nine measure tags, no card (a faded line under the title)`, open.rows === 2 && open.tags === 9 && open.fade && open.bg === 'rgba(0, 0, 0, 0)' && open.border === '0px', `${open.rows} rows · bg ${open.bg} · border ${open.border}`);
      ok(`${tag}: "Visiting companies", never "visitors" / "visits"`, /Visiting companies/i.test(open.text) && !/visitors|visits/i.test(open.text));
      if (!phone) {
        after[view] = { requests: atLoad, explorer: seen.explorer.length };
        console.log(`    Home › ${view} 1440 data requests on load: before ${was ? was[view].requests : 'not measured'} → after ${atLoad}`);
        ok(`${tag}: request count unchanged or lower`, !!was && atLoad <= was[view].requests, was ? `${was[view].requests} → ${atLoad}` : 'run --before on the old bundle first');
      }
      await a11y(page, `${tag} Team`, '[data-explorer]');
      await shot(page, `${view}-team-${width}`);

      // ── Members ────────────────────────────────────────────────────────────────────────────────────────
      await page.getByRole('group', { name: 'Who' }).getByRole('button', { name: 'Members' }).click();
      await page.waitForSelector('[data-explorer] [data-member-chip]', { timeout: 60000 });
      await settle(page, 500);
      const body = seen.bodies.person; person = person || body;
      const members = body.members, n = body.labels.length, of = k => body.series.find(s => s.layer === 'sent' && s.split_key === k);
      const opensOn = (members.find(m => m.key === body.viewer && m.has_mailbox) || members[0]).key;
      const pressed = () => ex(page).locator('[data-member-chip][aria-pressed=true]').evaluateAll(l => l.map(c => c.dataset.memberChip));
      const chips = await ex(page).locator('[data-member-chip]').evaluateAll(l => l.map(c => [c.dataset.memberChip, c.textContent]));
      ok(`${tag}: one chip per member in the body, none for Unassigned, "· you" on the viewer's`, chips.map(c => c[0]).join() === members.map(m => m.key).join() && chips.every(([k, t]) => t === `${members.find(m => m.key === k).label}${k === body.viewer ? ' · you' : ''}`), chips.map(c => c[1]).join(' | '));
      ok(`${tag}: Members read ONE measure (sent, split person)`, seen.explorer.join() === 'team,person' && body.layers.join() === 'sent' && body.series.every(s => !('color' in s)), `${body.series.map(s => s.split_key === 'team' ? 'team' : s.split_key === 'unassigned' ? 'unassigned' : 'member').join(', ')}`);
      if (!phone) {
        const alone = await ex(page).evaluate(el => ({
          who: el.dataset.explorerWho, panels: [...el.querySelectorAll('[data-member-panel]')].map(p => ({ key: p.dataset.memberPanel, head: p.querySelector('[data-member-head]').textContent, axis: [...p.querySelectorAll('svg text[text-anchor=end]')].map(t => t.textContent).join(' '), team: p.querySelector('[data-line=team] path').getAttribute('stroke-dasharray'), ink: p.querySelector('[data-line=picked] path').getAttribute('stroke') })),
          foot: el.querySelector('[data-members-foot]').textContent, legend: !!el.querySelector('[data-explorer-legend]'),
        }));
        const heads = members.map(m => `${m.key === body.viewer ? 'you · ' : ''}${headOf(body, m, of(m.key), n)}`);
        ok(`${tag}: Alone = one panel per member (Unassigned none), heads = the body's total and share`, alone.who === 'members|alone' && alone.panels.map(p => p.key).join() === members.map(m => m.key).join() && alone.panels.every((p, i) => p.head === heads[i]), alone.panels.map((p, i) => `${members[i].label}: ${p.head}`).join(' | '));
        ok(`${tag}: Alone = the same y-axis in every panel, the member solid in the text ink, the team dashed`, new Set(alone.panels.map(p => p.axis)).size === 1 && alone.panels.every(p => p.team === '5 5' && p.ink === '#E9ECF0') && !alone.legend, `axis ${alone.panels[0].axis}`);
        ok(`${tag}: Alone prints Unassigned's total under the panels when there is one`, of('unassigned') ? alone.foot.includes(`Unassigned mailboxes: ${num(of('unassigned').total)} sent`) : !/Unassigned/.test(alone.foot), alone.foot);
        const w1 = await wearers(page, members.map(m => m.color));
        ok(`${tag}: Alone - a member's colour is on dots only`, w1.length >= members.length * 2 && w1.every(x => x.dot), `${w1.length} elements, ${w1.filter(x => !x.dot).map(x => x.tag).join(', ') || 'all dots'}`);
        await a11y(page, `${tag} Members › Alone`, '[data-explorer]');
        await shot(page, `${view}-members-alone-${width}`);
        await ex(page).locator(`[data-member-chip="${members[members.length - 1].key}"]`).click();
        ok(`${tag}: a chip leaves that panel alone at full width`, (await ex(page).locator('[data-member-panel]').count()) === 1 && (await pressed()).join() === members[members.length - 1].key);
        if (view === 'overview') await shot(page, 'overview-members-alone-solo-1440');
        await ex(page).locator(`[data-member-chip="${members[members.length - 1].key}"]`).click();
        await page.getByRole('group', { name: 'Members position' }).getByRole('button', { name: 'Over the team' }).click();
      } else {
        ok(`${tag}: a phone gets Over the team only (no Alone switch)`, (await page.getByRole('group', { name: 'Members position' }).count()) === 0);
      }
      const over = await ex(page).evaluate(el => ({
        who: el.dataset.explorerWho, charts: el.querySelectorAll('svg[data-explorer-chart=members]').length, picked: el.querySelector('[data-line=picked]')?.dataset.member,
        p: ['stroke', 'stroke-width'].map(a => el.querySelector('[data-line=picked] path').getAttribute(a)), points: el.querySelectorAll('[data-line=picked] circle').length,
        others: [...el.querySelectorAll('[data-line=other]')].map(g => [g.querySelector('path').getAttribute('stroke'), g.querySelector('path').getAttribute('stroke-width'), g.querySelectorAll('circle').length].join(' ')),
        team: ['stroke', 'stroke-dasharray'].map(a => el.querySelector('[data-line=team] path').getAttribute(a)), ends: [...el.querySelectorAll('[data-end-label]')].map(g => g.textContent), rows: [...el.querySelectorAll('[data-member-row]')].map(r => r.textContent),
      }));
      ok(`${tag}: Over the team = one chart, exactly one chip on, it opens on the viewer`, over.who === 'members|over' && over.charts === 1 && (await pressed()).join() === opensOn && over.picked === opensOn, `${members.find(m => m.key === opensOn).label}${opensOn === body.viewer ? ' (the viewer)' : ' (first member)'}`);
      ok(`${tag}: the picked line 2.5 px text ink with points, the others 1.5 px grey without, the team dashed grey`, over.p.join() === '#E9ECF0,2.5' && over.points === n && over.others.length === members.length - 1 && over.others.every(o => o === '#6B7480 1.5 0') && over.team.join() === '#A8B2C0,5 5', `${over.p.join(' ')} · ${over.others.join(' | ')} · team ${over.team.join(' ')}`);
      ok(`${tag}: ${phone ? 'no end labels; rows under the chart carry dot · name · this week\'s value' : 'each line ends in its dot · name · last value'}`, phone ? over.ends.length === 0 && over.rows.length === members.length : over.ends.length === members.length + 1 && over.rows.length === 0, (phone ? over.rows : over.ends).join(' | '));
      const w2 = await wearers(page, members.map(m => m.color));
      ok(`${tag}: Over the team - a member's colour is on dots only`, w2.length >= members.length && w2.every(x => x.dot), `${w2.length} elements, ${w2.filter(x => !x.dot).map(x => x.tag).join(', ') || 'all dots'}`);
      await a11y(page, `${tag} Members › Over the team`, '[data-explorer]');
      await shot(page, `${view}-members-over-${width}`);
      const other = members.find(m => m.key !== opensOn);
      const reads = seen.explorer.length;
      if (other) {
        await ex(page).locator(phone ? `[data-member-row="${other.key}"]` : `[data-member-chip="${other.key}"]`).click();
        ok(`${tag}: ${phone ? 'tapping a row' : 'a chip'} picks ${other.label}, with no new read`, (await pressed()).join() === other.key && (await ex(page).locator('[data-line=picked]').getAttribute('data-member')) === other.key && seen.explorer.length === reads);
        if (view === 'overview') await shot(page, `overview-members-over-picked-${width}`);
      }
      if (view === 'overview' && !phone) {
        const box = await page.locator('svg[data-explorer-chart=members]').boundingBox();
        await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.5);
        const rows = await page.locator('[data-hover-card] [data-hover-row]').evaluateAll(l => l.map(r => r.dataset.hoverRow));
        const wantRows = ['team', other.key, ...members.filter(m => m.key !== other.key).map(m => m.key), ...(of('unassigned') ? ['unassigned'] : [])];
        ok(`${tag}: hover card = bucket · measure, Team, the picked member, the others, Unassigned`, rows.join() === wantRows.join() && /· Sent/.test(await page.locator('[data-hover-card]').textContent()), (await page.locator('[data-hover-card]').textContent()).slice(0, 90));
        await shot(page, 'overview-hover-1440');
        await page.mouse.move(4, 4);
        // ── Measure ▾ and View ▾ ───────────────────────────────────────────────────────────────────────────
        await page.locator('[data-measure-pick]').click();
        const opts = await page.locator('[data-explorer-measure-menu] [role=option]').evaluateAll(l => l.map(o => [o.textContent, o.getAttribute('aria-disabled'), o.getAttribute('aria-selected')].join('|')));
        ok(`${tag}: Measure ▾ = nine, one picked, Visiting companies listed "team only"`, opts.length === 9 && opts[8] === 'Visiting companiesteam only|true|false' && opts.filter(o => o.endsWith('|true') && !o.includes('team only')).length === 1, opts[8]);
        await a11y(page, `${tag} Measure ▾`, '[data-explorer-measure-menu]');
        await shot(page, 'overview-measure-menu-1440', '[data-explorer-measure-menu]');
        await page.keyboard.press('Escape');
      }
      if (view === 'overview') {
        await page.getByRole('button', { name: 'View ▾' }).click();
        const menu = page.locator('[data-explorer-view-menu]');
        const words = await menu.evaluate(el => [...el.querySelectorAll('.ex-gl, .ex-mi')].map(x => x.textContent));
        ok(`${tag}: View ▾ = Show · By · Height · Break down the team by (three tables) · Save this view… · Download, as a ${phone ? 'bottom sheet' : 'popover'}`, ['Show', 'By', 'Height', 'Break down the team by', 'Mailboxtable ▸', 'Sequencetable ▸', 'Cohorttable ▸', 'Save this view…', 'Download'].every(w => words.includes(w)) && !words.includes('Share') && (await menu.getAttribute('data-popover-shape')) === (phone ? 'sheet' : 'anchored'), words.join(' · '));
        await a11y(page, `${tag} View ▾`, '[data-explorer-view-menu]');
        await shot(page, `overview-view-menu-${width}`, '[data-explorer-view-menu]');
        await menu.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Table' }).click();
        await page.keyboard.press('Escape');
        const tbl = await page.locator('[data-explorer-table=members]').evaluate(t => ({ head: [...t.querySelectorAll('th')].map(x => x.textContent), dots: t.querySelectorAll('thead [data-member-dot]').length, cells: [...t.querySelectorAll('tbody tr:last-child td')].map(x => x.textContent) }));
        const last = k => (of(k) ? num(of(k).values[n - 1]) : '0');
        ok(`${tag}: Show › Table = Week of · Team · one column per member · Unassigned, the body's digits`, tbl.head.join() === ['Week of', 'Team', ...members.map(m => m.label), 'Unassigned'].join() && tbl.dots === members.length && tbl.cells.slice(1).join() === ['team', ...members.map(m => m.key), 'unassigned'].map(last).join(), `${tbl.head.join(' · ')} → ${tbl.cells.join(' · ')}`);
        await a11y(page, `${tag} Members table`, '[data-explorer]');
        await shot(page, `overview-members-table-${width}`);
        // back to lines, then a breakdown: Team + a table
        await page.getByRole('button', { name: 'View ▾' }).click();
        await menu.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Lines' }).click();
        await menu.getByRole('button', { name: /^Mailbox/ }).click();
        await page.waitForSelector('[data-explorer-table=mailbox]', { timeout: 60000 });
        const bd = await ex(page).evaluate(el => ({ who: el.dataset.explorerWho, svg: el.querySelectorAll('svg').length, head: [...el.querySelectorAll('th')].map(x => x.textContent), scope: el.querySelector('[data-explorer-scope]').textContent }));
        ok(`${tag}: Break down the team by Mailbox = Team + a table, no lines, no address`, bd.who === 'team' && bd.svg === 0 && seen.explorer[seen.explorer.length - 1] === 'mailbox' && bd.head.length > 1 && bd.head.every(x => !/@/.test(x)), `${bd.scope} · ${bd.head.length - 1} columns`);
        await a11y(page, `${tag} Team by mailbox`, '[data-explorer]');
        await shot(page, `overview-breakdown-mailbox-${width}`);
        await page.getByRole('button', { name: 'Back to the chart' }).click();
        await page.waitForSelector('[data-explorer] svg[data-explorer-chart]', { timeout: 60000 });
        ok(`${tag}: Back to the chart returns the Team chart`, (await ex(page).getAttribute('data-explorer-who')) === 'team');
      }
      await ctx.close();
    }
    fs.writeFileSync(path.join(OUT, 'requests-after.json'), JSON.stringify({ at: new Date().toISOString(), ...after }, null, 1));

    // ── the body against the DB: sent = delivered + hard bounced + spam blocked, by the mailbox's owner ─────
    const rows = [];
    for (let from = 0; from < 5000; from += 1000) {
      const { data, error } = await h.svc.from('sales_email_daily_counts').select('day, mailbox, sequence_id, step, delivered, hard_bounced, spam_blocked').eq('business_id', B).gte('day', person.from).lte('day', person.to).order('day').order('mailbox').order('sequence_id').order('step').range(from, from + 999);
      if (error) throw new Error(error.message);
      rows.push(...data); if (data.length < 1000) break;
    }
    const { data: owners } = await h.svc.from('sales_mailbox_owners').select('mailbox_email, user_id').eq('business_id', B);
    const ownerOf = new Map(owners.map(o => [o.mailbox_email, o.user_id])), sum = new Map();
    for (const r of rows) { const k = ownerOf.get(r.mailbox) || 'unassigned', v = (r.delivered || 0) + (r.hard_bounced || 0) + (r.spam_blocked || 0); sum.set(k, (sum.get(k) || 0) + v); sum.set('team', (sum.get('team') || 0) + v); }
    const got = Object.fromEntries(person.series.map(s => [s.split_key, s.total]));
    const keys = ['team', ...person.members.map(m => m.key), 'unassigned'];
    ok(`Members' sent totals ${person.from} – ${person.to} = the email rows in the DB (${rows.length} rows), team, each member, Unassigned`, rows.length < 5000 && keys.every(k => (got[k] || 0) === (sum.get(k) || 0)), keys.map(k => `${k === 'team' || k === 'unassigned' ? k : person.members.find(m => m.key === k).label} ${num(got[k] || 0)} vs ${num(sum.get(k) || 0)}`).join(' · '));

    // ── side by side with the four boards ───────────────────────────────────────────────────────────────────
    const plain = await h.context(1500);
    const bp = await plain.newPage();
    const img = fl => `data:image/png;base64,${fs.readFileSync(path.join(OUT, fl)).toString('base64')}`;
    const SIDES = [
      ['team-1440', 'ExplorerTeam.dc.html', 1440, ['overview-team-1440', 'email-team-1440']],
      ['members-1440', 'ExplorerMembers.dc.html', 1440, ['overview-members-alone-1440', 'overview-members-alone-solo-1440', 'overview-members-over-1440', 'overview-members-over-picked-1440', 'email-members-alone-1440']],
      ['states-1440', 'ExplorerStates.dc.html', 1440, ['overview-view-menu-1440', 'overview-hover-1440', 'overview-measure-menu-1440', 'overview-members-table-1440', 'overview-breakdown-mailbox-1440']],
      ['phone-390', 'ExplorerPhone.dc.html', 390, ['overview-team-390', 'overview-members-over-390', 'overview-members-over-picked-390', 'overview-view-menu-390', 'overview-members-table-390', 'email-team-390', 'email-members-over-390']],
    ];
    for (const [name, board, width, shots] of SIDES) {
      await bp.setViewportSize({ width, height: 900 });
      await bp.goto(`file://${path.join(BOARD_DIR, board)}`); await bp.waitForTimeout(1200);
      await bp.screenshot({ path: path.join(OUT, `board-${name}.png`), fullPage: true });
      await bp.setViewportSize({ width: 1500, height: 900 });
      const block = (title, fl) => `<div style="padding:22px 0 8px;font-weight:600">${title}</div><img src="${img(fl)}" style="max-width:1440px;display:block;border:1px solid #333">`;
      await bp.setContent(`<body style="margin:0;background:#05070A;color:#E9ECF0;font:14px system-ui;padding:0 16px 16px">${block(`BOARD · ${board}`, `board-${name}.png`)}${shots.filter(s => fs.existsSync(path.join(OUT, `${s}.png`))).map(s => block(`BUILD · localhost, real data · ${s}`, `${s}.png`)).join('')}</body>`);
      await bp.waitForTimeout(500);
      await bp.screenshot({ path: path.join(OUT, `sidebyside-${name}.png`), fullPage: true });
      ok(`side by side: sidebyside-${name}.png`, fs.existsSync(path.join(OUT, `sidebyside-${name}.png`)));
    }
    await plain.close();
  }

  const writes = h.blocked.filter(b => !/fonts\./.test(b));
  ok('no write was tried', writes.length === 0, [...new Set(writes)].join(', '));
  ok('nothing was written: the saved views are byte for byte as they were', (await savedViews()) === savedBefore);
} catch (e) {
  ok('the run finished', false, e.message.split('\n')[0]);
} finally {
  await h.close();
  console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks · ran ${Math.round((Date.now() - T0) / 1000)} s · data requests ${total} (declared about ${DECLARED}) · writes 0 · Claude 0 · Apollo 0 · sends 0`);
  console.log('restored: yes (nothing changed)');
  process.exit(checks.every(Boolean) ? 0 : 1);
}
