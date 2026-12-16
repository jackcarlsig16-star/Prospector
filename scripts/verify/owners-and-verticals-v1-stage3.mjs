// owners-and-verticals-v1 Stage 3 - live on localhost as Jack over the real HomeLover workspace (rulings 1700, option b).
//   caffeinate -i node scripts/verify/owners-and-verticals-v1-stage3.mjs [--free] [--cap <seconds>] [--paid <n>]
// DECLARED before it runs:
//   scope: 5 page loads at 1440 (Verticals, Owners, the hub for Jack, the hub for Cyrus, Home for Scout) + 1 at 390
//     (the hub), about 500 data requests (the hub alone is 138 warm) · 1 server-side read of the funnel's row set for
//     the attribution check (~20,000 rows) + about 10 SELECTs · est. 150 s · cap 300 s (--cap)
//   WRITES, each through the screen's own plan -> act -> undo, on the REAL workspace, all put back:
//     1 a vertical "Verify stage three" is added, archived, and the archive undone - then THIS RUN's row and its
//       events are deleted with the service key (a vertical is never deleted by the app; a test row is not Jack's)
//     2 one vertical's lead is moved by a drag and the move undone - the owner rows are compared before / after, and
//       this run's two sales_owner_events rows are deleted
//   PAID: --paid 1 = ONE Scout ask ("what does Cyrus own") through the ledger; --free asks nothing · Apollo 0 · sends 0
//   kept by rule: the stored Scout ask + its usage rows, the sign-in row.
// PNGs: .screenshots/owners-and-verticals-v1-stage3/ · report: audits/owners-and-verticals-v1-stage3-live.txt
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';
import { axeViolations } from './lib/axe.mjs';
import { overflow, overflowLine } from './lib/overflow.mjs';
import { openLedger } from './lib/ledger.mjs';
import { watch } from './lib/watch.mjs';
import { loadAccountFunnelRows } from '../../api/sales/accountFunnelRoutes.js';
import { creditOf, DEFAULT_ATTRIBUTION_DAYS } from '../../api/sales/campaignMetrics.js';
import { companyJoin } from '../../api/sales/funnelMath.js';
import { laDateString } from '../../api/sales/laDate.js';

const SPEC = 'owners-and-verticals-v1-stage3', STAGE = 'owners-and-verticals-v1-stage3';
const DECLARED_REQUESTS = 500, TEST_LABEL = 'Verify stage three';
const WATCHED = ['sales_verticals', 'sales_vertical_events', 'sales_vertical_owners', 'sales_responsibility_owners', 'sales_owner_events', 'sales_settings_events', 'sales_company_context', 'sales_campaigns', 'sales_plan_goals', 'sales_scout_asks'];
const KEPT = { sales_scout_asks: 'the stored ask, kept by rule' };
const PAID_CALL_TYPES = ['scout_ask', 'scout_plan'];
const QUESTION = 'what does Cyrus own';

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > -1 ? Number(process.argv[i + 1]) : fallback; };
const FREE = process.argv.includes('--free'), CAP_S = arg('--cap', 300), PAID_CAP = FREE ? 0 : arg('--paid', 0);
const WRITE = /^\/api\/sales\/[0-9a-f-]{36}\/goals\/(verticals|owners)\/(plan|act|events\/[0-9a-f-]{36}\/undo)$/;
const h = await readOnlyBrowser({ port: 3991, capMs: CAP_S * 1000, allowPost: [WRITE, ...(PAID_CAP ? ['/api/scout/ask'] : [])] });
const B = h.workspace.id, T0 = Date.now();
const OUT = path.join(h.ROOT, '.screenshots', SPEC), REPORT = path.join(h.ROOT, 'audits', `${STAGE}-live.txt`);
fs.mkdirSync(OUT, { recursive: true });
const ledger = openLedger(path.join(OUT, 'ledger.json'), { cap: PAID_CAP });
const lines = [], results = [], pngs = [], n2 = {}, hubMs = [], acted = { vertical: [], owner: [] };
let requests = 0, violations = 0;
const say = line => { console.log(line); lines.push(line); };
const check = async (name, fn) => {
  try { const detail = await fn(); results.push(true); say(`[${Math.round((Date.now() - T0) / 1000)}s] PASS ${name}${detail ? ` - ${String(detail).slice(0, 700)}` : ''}`); }
  catch (e) { results.push(false); say(`[${Math.round((Date.now() - T0) / 1000)}s] FAIL ${name} - ${e.message.split('\n')[0].slice(0, 700)}`); }
};
const isData = u => (u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST;
const listen = ctx => {
  ctx.on('request', req => { if (isData(new URL(req.url())) && ++requests === DECLARED_REQUESTS * 3) say(`WARNING: ${requests} data requests = 3x the declared ${DECLARED_REQUESTS}`); });
  ctx.on('response', async r => {
    const u = new URL(r.url());
    if (/\/goals\/mine/.test(u.pathname)) hubMs.push(Math.round(r.request().timing().responseStart));
    if (r.request().method() === 'POST' && WRITE.test(u.pathname) && u.pathname.endsWith('/act')) { const b = await r.json().catch(() => null); if (b?.event?.id) acted[u.pathname.includes('/verticals/') ? 'vertical' : 'owner'].push(b.event.id); }
  });
};
const go = async (page, query, sel) => { await page.goto(`${h.BASE}/?business=${B}&${query}`); await page.waitForSelector(`${sel}, #main-content [role=alert]`, { timeout: 120000 }); if (!await page.$(sel)) throw new Error(`${query}: ${(await page.$eval('#main-content [role=alert]', n => n.textContent)).slice(0, 300)}`); await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {}); await page.waitForTimeout(600); };
const shot = async (page, file) => { await page.screenshot({ path: path.join(OUT, file), fullPage: true }); pngs.push(path.join('.screenshots', SPEC, file)); };
const audit = async (page, name, scope, width) => {
  await check(`${name}: axe 0`, async () => { const v = await axeViolations(page, scope); violations += v.length; assert.equal(v.length, 0, v.join(' | ')); });
  await check(`${name}: N2 0 px`, async () => { const px = (await overflow(page))[width]; n2[width] = Math.max(n2[width] || 0, px); assert.ok(px <= 0, `${px} px`); });
};
const all = async (table, cols, build = q => q) => { const r = await build(h.svc.from(table).select(cols).eq('business_id', B)); if (r.error) throw new Error(`${table}: ${r.error.message}`); return r.data; };
const first = name => String(name || '').trim().split(/\s+/)[0];
const toast = page => page.locator('[data-ui-toast]').last();
const api = (page, p) => page.evaluate(async ([b, q]) => (await fetch(`/api/sales/${b}/goals/${q}`)).json(), [B, p]);
const ownerRows = async () => JSON.stringify((await all('sales_vertical_owners', 'vertical_id, user_id, role')).map(r => `${r.vertical_id}:${r.user_id}:${r.role}`).sort());

say(`${STAGE} · declared: 6 page loads, about ${DECLARED_REQUESTS} data requests, 2 writes put back · cap ${CAP_S} s · paid cap ${PAID_CAP}${FREE ? ' (--free)' : ''} · Apollo 0`);
let tables = null;
try {
  tables = await watch(h.svc, WATCHED.map(t => (t === 'sales_scout_asks' ? { table: t, where: q => q.eq('user_id', h.owner.userId) } : { table: t, where: q => q.eq('business_id', B) })));
  const members = await all('business_members', 'user_id, name, role, created_at, profile:profiles!business_members_user_id_fkey(display_name)', q => q.not('user_id', 'is', null).order('created_at'));
  const nameOf = m => first(m.profile?.display_name || m.name), jack = members.find(m => m.user_id === h.owner.userId), cyrus = members.find(m => /^cyrus/i.test(nameOf(m)));
  assert.ok(jack && cyrus, 'Jack and Cyrus are members');
  const stale = await all('sales_verticals', 'id', q => q.eq('label', TEST_LABEL));
  assert.equal(stale.length, 0, `a "${TEST_LABEL}" row is already there from an earlier run - remove it first`);

  const ctx = await h.context(1440, { height: 1100 }); listen(ctx);
  const page = await ctx.newPage();

  // ── 1 Settings › Verticals: add + archive + Undo ────────────────────────────────────────────────────────────────────
  await go(page, 'tab=settings&view=verticals', '[data-verticals-list] [data-vertical]');
  const liveBefore = (await page.$$('[data-vertical]')).length;
  await check('Verticals: "＋ Vertical" -> the modal -> Save -> the confirm card -> Add: one new row, one event, a done line with Undo', async () => {
    await page.click('[data-add-vertical]');
    await page.fill('[data-vertical-modal] [data-field="label"] input', TEST_LABEL);
    await page.locator('[data-vertical-modal]').getByRole('button', { name: 'Save' }).click();
    const card = page.locator('[data-vertical-confirm="create"]'); await card.waitFor();
    const words = (await card.textContent()).replace(/\s+/g, ' ');
    await Promise.all([page.waitForResponse(r => r.url().endsWith('/goals/verticals/act')), card.getByRole('button', { name: /^Add/ }).click()]);
    await page.waitForFunction(n => document.querySelectorAll('[data-vertical]').length === n + 1, liveBefore);
    const row = (await all('sales_verticals', 'id, key, label, kind, play, promise, fit, archived_at', q => q.eq('label', TEST_LABEL)))[0];
    assert.ok(row && !row.archived_at && row.play == null && row.promise == null && row.fit == null, 'the row is live with nothing typed');
    return `card: "${words.slice(0, 120)}" · key ${row.key} · ${row.kind} · toast "${(await toast(page).textContent()).replace(/\s+/g, ' ').slice(0, 80)}"`;
  });
  await shot(page, 'verticals-added-1440.png');
  await check('Verticals: Edit -> Archive -> confirm: the row leaves the live list and the fold counts it; it is not deleted', async () => {
    await page.getByRole('button', { name: `Edit ${TEST_LABEL}`, exact: true }).click();
    await page.locator('[data-vertical-modal]').getByRole('button', { name: 'Archive' }).click();
    const card = page.locator('[data-vertical-confirm="archive"]'); await card.waitFor();
    await Promise.all([page.waitForResponse(r => r.url().endsWith('/goals/verticals/act')), card.getByRole('button', { name: /^Archive/ }).click()]);
    await page.waitForFunction(n => document.querySelectorAll('[data-vertical]').length === n, liveBefore);
    const row = (await all('sales_verticals', 'archived_at', q => q.eq('label', TEST_LABEL)))[0];
    assert.ok(row?.archived_at, 'archived_at is stamped');
    return (await page.locator('[data-verticals-archived]').textContent()).replace(/\s+/g, ' ').slice(0, 120);
  });
  await check('Verticals: Undo on the done line brings it back (the archive event is stamped undone, an undo event beside it)', async () => {
    await Promise.all([page.waitForResponse(r => /\/goals\/verticals\/events\/.+\/undo$/.test(r.url())), toast(page).getByRole('button', { name: 'Undo' }).click()]);
    await page.waitForFunction(n => document.querySelectorAll('[data-vertical]').length === n + 1, liveBefore);
    const row = (await all('sales_verticals', 'id, archived_at', q => q.eq('label', TEST_LABEL)))[0];
    const events = await all('sales_vertical_events', 'kind, undone_at', q => q.eq('vertical_id', row.id).order('at'));
    assert.ok(!row.archived_at, 'live again');
    assert.deepEqual(events.map(e => e.kind), ['create', 'archive', 'undo']);
    assert.ok(events[1].undone_at, 'the archive is stamped undone');
    return `events: ${events.map(e => e.kind).join(' -> ')}`;
  });
  await audit(page, 'Verticals 1440', '[data-verticals-settings]', 1440);
  await check('put back: this run\'s vertical and its events are removed (service key); the list is as it was', async () => {
    const row = (await all('sales_verticals', 'id', q => q.eq('label', TEST_LABEL)))[0];
    const e = await h.svc.from('sales_vertical_events').delete().eq('business_id', B).eq('vertical_id', row.id).select('id');
    const v = await h.svc.from('sales_verticals').delete().eq('business_id', B).eq('id', row.id).select('id');
    assert.ok(!e.error && !v.error, e.error?.message || v.error?.message);
    return `${e.data.length} events + ${v.data.length} row removed`;
  });

  // ── 2 Settings › Owners: one lead by drag + Undo; the rename modal read ─────────────────────────────────────────────
  await go(page, 'tab=settings&view=owners', '[data-owner-board="vertical"] [data-owner-chip]');
  await page.waitForSelector('[data-hygiene]', { timeout: 120000 });
  const ownersBefore = await ownerRows();
  await check('Owners: a vertical dragged onto a member -> "Drop to make <name> lead" -> the confirm card -> Move; Undo puts the owner rows back exactly', async () => {
    const chip = await page.$eval('[data-owner-board="vertical"] [data-owner-chip]:not([data-role="support"])', c => ({ key: c.dataset.ownerChip, label: c.textContent.replace('⋮⋮', '').replace(/Lead$/, ''), from: c.closest('[data-owner-column]').dataset.ownerColumn }));
    const target = [cyrus, jack].find(m => m.user_id !== chip.from);
    const from = `[data-owner-board="vertical"] [data-owner-column="${chip.from}"] [data-owner-chip="${chip.key}"]`, to = `[data-owner-board="vertical"] [data-owner-column="${target.user_id}"]`;
    const dt = await page.evaluateHandle(() => new DataTransfer());
    await page.dispatchEvent(from, 'dragstart', { dataTransfer: dt });
    await page.dispatchEvent(to, 'dragover', { dataTransfer: dt });
    const slot = await page.$eval('[data-owner-drop]', n => n.textContent);
    await shot(page, 'owners-drag-1440.png');
    await page.dispatchEvent(to, 'drop', { dataTransfer: dt });
    const card = page.locator('[data-owner-confirm]'); await card.waitFor();
    const title = (await card.textContent()).replace(/\s+/g, ' ').slice(0, 90);
    await Promise.all([page.waitForResponse(r => r.url().endsWith('/goals/owners/act')), card.getByRole('button', { name: /^Move/ }).click()]);
    await page.waitForSelector(`${to} [data-owner-chip="${chip.key}"][data-role="lead"]`);
    const moved = await ownerRows();
    assert.notEqual(moved, ownersBefore, 'the owner rows moved');
    await Promise.all([page.waitForResponse(r => /\/goals\/owners\/events\/.+\/undo$/.test(r.url())), toast(page).getByRole('button', { name: 'Undo' }).click()]);
    await page.waitForSelector(`[data-owner-board="vertical"] [data-owner-column="${chip.from}"] [data-owner-chip="${chip.key}"]`);
    assert.equal(await ownerRows(), ownersBefore, 'sales_vertical_owners is as before');
    return `${chip.label.trim()}: ${chip.from === 'unassigned' ? 'Unassigned' : 'its lead'} -> ${nameOf(target)} · slot "${slot}" · card "${title}" · Undo: rows identical`;
  });
  await check('put back: this run\'s owner events (the move and its undo) are removed', async () => {
    assert.ok(acted.owner.length === 1, `one act was seen (${acted.owner.length})`);
    const undo = await all('sales_owner_events', 'id', q => q.eq('undo_of', acted.owner[0]));
    const r = await h.svc.from('sales_owner_events').delete().eq('business_id', B).in('id', [acted.owner[0], ...undo.map(x => x.id)]).select('id');
    assert.ok(!r.error, r.error?.message);
    return `${r.data.length} events removed`;
  });
  await check('Owners: a responsibility\'s menu has Rename -> ONE modal with its label, Save off until it changes; Discard writes nothing', async () => {
    await page.click('[data-owner-board="responsibility"] [data-owner-chip]');
    await page.getByRole('menuitem', { name: /Rename/ }).click();
    const m = page.locator('[data-owner-rename]'); await m.waitFor();
    const state = { label: await m.getByRole('textbox', { name: 'Label' }).inputValue(), save: await m.getByRole('button', { name: 'Save' }).isDisabled(), cards: await page.locator('[data-owner-confirm]').count() };
    await shot(page, 'owners-rename-1440.png');
    const v = await axeViolations(page, '[data-owner-rename]'); violations += v.length; assert.equal(v.length, 0, v.join(' | '));
    await m.getByRole('button', { name: 'Discard' }).click();
    assert.ok(state.label && state.save && state.cards === 0);
    return `label "${state.label}" · axe 0 on the modal`;
  });
  await audit(page, 'Owners 1440', '[data-owners-settings]', 1440);

  // ── 3 the hub for Jack and for Cyrus (read as the owner) ────────────────────────────────────────────────────────────
  const [vOwners, verticals, context] = await Promise.all([all('sales_vertical_owners', 'vertical_id, user_id, role'), all('sales_verticals', 'id, key, label, kind, archived_at'), all('sales_company_context', 'kind, segment, status')]);
  await go(page, 'tab=mine', '[data-mine]');
  const camp = await api(page, 'campaigns');
  const expected = user => {
    const led = vOwners.filter(o => o.user_id === user && o.role === 'lead').map(o => verticals.find(v => v.id === o.vertical_id)).filter(v => v && !v.archived_at);
    const own = key => context.filter(r => r.status === 'active' && (r.segment ?? 'all') === key && ['proof_point', 'angle', 'objection'].includes(r.kind)).length;
    const c1 = led.filter(v => (camp.campaigns.some(c => c.vertical === v.key && c.status === 'live') || camp.drafts.some(d => d.vertical === v.key)) && own(v.key) === 0).map(v => `C1:${v.key}`);
    const c2 = [...new Set(camp.campaigns.filter(c => c.owner?.id === user && c.verdict === 'stop_or_rewrite').map(c => `C2:${c.family || c.id}`))];
    return { led: led.length, keys: [...c1, ...c2].sort() };
  };
  let cRow = null;
  const hub = async (m, width = 1440) => {
    const d = await api(page, `mine?member=${m.user_id}`), want = expected(m.user_id);
    const screen = await page.evaluate(() => ({ title: document.querySelector('#h-mine')?.textContent, panels: [...document.querySelectorAll('[data-mine-panel]')].map(x => x.dataset.minePanel), content: [...document.querySelectorAll('[data-mine-panel="content"] [data-mine-content]')].map(x => x.textContent), empty: document.querySelector('[data-mine-panel="content"] .ov-tr')?.textContent || '' }));
    assert.equal(screen.title, nameOf(m));
    assert.equal(screen.panels.join(), 'campaigns,next,content,hygiene,queue,visiting,pipeline');
    assert.deepEqual(d.content.map(r => r.key).sort(), want.keys, `GET goals/mine content vs the DB's own count (${want.keys.join(', ') || 'none'})`);
    assert.equal(screen.content.length, d.content.length);
    assert.ok(d.content.every(r => screen.content.some(t => t.startsWith(r.suggestion))), 'every row on the screen is the API\'s');
    if (!cRow && d.content[0]) cRow = { member: m, row: d.content[0] };
    return `${width}: 7 panels · leads ${want.led} verticals · content ${d.content.length} (${d.content.map(r => r.key).join(', ') || `none: "${screen.empty.slice(0, 60)}"`}) = the DB's own count`;
  };
  await check(`the hub for ${nameOf(jack)}: Content sits between Next and Hygiene; its rows = rules C1 + C2 counted by hand from the DB`, () => hub(jack));
  await audit(page, `the hub (${nameOf(jack)}) 1440`, '[data-mine]', 1440);
  await shot(page, 'mine-jack-1440.png');
  await check('the hub: a stage click lands on Pipeline › Companies with ?owner=<slug>&stage=<id> on the address', async () => {
    await page.click('[data-mine-pipeline] .ov-stage:nth-child(2)');
    await page.waitForFunction(() => new URLSearchParams(location.search).get('view') === 'companies');
    const q = new URL(page.url()).searchParams;
    assert.deepEqual([q.get('owner'), q.get('stage'), q.get('tab')], [nameOf(jack).toLowerCase(), 'contacted', 'pipeline']);
    return page.url().split('?')[1].replace(B, '<workspace>');
  });
  await go(page, 'tab=mine', '[data-mine]');
  await check(`the hub for ${nameOf(cyrus)}, read as the owner (the switch): the same checks`, async () => {
    await page.click('[data-mine-switch]');
    await Promise.all([page.waitForResponse(r => r.url().includes(`/goals/mine?member=${cyrus.user_id}`), { timeout: 120000 }), page.getByRole('option', { name: nameOf(cyrus) }).click()]);
    await page.waitForFunction(n => document.querySelector('#h-mine')?.textContent === n, nameOf(cyrus));
    assert.ok((await page.locator('[data-mine] .k2-eb').first().textContent()).includes('viewing as owner'));
    return hub(cyrus);
  });
  await audit(page, `the hub (${nameOf(cyrus)}) 1440`, '[data-mine]', 1440);
  await shot(page, 'mine-cyrus-1440.png');

  // ── 4 one C-row's brief read against its sources ────────────────────────────────────────────────────────────────────
  await check('one C-row\'s brief, read against its sources', async () => {
    if (!cRow) {
      const stop = camp.campaigns.filter(c => c.verdict === 'stop_or_rewrite');
      return `NO C-ROW FIRES for ${nameOf(jack)} or ${nameOf(cyrus)} today, and the sources agree: ${vOwners.filter(o => o.role === 'lead').length} verticals have a lead in sales_vertical_owners (C1 needs one) · ${stop.length} campaigns read Stop or rewrite, ${stop.filter(c => [jack.user_id, cyrus.user_id].includes(c.owner?.id)).length} of them owned by either (C2 needs one) - there is no brief to read`;
    }
    const { row, member } = cRow, b = row.brief;
    if (row.rule === 'C1') {
      const names = [...camp.campaigns.filter(c => c.vertical === row.vertical && c.status === 'live'), ...camp.drafts.filter(d => d.vertical === row.vertical)].map(c => c.name);
      assert.ok(names.length && names.every(n => b.includes(`“${n}”`)), 'every campaign of the vertical on GET goals/campaigns is named in the brief');
      assert.equal(context.filter(r => r.status === 'active' && r.segment === row.vertical && ['proof_point', 'angle', 'objection'].includes(r.kind)).length, 0);
      return `${nameOf(member)} · ${row.suggestion} · ${names.length} campaigns named · 0 own context rows in sales_company_context`;
    }
    const c = camp.campaigns.find(x => x.id === row.campaign_id);
    assert.ok(c && c.verdict === 'stop_or_rewrite' && c.owner?.id === member.user_id, 'the campaign is his and reads Stop or rewrite on GET goals/campaigns');
    assert.ok(row.why.includes(`${Number(c.metrics.replies.n).toLocaleString('en-US')} `) && row.why.includes(`${Number(c.metrics.people).toLocaleString('en-US')} `), 'the why carries the campaign\'s own replies and people');
    const texts = (await all('sales_company_context', 'text, segment, kind, status', q => q.eq('kind', 'objection').eq('status', 'active'))).filter(r => [c.vertical, c.kind, 'all'].includes(r.segment ?? 'all')).map(r => r.text);
    assert.ok(texts.every(t => b.includes(`- ${t}`)), 'every stored objection of the segment is in the brief');
    assert.equal((b.match(/^- /gm) || []).length, texts.length, 'and nothing else is listed as one');
    return `${nameOf(member)} · ${row.suggestion} · ${row.why} · ${texts.length} objections = sales_company_context · ${b.split('\n').length} lines`;
  });

  // ── 5 one attribution checked by hand ───────────────────────────────────────────────────────────────────────────────
  await check('one attribution by hand: a meeting and the campaign of the last delivered touch before it', async () => {
    const rows = await loadAccountFunnelRows(h.svc, B), windowDays = camp.credit?.window_days || DEFAULT_ATTRIBUTION_DAYS;
    const credit = creditOf(rows, { windowDays }), meetings = credit.list.filter(x => x.outcome === 'meetings' && x.to === 'campaign');
    if (!meetings.length) return `no meeting is credited to a campaign today (${credit.list.filter(x => x.outcome === 'meetings').length} meetings, all to an engine or Outlook) - nothing to check by hand`;
    const one = meetings.sort((a, b) => String(b.day).localeCompare(String(a.day)))[0];
    // by hand: this company's contacts, their delivered sequence emails straight from sales_email_messages, the last one inside the window
    const { companyOf, keyOf } = companyJoin(rows), contacts = new Set([...(rows.delivered || []), ...(rows.messages || [])].filter(d => { const c = companyOf(d.account_id === undefined ? { account_id: null, contact_id: d.contact_id } : d); return c && keyOf(c) === one.company.key; }).map(d => d.contact_id).filter(Boolean));
    const raw = contacts.size ? await all('sales_email_messages', 'contact_id, sequence_id, delivered_at', q => q.in('contact_id', [...contacts].slice(0, 200)).not('delivered_at', 'is', null).not('sequence_id', 'is', null)) : [];
    const from = laDateString(new Date(Date.parse(`${one.day}T12:00:00Z`) - windowDays * 864e5));
    const inside = raw.map(m => ({ day: laDateString(new Date(m.delivered_at)), sequence: m.sequence_id })).filter(t => t.day >= from && t.day <= one.day).sort((a, b) => a.day.localeCompare(b.day));
    const last = inside[inside.length - 1], campaign = [...camp.campaigns, ...(camp.archived || [])].find(c => c.sequence_id === one.sequence);
    assert.ok(last, `no delivered sequence email to its ${contacts.size} contacts inside ${from}..${one.day} in sales_email_messages`);
    assert.equal(last.day, one.touch_day, 'the last touch day');
    assert.ok(inside.filter(t => t.day === last.day).some(t => t.sequence === one.sequence), 'the last touch is that campaign\'s');
    const credited = meetings.filter(x => x.sequence === one.sequence).length;
    if (campaign) assert.equal(campaign.dictionary?.first_meetings?.value, credited, 'GET goals/campaigns credits the same count');
    return `a company met on ${one.day} · window ${windowDays} d (${from}..) · ${inside.length} delivered sequence emails to its ${contacts.size} contacts inside it, the last on ${last.day} from “${campaign?.name || one.sequence}” · the list credits that campaign ${credited} ${credited === 1 ? 'meeting' : 'meetings'}`;
  });

  // ── 6 Scout: "what does Cyrus own" (PAID, the ledger) ───────────────────────────────────────────────────────────────
  if (PAID_CAP > 0) {
    await check(`Scout: "${QUESTION}" - one ask`, async () => {
      await go(page, 'tab=dashboard&view=overview', '[data-shell-search] input[role="combobox"]');
      const r = await ledger.ask(QUESTION, async () => {
        await page.locator('[data-shell-search] input[role="combobox"]').fill(QUESTION);
        const [res] = await Promise.all([page.waitForResponse(x => x.url().endsWith('/api/scout/ask'), { timeout: 120000 }), page.locator('[data-shell-search] input[role="combobox"]').press('Enter')]);
        return { status: res.status(), body: await res.json().catch(() => null) };
      });
      if (r.skipped) return 'SKIP - already asked by an earlier run (the ledger); not asked again';
      if (r.capped) throw new Error('HARD CAP reached - not asked');
      await page.waitForTimeout(1500);
      await shot(page, 'scout-cyrus-owns-1440.png');
      assert.equal(r.value.status, 200, JSON.stringify(r.value.body).slice(0, 200));
      const held = vOwners.filter(o => o.user_id === cyrus.user_id).map(o => `${verticals.find(v => v.id === o.vertical_id)?.label} (${o.role})`);
      const answer = String(r.value.body.answer_md || '').replace(/\s+/g, ' ');
      return `tools run: ${(r.value.body.read_line || '').slice(0, 160)} · the Owners table holds for Cyrus: ${held.join(', ') || 'nothing'} · answer: ${answer.slice(0, 420)}`;
    });
  } else say('Scout: not asked (--free or no --paid)');

  await ctx.close();
  const phone = await h.context(390); listen(phone);
  const p2 = await phone.newPage();
  await go(p2, 'tab=mine', '[data-mine]');
  await check('390: the hub\'s seven rows, Content after Next; its sheet opens', async () => {
    const rows = await p2.$$eval('[data-mine-row]', n => n.map(x => x.dataset.mineRow));
    assert.equal(rows.join(), 'queue,campaigns,next,content,visiting,pipeline,hygiene');
    await p2.click('[data-mine-row="content"]');
    await p2.waitForSelector('[data-mine-sheet="content"]');
    await shot(p2, 'mine-content-sheet-390.png');
    await p2.keyboard.press('Escape');
    return rows.join(' · ');
  });
  await audit(p2, 'the hub 390', '[data-mine]', 390);
  await shot(p2, 'mine-jack-390.png');
  await phone.close();
  say(`hub read (GET goals/mine) through the local server, ms to first byte: ${hubMs.join(' · ')}`);
} catch (e) { results.push(false); say(`FAIL run - ${e.message.split('\n')[0]}`); }

// whatever happened above: nothing of this run's is left on the vertical list
const left = await h.svc.from('sales_verticals').select('id').eq('business_id', B).eq('label', TEST_LABEL);
for (const v of left.data || []) { await h.svc.from('sales_vertical_events').delete().eq('business_id', B).eq('vertical_id', v.id); await h.svc.from('sales_verticals').delete().eq('business_id', B).eq('id', v.id); say(`put back late: removed a left-over "${TEST_LABEL}" row`); }

const spent = PAID_CAP ? await ledger.spent(h.svc, { userId: h.owner.userId, callTypes: PAID_CALL_TYPES }) : null;
const moved = tables ? await tables.done({ kept: KEPT }) : { tables: 'watched tables: not counted', line: 'restored: NO - the run stopped before the first count', restored: false };
say(`${results.filter(Boolean).length} of ${results.length} checks passed · ${requests} data requests (declared ${DECLARED_REQUESTS}) · ${Math.round((Date.now() - T0) / 1000)} s · the browser refused ${h.blocked.length} writes`);
say(`axe ${violations} · ${overflowLine(n2)}`);
say(`${ledger.line(spent)}${spent ? ` · usage rows ${spent.calls}` : ''}`);
say(moved.tables);
say(moved.line);
say(`PNGs: ${pngs.join(' · ') || 'none'} · report: audits/${STAGE}-live.txt`);
fs.writeFileSync(REPORT, `${lines.join('\n')}\n`);
await h.close();
process.exit(results.every(Boolean) && moved.restored ? 0 : 1);
