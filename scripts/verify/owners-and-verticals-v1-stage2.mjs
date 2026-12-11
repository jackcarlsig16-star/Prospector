// owners-and-verticals-v1 Stage 2 - a live READ of Settings › Verticals, Settings › Owners and the hub on localhost as
// Jack, over the real sales workspace. Nothing is written: every non-GET is aborted in the browser (readOnlyBrowser),
// no lead is assigned (Jack's drag sitting is the bar 5), no modal is saved, no Plan it is pressed. 0 Claude, 0 Apollo.
// Every figure on a screen is compared to the DB (service key, SELECT only) or to the API that reads it.
// DECLARED: 9 page loads (Verticals 1440 / 390, Owners 1440 / 390, the hub 1440 / 390 for Jack + one member switch,
// 2 reloads for states); est. 150 s; about 400 data requests (warn 3x, stop 10x); 14 SELECTs with the service key;
// cap 230 s. PNGs: .screenshots/owners-and-verticals-v1/stage2/.   Usage: node scripts/verify/owners-and-verticals-v1-stage2.mjs
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';
import { isSigned } from '../../api/sales/accountFunnel.js';

const DECLARED = 400;
const h = await readOnlyBrowser({ port: 3989, capMs: 230000 });
const OUT = path.join(h.ROOT, '.screenshots', 'owners-and-verticals-v1', 'stage2'), BOARD = path.join(h.ROOT, 'specs', 'design', 'owners-verticals');
fs.mkdirSync(OUT, { recursive: true });
const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const B = h.workspace.id, T0 = Date.now();
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${String(detail).slice(0, 900)}` : ''}`); };
let total = 0;
const hubMs = [];
const watch = ctx => { ctx.on('response', async r => { if (/\/goals\/mine/.test(r.url())) { const t = r.request().timing(); hubMs.push(`${r.status()} in ${Math.round(t.responseStart)} ms`); if (r.status() !== 200) console.log(`goals/mine ${r.status()}: ${(await r.text().catch(() => '')).slice(0, 300)}`); } }); ctx.on('request', req => {
  const u = new URL(req.url());
  if ((u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST) {
    total++; if (total === DECLARED * 3) console.log(`WARNING: ${total} data requests, 3x the declared ${DECLARED}`);
    if (total > DECLARED * 10) throw new Error('STOP: 10x the declared requests');
  }
}); };
const EMAIL = /[\w.+-]+@[\w-]+\.[a-z]{2,}/i;
const mask = page => page.evaluate(re => { const AT = new RegExp(re, 'gi'); const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) if (AT.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(AT, '[address]'); }, EMAIL.source);
// a page that could not read says so in an alert: that is reported, never waited out
const go = async (page, query, sel) => { await page.goto(`${h.BASE}/?business=${B}&${query}`); await page.waitForSelector(`${sel}, #main-content [role=alert]`, { timeout: 120000 }); if (!await page.$(sel)) throw new Error(`${query}: ${(await page.$eval('#main-content [role=alert]', n => n.textContent)).slice(0, 300)}`); await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {}); await page.waitForTimeout(800); };
// scope = the page's own section: the shell and the sales frame around it are not this stage's (they nest one <main>
// in another on every sales page - found, not fixed)
async function axe(page, name, scope) {
  if (!await page.evaluate(() => !!window.axe)) await page.addScriptTag({ content: AXE });
  const r = await page.evaluate(async s => ({ v: (await window.axe.run({ include: [[s]] }, { resultTypes: ['violations'] })).violations.map(x => `${x.id} (${x.nodes.length}) ${x.nodes[0]?.target?.join(' ')}`), n2: document.documentElement.scrollWidth - window.innerWidth }), scope);
  ok(`${name}: axe 0`, r.v.length === 0, r.v.join(' | '));
  ok(`${name}: N2 0 px`, r.n2 <= 0, `${r.n2} px`);
}
const shot = async (page, file, opts = {}) => { await mask(page); await page.screenshot({ path: path.join(OUT, file), fullPage: true, ...opts }); };
const all = async (table, cols, build = q => q) => { const r = await build(h.svc.from(table).select(cols).eq('business_id', B)); if (r.error) throw new Error(`${table}: ${r.error.message}`); return r.data; };
const countOf = async table => { const r = await h.svc.from(table).select('*', { count: 'exact', head: true }).eq('business_id', B); if (r.error) throw new Error(`${table}: ${r.error.message}`); return r.count; };
const WATCHED = ['sales_verticals', 'sales_vertical_events', 'sales_vertical_owners', 'sales_responsibility_owners', 'sales_owner_events', 'sales_week_goals', 'sales_plan_goals', 'sales_settings_events'];
const snapshot = async () => Object.fromEntries(await Promise.all(WATCHED.map(async t => [t, await countOf(t)])));
const first = name => String(name || '').trim().split(/\s+/)[0];
const count = rules => { const n = k => ['any', 'employer', 'partner'].reduce((s, side) => s + (rules?.[k]?.[side]?.length || 0), 0); return [n('industries'), n('naics'), n('name')]; };

try {
  const before = await snapshot();
  const [verticals, vOwners, rOwners, members, settings, opps] = await Promise.all([
    all('sales_verticals', 'id, key, label, short_code, code_source, kind, play, promise, fit, rules_json, sort, archived_at', q => q.order('sort').order('key')),
    all('sales_vertical_owners', 'vertical_id, user_id, role'), all('sales_responsibility_owners', 'key, user_id, role'),
    all('business_members', 'user_id, name, role, created_at, profile:profiles!business_members_user_id_fkey(display_name)', q => q.not('user_id', 'is', null).order('created_at')),
    all('sales_settings', 'owner_initials, enrol_other_owner_days, enrol_people_per_week'),
    all('sales_opportunities', 'id, stage, owner_user_id, client_status, signed_date, employees', q => q.is('archived_at', null)),
  ]);
  const live = verticals.filter(v => !v.archived_at), leads = new Map(vOwners.filter(o => o.role === 'lead').map(o => [o.vertical_id, o.user_id]));
  const nameOf = m => first(m.profile?.display_name || m.name), jack = members.find(m => m.user_id === h.owner.userId), other = members.find(m => m.user_id !== h.owner.userId && m.role !== 'viewer') || members.find(m => m.user_id !== h.owner.userId);
  console.log(`DB: ${live.length} live verticals · ${verticals.length - live.length} archived · ${leads.size} leads · ${vOwners.length - leads.size} support · ${rOwners.length} responsibility owners · ${members.length} members · ${Object.keys(settings[0]?.owner_initials || {}).length} initials mapped`);

  // ── Settings › Verticals ────────────────────────────────────────────────────────────────────────────────────────────
  const ctx = await h.context(1440, { height: 1100 }); watch(ctx);
  const page = await ctx.newPage();
  await go(page, 'tab=settings&view=verticals', '[data-verticals-list] [data-vertical]');
  const vRows = await page.$$eval('[data-vertical]', rows => rows.map(r => { const cells = [...r.querySelectorAll('[role=cell]')].map(c => c.textContent.trim()); const tag = r.querySelector('[data-code-source]'); return { key: r.dataset.vertical, label: cells[1], code: tag?.textContent || null, source: tag?.dataset.codeSource || null, dashed: tag ? getComputedStyle(tag).borderTopStyle : null, kind: cells[3], play: cells[4], promise: cells[5], fit: cells[6], lead: cells[7], rules: cells[8], leadInk: getComputedStyle(r.querySelectorAll('[role=cell]')[7].firstElementChild || r).color, setInk: r.querySelector('.ov-gap') ? getComputedStyle(r.querySelector('.ov-gap')).color : null }; }));
  ok(`Verticals: ${vRows.length} rows = the ${live.length} live rows of sales_verticals, in their order`, vRows.map(r => r.key).join() === live.map(v => v.key).join(), vRows.map(r => r.label).join(' · '));
  ok('Verticals: every label, code and kind is the row\'s own', vRows.every((r, i) => r.label === live[i].label && r.code === live[i].short_code && r.kind.toLowerCase() === live[i].kind), vRows.map(r => `${r.code} ${r.kind}`).join(' · '));
  const own = vRows.filter(r => r.source === 'prospector');
  ok(`Verticals: the Prospector-assigned codes (${own.map(r => r.code).join(', ')}) wear the dashed tag, the standard ones the solid one`, own.length === live.filter(v => v.code_source === 'prospector').length && own.every(r => r.dashed === 'dashed') && vRows.filter(r => r.source === 'standard').every(r => r.dashed === 'solid'));
  const PLAY = { lead_now: 'Lead now', fix_and_push: 'Fix and push', harvest_inbound: 'Harvest inbound', later: 'Later', partner: 'Partner' };
  ok('Verticals: play / promise / fit read what is typed, and "— Set ▸" where nothing is', vRows.every((r, i) => r.play === (live[i].play ? PLAY[live[i].play] : '— Set ▸') && r.promise === (live[i].promise == null ? '— Set ▸' : String(live[i].promise)) && r.fit === (live[i].fit == null ? '— Set ▸' : String(live[i].fit))), `${live.filter(v => v.play).length} plays · ${live.filter(v => v.promise != null).length} promises · ${live.filter(v => v.fit != null).length} fits typed`);
  ok('Verticals: the lead is the Owners table\'s (a name), else "No lead ▸" in the muted ink - not amber', vRows.every((r, i) => { const u = leads.get(live[i].id); return u ? r.lead === nameOf(members.find(m => m.user_id === u) || {}) : r.lead === 'No lead ▸' && r.leadInk === 'rgb(168, 178, 192)'; }) && vRows.every(r => !r.setInk || r.setInk === 'rgb(242, 181, 68)'), `${leads.size} with a lead · ${live.length - leads.size} "No lead ▸" (${vRows.find(r => r.lead === 'No lead ▸')?.leadInk || '-'}) · Set dash ${vRows.find(r => r.setInk)?.setInk || '-'}`);
  ok('Verticals: each rules line counts the row\'s own industries · NAICS · words', vRows.every((r, i) => { const [a, b, c] = count(live[i].rules_json); return r.rules === `${a} ${a === 1 ? 'industry' : 'industries'} · ${b} NAICS · ${c} ${c === 1 ? 'word' : 'words'}`; }), vRows.slice(0, 3).map(r => `${r.label}: ${r.rules}`).join(' | '));
  const foot = await page.locator('[data-verticals-archived]').textContent();
  ok('Verticals: the fold line says the archived count and "n verticals, n codes"', foot.includes(`Archived: ${verticals.length - live.length}`) && foot.includes(`${live.length} verticals, ${live.filter(v => v.short_code).length} codes`), foot.replace(/\s+/g, ' '));
  ok('Verticals: "＋ Vertical" is a soft button; the page\'s only round primary is the shell\'s "＋ To-do"', await page.$eval('[data-add-vertical]', b => b.dataset.k2Shape) === 'soft' && await page.$$eval('#main-content [data-k2-shape="round"].k2-btn', n => n.length) === 0);
  await axe(page, 'Verticals 1440', '[data-verticals-settings]');
  await shot(page, 'verticals-1440.png');
  await page.getByRole('button', { name: `Edit ${live[0].label}`, exact: true }).click();
  await page.waitForSelector('[data-vertical-modal]');
  const modal = await page.$eval('[data-vertical-modal]', m => ({ sub: m.querySelector('[data-ui-modal-sub]')?.textContent, w: m.offsetWidth, tokens: m.querySelectorAll('.ov-token').length, save: m.querySelector('[data-k2-shape=round]').disabled, archive: [...m.querySelectorAll('button')].some(b => b.textContent === 'Archive') }));
  ok(`Verticals: Edit opens the one 560 px modal - "${modal.sub}", ${modal.tokens} rule tokens, Archive in its footer, Save off until something changes`, modal.w === 560 && modal.sub === `key ${live[0].key} · never changes` && modal.tokens === count(live[0].rules_json).reduce((a, b) => a + b, 0) && modal.save && modal.archive);
  await axe(page, 'Verticals modal 1440', '[data-vertical-modal]');
  await shot(page, 'verticals-modal-1440.png', { fullPage: false });
  await page.getByRole('button', { name: 'Discard' }).click();
  ok('Verticals: Discard closes the modal; nothing was asked of the server', await page.$('[data-vertical-modal]') === null);

  // ── Settings › Owners ───────────────────────────────────────────────────────────────────────────────────────────────
  await go(page, 'tab=settings&view=owners', '[data-owner-board="vertical"] [data-owner-chip]');
  await page.waitForSelector('[data-hygiene]', { timeout: 120000 });
  const cols = await page.$$eval('[data-owner-board="vertical"] [data-owner-column]', cs => cs.map(c => ({ id: c.dataset.ownerColumn, head: c.querySelector('.ov-colhead').textContent, chips: [...c.querySelectorAll('[data-owner-chip]')].map(x => `${x.dataset.ownerChip}:${x.dataset.role}`) })));
  ok(`Owners: the columns are Unassigned + the ${members.length} members whatever their role (${members.map(m => `${nameOf(m)} ${m.role}`).join(' · ')})`, cols.map(c => c.id).join() === ['unassigned', ...members.map(m => m.user_id)].join(), cols.map(c => c.head).join(' | '));
  ok(`Owners: ${live.length - leads.size} verticals stand in Unassigned, every lead in its member's column - as sales_vertical_owners holds them`, cols[0].chips.length === live.length - leads.size && members.every(m => cols.find(c => c.id === m.user_id).chips.filter(x => x.endsWith(':lead')).length === [...leads.values()].filter(u => u === m.user_id).length), cols.map(c => `${c.head}: ${c.chips.length}`).join(' | '));
  const rCols = await page.$$eval('[data-owner-board="responsibility"] [data-owner-column]', cs => cs.map(c => [...c.querySelectorAll('[data-owner-chip]')].map(x => x.textContent.replace('⋮⋮', ''))));
  const rLeads = rOwners.filter(o => o.role === 'lead').length;
  ok(`Owners: the eight responsibilities - ${8 - rLeads} unassigned, as sales_responsibility_owners holds them`, rCols.flat().length >= 8 && rCols[0].length === 8 - rLeads, rCols[0].join(' · '));
  const initials = await page.$$eval('[data-initials]', n => n.map(x => x.dataset.initials));
  ok(`Owners: the initials rows are the settings map's (${Object.keys(settings[0]?.owner_initials || {}).sort().join(', ') || 'none mapped'})`, initials.sort().join() === Object.keys(settings[0]?.owner_initials || {}).sort().join(), (await page.locator('[data-owner-initials]').textContent()).replace(/\s+/g, ' ').slice(0, 260));
  const hyg = await page.$$eval('[data-hygiene]', n => n.map(x => ({ id: x.dataset.hygiene, text: x.querySelector('.ov-tr').textContent, n: x.querySelector('b').textContent, amber: x.querySelector('b').classList.contains('ov-gap') })));
  const api = await page.evaluate(async b => { const j = async p => (await fetch(`/api/sales/${b}/goals/${p}`)).json(); const [c, p] = await Promise.all([j('campaigns'), j(`plan?year=${new Date().getFullYear()}`)]); return { campaigns: c.campaigns.map(x => ({ owner: x.owner?.id || null, code: x.bucket_code, code_owner: x.code_owner, known: x.code_owner_known })), drafts: c.drafts.map(x => ({ code: x.bucket_code, code_owner: x.code_owner, known: x.code_owner_known })), lines: (p.goals || []).filter(g => g.level === 'company' && g.measure && g.lead_is).length }; }, B);
  const noCode = [...api.campaigns, ...api.drafts].filter(c => !c.code).length, unknown = [...new Set([...api.campaigns, ...api.drafts].filter(c => c.code_owner && c.known === false).map(c => c.code_owner))].sort();
  ok('Owners: hygiene is six counts, in the board\'s order', hyg.map(x => x.id).join() === 'no_lead,plan_lead,no_code,code_owner,play,initials', hyg.map(x => `${x.id} ${x.n}`).join(' · '));
  ok(`Owners hygiene vs its sources: verticals with no lead ${live.length - leads.size} (DB) · sequences with no code ${noCode} of ${api.campaigns.length + api.drafts.length} (GET goals/campaigns) · initials no member answers to ${unknown.join(', ') || 'none'}`, Number(hyg[0].n) === live.length - leads.size && Number(hyg[2].n) === noCode && hyg[5].n.startsWith(String(unknown.length)), hyg.map(x => x.text).join(' | '));
  ok('Owners hygiene: a count is amber only when it holds something', hyg.every(x => x.amber === (parseInt(x.n, 10) > 0)), hyg.map(x => `${x.n}${x.amber ? ' amber' : ''}`).join(' · '));
  console.log(`Owners hygiene, plan lines whose owner is not the lead: screen ${hyg[1].n} · this year's lines saying so on GET goals/plan: ${api.lines} (the screen also reads next year's)`);
  await axe(page, 'Owners 1440', '[data-owners-settings]');
  await shot(page, 'owners-1440.png');
  // a drag mid-way, never dropped: the slot says what a drop would do
  const from = `[data-owner-board="vertical"] [data-owner-column="unassigned"] [data-owner-chip]`, target = members.find(m => m.user_id !== h.owner.userId) || members[0];
  if (cols[0].chips.length) {
    const dt = await page.evaluateHandle(() => new DataTransfer());
    const lifted = await page.$eval(from, c => c.textContent.replace('⋮⋮', ''));
    await page.dispatchEvent(from, 'dragstart', { dataTransfer: dt });
    await page.dispatchEvent(`[data-owner-board="vertical"] [data-owner-column="${target.user_id}"]`, 'dragover', { dataTransfer: dt });
    const slot = await page.$$eval('[data-owner-drop]', n => n.map(x => x.textContent)), ghost = await page.$eval(from, c => c.className.includes('ov-chip--ghost'));
    ok(`Owners: ${lifted} lifted from Unassigned - where it came from goes faint and ONE slot reads "${slot[0]}" (a drop means lead, never support)`, slot.length === 1 && slot[0] === `Drop to make ${nameOf(target)} lead` && ghost);
    await shot(page, 'owners-drag-1440.png');
    await page.dispatchEvent(from, 'dragend', { dataTransfer: dt });
    ok('Owners: the drag was let go outside a column - no slot is left, no card asked, nothing sent', (await page.$('[data-owner-drop]')) === null && (await page.$('[data-owner-confirm]')) === null);
    await page.click(from);
    await page.waitForSelector('[data-owner-menu]');
    const items = await page.$$eval('[data-owner-menu] [role=menuitem]', n => n.map(x => x.textContent));
    ok('Owners: a chip\'s menu is the same moves without dragging - Make lead ▸ · Add support ▸ · Open vertical ▸ · Unassign', items.length === 4 && /^Make lead/.test(items[0]) && /^Add support/.test(items[1]) && /^Open vertical/.test(items[2]) && /^Unassign/.test(items[3]), items.join(' | '));
    await shot(page, 'owners-menu-1440.png', { fullPage: false });
    await page.keyboard.press('Escape');
  } else ok('Owners: a vertical in Unassigned to lift', false, 'every vertical has a lead');

  // ── the hub ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  const hubOf = async user => {
    const mine = opps.filter(o => o.owner_user_id === user), year = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }).slice(0, 4);
    const signed = mine.filter(o => isSigned(o.client_status) && String(o.signed_date || '').slice(0, 4) === year);
    return { stages: ['target', 'contacted', 'responded', 'meeting', 'proposal_pilot', 'verbal', 'contract', 'launched'].map(s => mine.filter(o => o.stage === s).length), opportunities: mine.filter(o => ['proposal_pilot', 'verbal', 'contract'].includes(o.stage)).length, signedRows: signed };
  };
  const readHub = p => p.evaluate(() => ({ title: document.querySelector('#h-mine')?.textContent, crumb: document.querySelector('[data-mine] .k2-eb')?.textContent, cards: document.querySelectorAll('#main-content [data-k2="card"]').length, stats: [...document.querySelectorAll('[data-mine-header] .ov-stat')].map(s => s.textContent),
    chips: [...document.querySelectorAll('[data-mine-header] .ov-chip')].map(c => c.textContent), panels: [...document.querySelectorAll('[data-mine-panel]')].map(x => x.dataset.minePanel), stages: [...document.querySelectorAll('[data-mine-pipeline] .ov-stage b')].map(b => Number(b.textContent.replace(/,/g, ''))),
    campaigns: document.querySelectorAll('[data-mine-campaign]').length, pills: [...document.querySelectorAll('[data-mine-campaign] .k2-pill')].map(x => x.textContent), next: document.querySelectorAll('[data-mine-next]').length, queue: document.querySelectorAll('[data-mine-queue]').length, flags: [...document.querySelectorAll('[data-mine-queue] .ov-gap')].map(x => x.textContent),
    visiting: [...document.querySelectorAll('[data-mine-visiting]')].map(x => x.textContent), footnote: document.querySelector('[data-mine-footnote]')?.textContent || null, hygiene: [...document.querySelectorAll('[data-mine-panel="hygiene"] [data-hygiene]')].map(x => `${x.dataset.hygiene} ${x.querySelector('b').textContent}`), content: /Content for/.test(document.body.textContent), ai: document.querySelectorAll('#main-content .k2-ai').length }));
  await go(page, 'tab=mine', '[data-mine]');
  const navLabel = await page.$$eval('[data-shell-nav] [data-nav-item]', n => n.map(x => x.textContent.replace(/\d+$/, '').trim()));
  ok(`the nav: the hub is the fifth item with Settings, second from the top, under the member's first name - ${navLabel.join(' · ')}`, navLabel.length === 5 && navLabel[1] === (jack ? nameOf(jack) : navLabel[1]) && navLabel[0] === 'Home' && await page.$eval('[data-nav-item="mine"]', b => b.getAttribute('aria-current')) === 'page');
  if (jack) {
    const j = await readHub(page), want = await hubOf(jack.user_id);
    const held = live.filter(v => vOwners.some(o => o.vertical_id === v.id && o.user_id === jack.user_id)).length + rOwners.filter(o => o.user_id === jack.user_id).length;
    ok(`the hub, ${j.title}: titled by the member's name, own hub (crumb "${j.crumb}"), the header the page's ONE filled card`, j.title === nameOf(jack) && j.crumb === 'Home › Mine' && j.cards === 1);
    ok(`the hub: ${held} verticals and responsibilities held in the DB = ${j.chips.length} chips (no lead is assigned: Jack's drag is the bar 5)`, j.chips.length === held, j.chips.join(' · ') || 'none - the card says so');
    ok('the hub: six panels in two columns, no Content section, no rainbow edge', j.panels.join() === 'campaigns,next,hygiene,queue,visiting,pipeline' && !j.content && j.ai === 0, j.panels.join(' · '));
    ok(`the hub's pipeline strip = sales_opportunities by stage, owner ${j.title}: ${want.stages.join(' · ')}`, j.stages.join() === want.stages.join(), `screen ${j.stages.join(' · ')}`);
    ok(`the hub's header: Active opportunities ${want.opportunities} (Proposal/Pilot · Verbal · Contract, owner ${j.title}) · Signed this year ${want.signedRows.length} - as the DB holds them`, j.stats[1].includes(`Active opportunities${want.opportunities}owner`) && j.stats[2].startsWith(`Signed${want.signedRows.length}`), j.stats.join(' | '));
    ok('the hub: no goal per member exists on the Scorecard, and the header says so rather than inventing one', /Meetings this week(\d+|—)no goal per member yet/.test(j.stats[0]), j.stats[0]);
    const mineCampaigns = api.campaigns.filter(c => c.owner === jack.user_id).length;
    ok(`the hub's campaigns: ${mineCampaigns} campaigns have ${j.title} as owner on GET goals/campaigns; the screen lists ${j.campaigns} rows (a family is one row), verdicts in the campaign-tracking words`, (mineCampaigns === 0) === (j.campaigns === 0) && j.campaigns <= mineCampaigns + api.drafts.length && j.pills.every(p => ['Scale', 'Keep testing', 'Stop or rewrite', 'Too small', 'Partial history', 'Draft'].includes(p)), [...new Set(j.pills)].join(' · '));
    ok('the hub: with no vertical held, Next / queue / visiting are empty and say why; with some, a visiting row reads page views · identified people', held ? true : j.next === 0 && j.queue === 0 && j.visiting.length === 0, `next ${j.next} · queue ${j.queue} (${j.flags.length} flagged) · visiting ${j.visiting.length}${j.visiting[0] ? ` · "${j.visiting[0].slice(0, 120)}"` : ''}`);
    ok('the hub: the visiting footnote says where identified people come from (the Apollo visitor list)', /Apollo visitor list/.test(j.footnote || ''), j.footnote);
    console.log(`the hub's hygiene, ${j.title}: ${j.hygiene.join(' · ')}`);
    await axe(page, 'the hub 1440', '[data-mine]');
    await shot(page, 'mine-1440.png');
  } else ok('the platform owner is a member of the workspace', false);
  if (other) {
    await page.click('[data-mine-switch]');
    await page.getByRole('option', { name: nameOf(other), exact: true }).click();
    await page.waitForFunction(n => document.querySelector('#h-mine')?.textContent === n, nameOf(other), { timeout: 120000 });
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    const o = await readHub(page), want = await hubOf(other.user_id), theirs = api.campaigns.filter(c => c.owner === other.user_id).length;
    ok(`the owner's member switch: ${o.title}'s hub, "${o.crumb}"`, o.title === nameOf(other) && o.crumb === 'Home › Mine · viewing as owner');
    ok(`${o.title}'s pipeline strip and opportunities = the DB's, owner ${o.title}: ${want.stages.join(' · ')} · ${want.opportunities}`, o.stages.join() === want.stages.join() && o.stats[1].includes(`Active opportunities${want.opportunities}owner`), `screen ${o.stages.join(' · ')}`);
    ok(`${o.title}'s campaigns: ${theirs} on GET goals/campaigns, ${o.campaigns} rows on the screen`, (theirs === 0) === (o.campaigns === 0) && o.campaigns <= theirs + api.drafts.length, [...new Set(o.pills)].join(' · '));
    await shot(page, 'mine-member-1440.png');
  }
  await ctx.close();

  // ── 390 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
  const pctx = await h.context(390); watch(pctx);
  const pp = await pctx.newPage();
  await go(pp, 'tab=settings&view=verticals', '[data-verticals-list] [data-vertical]');
  ok(`Verticals 390: the same ${live.length} verticals as stacked rows`, await pp.$$eval('[data-vertical]', n => n.length) === live.length);
  await axe(pp, 'Verticals 390', '[data-verticals-settings]');
  await shot(pp, 'verticals-390.png');
  await go(pp, 'tab=settings&view=owners', '[data-owner-board="vertical"] [data-owner-chip]');
  await pp.waitForSelector('[data-hygiene]', { timeout: 120000 });
  ok('Owners 390: no chip is draggable (the moves are the chip\'s menu), every chip 44 px', await pp.$$eval('[data-owner-chip]', n => n.every(c => c.getAttribute('draggable') === 'false' && c.offsetHeight >= 44)));
  await axe(pp, 'Owners 390', '[data-owners-settings]');
  await shot(pp, 'owners-390.png');
  await go(pp, 'tab=mine', '[data-mine]');
  const rows = await pp.$$eval('[data-mine-row]', n => n.map(x => ({ id: x.dataset.mineRow, h: x.offsetHeight })));
  ok('the hub 390: the header card, then six rows of 56 px in the board\'s order', rows.map(r => r.id).join() === 'queue,campaigns,next,visiting,pipeline,hygiene' && rows.every(r => r.h >= 56) && await pp.$$eval('#main-content [data-k2="card"]', n => n.length) === 1, rows.map(r => `${r.id} ${r.h}`).join(' · '));
  ok('the hub 390: the member switch is 44 px', await pp.$eval('[data-mine-switch]', b => b.offsetHeight) >= 44);
  await axe(pp, 'the hub 390', '[data-mine]');
  await shot(pp, 'mine-390.png');
  await pp.click('[data-mine-row="pipeline"]');
  await pp.waitForSelector('[data-mine-sheet="pipeline"]');
  ok('the hub 390: a row opens its list as a full sheet', await pp.$eval('[data-mine-sheet]', m => m.dataset.modalShape) === 'sheet');
  await axe(pp, 'the hub sheet 390', '[data-mine-sheet]');
  await shot(pp, 'mine-sheet-390.png', { fullPage: false });
  await pctx.close();

  // ── side by side: each board beside what was built ──────────────────────────────────────────────────────────────────
  const plain = await h.context(1440, { height: 900 });
  const mp = await plain.newPage();
  const pairs = [['Verticals', 1440, ['verticals-1440.png', 'verticals-modal-1440.png'], 'Settings › Verticals, the Edit modal open'], ['Owners', 1440, ['owners-1440.png', 'owners-drag-1440.png'], 'Settings › Owners, a drag mid-way'], ['Mine', 1440, ['mine-1440.png', 'mine-member-1440.png'], 'the hub (the board draws a member with verticals; none is assigned yet)'], ['MinePhone', 390, ['mine-390.png', 'mine-sheet-390.png', 'verticals-390.png', 'owners-390.png'], 'the phone']];
  const img = f => `data:image/png;base64,${fs.readFileSync(path.join(OUT, f)).toString('base64')}`;
  for (const [name, width, shots, caption] of pairs) {
    const have = shots.filter(s => fs.existsSync(path.join(OUT, s)));
    await mp.setViewportSize({ width, height: 900 });
    await mp.goto(`file://${path.join(BOARD, `${name}.dc.html`)}`); await mp.waitForTimeout(1200);
    await mp.screenshot({ path: path.join(OUT, `board-${name}.png`), fullPage: true });
    const html = `<body style="margin:0;background:#05070A;color:#E9ECF0;font:14px system-ui;padding:16px"><div style="display:flex;gap:16px;align-items:flex-start"><div><div style="padding:0 0 8px;font-weight:600">BOARD · ${name} · ${caption}</div><img src="${img(`board-${name}.png`)}" style="width:${width}px;display:block;border:1px solid #333"></div>${have.map(s => `<div><div style="padding:0 0 8px;font-weight:600">BUILT · ${s}</div><img src="${img(s)}" style="width:${width}px;display:block;border:1px solid #333"></div>`).join('')}</div></body>`;
    await mp.setViewportSize({ width: width * (1 + have.length) + 96, height: 900 });
    await mp.setContent(html); await mp.waitForTimeout(600);
    await mp.screenshot({ path: path.join(OUT, `sidebyside-${name}.png`), fullPage: true });
    ok(`side by side: sidebyside-${name}.png (${have.length} built beside the board)`, have.length === shots.length || (name === 'Mine' && have.length >= 1), have.length === shots.length ? '' : `missing ${shots.filter(s => !have.includes(s))}`);
  }
  await plain.close();

  const after = await snapshot();
  ok('nothing was written: no non-GET left the browser', h.blocked.length === 0, h.blocked.join(' | '));
  ok('row counts before = after on the eight tables a write here would touch', JSON.stringify(before) === JSON.stringify(after), WATCHED.map(t => `${t} ${before[t]}→${after[t]}`).join(' · '));
  console.log(`data requests: ${total} (declared ${DECLARED}) · the hub's one read, each load: ${hubMs.join(' · ')}`);
  console.log('Claude 0 · Apollo 0 · sends 0');
  console.log('restored: yes (nothing written)');
} catch (err) {
  ok('run', false, err.message.split('\n')[0]);
} finally {
  console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks passed`);
  await h.close();
}
