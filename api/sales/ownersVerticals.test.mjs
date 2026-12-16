// owners-and-verticals-v1 Stage 1: the loader and its default rows, the code parser v2, the campaign family, the metric
// dictionary, the Owners writers and the plan line's "lead is". node --test api/sales/ownersVerticals.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { DEFAULT_VERTICALS, CODE_VERTICALS, verticalTable, PLAYS } from '../../src/constants/verticals.js';
import { standardCode, bucketForName, familyOf, CAMPAIGN_ENGINES, ENGINES } from '../../src/constants/buckets.js';
import { loadVerticals, forgetVerticals } from './verticals.js';
import { loadOwners, loadLeads, RESPONSIBILITIES } from './owners.js';
import { listOwners, planOwner, actOwner, undoOwnerEvent, saveInitials, saveLabel, undoLabel } from './ownerRoutes.js';
import { deriveCampaign, familyGroups, bestVersion } from './campaignMath.js';
import { metricRow, METRIC, outlookRows } from './campaignMetrics.js';
import { buildPlan, verticalCard, investorPlan } from './planMath.js';

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const B = id(1), JACK = id(901), CY = id(902), SEIF = id(903), GONE = id(999);
const db = (extra = {}) => fakeSupabase({
  business_members: [[JACK, 'owner', 'Jack Zz'], [CY, 'member', 'Cyrus Yy'], [SEIF, 'viewer', 'Seif Xx']].map(([user_id, role, name], i) => ({ business_id: B, user_id, role, name, email: `m${i}@example.test`, created_at: `2026-09-0${i + 1}T00:00:00Z` })),
  profiles: [[JACK, 'Jack Zz'], [CY, 'Cyrus Yy'], [SEIF, 'Seif Xx']].map(([pid, display_name], i) => ({ id: pid, display_name, email: `m${i}@example.test` })),
  sales_settings: [{ business_id: B }], sales_settings_events: [], ...extra,
});

test('V1 the default set: 16 rows, 16 codes, MEM and GEN are Prospector’s own, Government is an employer, Rental rewards a partner; nothing typed', () => {
  assert.equal(DEFAULT_VERTICALS.length, 16);
  assert.deepEqual(DEFAULT_VERTICALS.map(v => v.short_code).sort(), ['AER', 'BRK', 'CU', 'EDU', 'FIN', 'FIT', 'GEN', 'GOV', 'HLT', 'HOS', 'MEM', 'MKP', 'REA', 'RET', 'RRW', 'TEC']);
  assert.deepEqual(DEFAULT_VERTICALS.filter(v => v.code_source === 'prospector').map(v => v.short_code), ['MEM', 'GEN']);
  const by = Object.fromEntries(DEFAULT_VERTICALS.map(v => [v.key, v]));
  assert.deepEqual([by.government.kind, by.rental_rewards.kind, by.manufacturing.short_code, by.education.kind], ['employer', 'partner', 'AER', 'employer']);
  assert.ok(DEFAULT_VERTICALS.every(v => !('play' in v) && !('promise' in v) && !('fit' in v)), 'play, promise and fit start empty');
  assert.deepEqual([by.education.rules, by.rental_rewards.rules].map(r => JSON.stringify(r)), Array(2).fill('{"industries":{},"naics":{},"name":{}}'), 'the two new rows hold no rule: nothing is filed to them by derivation');
  assert.ok(CODE_VERTICALS.rows.every(r => r.play === null && r.promise === null && r.fit === null));
});

test('V1 the loader: a first read copies the 16 defaults in with one event each; a second read writes nothing; the table is the rows’ own', async () => {
  const sb = db();
  const t = await loadVerticals(sb, B, { now: 1e12 });
  const rows = (await sb.from('sales_verticals').select('*')).data, events = (await sb.from('sales_vertical_events').select('*')).data;
  assert.deepEqual([rows.length, events.length, new Set(events.map(e => e.kind)).size, events[0].kind, events[0].by_user ?? null, events[0].origin], [16, 16, 1, 'default', null, 'system']);
  assert.deepEqual([t.VERTICALS.length, t.rows.every(r => r.id), t.byCode.get('MEM').key, t.byCode.get('GEN').code_source, t.byKey.get('hospitality').sort], [16, true, 'membership', 'prospector', 0]);
  assert.ok(rows.every(r => r.play == null && r.promise == null && r.fit == null));
  forgetVerticals(sb, B);
  await loadVerticals(sb, B, { now: 1e12 });
  assert.equal((await sb.from('sales_verticals').select('id')).data.length, 16);
  assert.equal((await sb.from('sales_vertical_events').select('id')).data.length, 16);
  assert.equal(await loadVerticals(sb, B, { now: 1e12 + 1 }), await loadVerticals(sb, B, { now: 1e12 + 2 }), 'one table per workspace inside the memo');
  // the owner's rows decide: a renamed label, a new vertical with its own rule, an archived one
  await sb.from('sales_verticals').update({ label: 'Marketplaces & PEOs' }).eq('key', 'peo_platforms');
  await sb.from('sales_verticals').update({ archived_at: '2026-12-20T00:00:00Z' }).eq('key', 'fitness');
  await sb.from('sales_verticals').insert({ business_id: B, key: 'logistics', label: 'Logistics', short_code: 'LOG', code_source: 'prospector', kind: 'employer', rules_json: { industries: { employer: ['Logistics & Supply Chain'] }, naics: {}, name: { any: ['logistics', '(bad'] } }, sort: 99 });
  forgetVerticals(sb, B);
  const u = await loadVerticals(sb, B, { now: 1e12 });
  assert.deepEqual([u.VERTICAL_WORD.peo_platforms, u.VERTICAL_WORD.fitness, u.VERTICALS.includes('fitness'), u.KEYS.includes('fitness'), u.VERTICALS.includes('logistics')], ['Marketplaces & PEOs', 'archived: Fitness', false, true, true]);
  assert.deepEqual([u.verticalOf({ kind: 'employer', industry: 'logistics & supply chain' }), u.nameVertical('West logistics test'), u.nameVertical('Fitness employers'), u.verticalOf({ kind: 'employer', override: 'fitness' })],
    [{ vertical: 'logistics', via: 'industry' }, 'logistics', null, { vertical: 'fitness', via: 'typed' }], 'a pattern that does not compile is left out; an archived vertical stops classifying and keeps its records');
  assert.deepEqual(CODE_VERTICALS.verticalOf({ kind: 'employer', industry: 'logistics & supply chain' }), { vertical: null, via: null }, 'the default set is untouched by a workspace’s rows');
});

test('V4 parser v2: new format · legacy · ALL · unknown initials · no code', () => {
  const T = verticalTable(DEFAULT_VERTICALS), initials = { JC: JACK, CY };
  const hotels = [{ kind: 'employer', vertical: 'hospitality' }, { kind: 'employer', vertical: 'hospitality' }, { kind: 'employer', vertical: 'tech' }];
  // new format
  const a = deriveCampaign({ name: 'HOS-PUSH-COLD-v2 | CY | Hotels Q1', companies: [{ kind: 'employer', vertical: 'tech' }], verticals: T, initials });
  assert.deepEqual([a.bucket_code, a.family, a.version, a.vertical, a.vertical_via, a.kind, a.engine, a.play, a.code_owner, a.code_owner_user_id, a.no_code], ['HOS-PUSH-COLD-v2', 'HOS-PUSH-COLD', 2, 'hospitality', 'code', 'employer', 'outbound', 'fix_and_push', 'CY', CY, false]);
  assert.deepEqual(['VISIT', 'COLD', 'SIGNAL', 'PARTNER', 'REFERRAL', 'EVENT', 'WARM'].map(t => standardCode(`RET-LEAD-${t}-v1 | JC | x`, T).engine), ['visitor', 'outbound', 'outbound', 'partner', 'referral', 'event', 'network']);
  assert.deepEqual(['LEAD', 'PUSH', 'HARVEST', 'LATER', 'PARTNER'].map(p => standardCode(`RET-${p}-COLD-v1 | JC | x`, T).play), PLAYS);
  assert.deepEqual([standardCode('mem-partner-partner-v3|jc|x', T).code, standardCode('GEN-LATER-WARM-v10 | JC | x', T).vertical, standardCode('RRW-PARTNER-PARTNER-v1 | JC | x', T).kind], ['MEM-PARTNER-PARTNER-v3', 'general', 'partner'], 'any case; MEM and GEN file like any code');
  assert.ok(CAMPAIGN_ENGINES.includes('event') && !ENGINES.includes('event'), 'event is a campaign’s engine only');
  // legacy
  const b = deriveCampaign({ name: '[EMP-HC] Hospital systems', companies: hotels, verticals: T, initials });
  assert.deepEqual([b.bucket_code, b.vertical, b.vertical_via, b.engine, b.play, b.family, b.code_owner, b.no_code], ['EMP-HC', 'healthcare', 'code', 'outbound', null, null, null, false]);
  assert.deepEqual([bucketForName('INB-VIS follow-up').engine, familyOf('EMP-HC'), familyOf('HOS-PUSH-COLD-v2')], ['visitor', null, { family: 'HOS-PUSH-COLD', version: 2 }]);
  // ALL: no vertical in the code - the companies say it, then the name's words, else none
  const c = deriveCampaign({ name: 'ALL-LEAD-COLD-v1 | JC | Holiday Radar', companies: hotels, verticals: T, initials });
  assert.deepEqual([c.bucket_code, c.vertical, c.vertical_via, c.kind, c.play, c.code_owner_user_id], ['ALL-LEAD-COLD-v1', 'hospitality', 'majority', 'employer', 'lead_now', JACK]);
  assert.deepEqual([deriveCampaign({ name: 'ALL-LEAD-COLD-v1 | JC | Retail stores', verticals: T }).vertical_via, deriveCampaign({ name: 'ALL-LEAD-COLD-v1 | JC | Holiday Radar', verticals: T }).vertical], ['name', null]);
  // unknown initials: the owner is unknown, never an error; the campaign still files by its code
  const d = deriveCampaign({ name: 'HOS-LEAD-COLD-v1 | MK | Hotels', verticals: T, initials });
  assert.deepEqual([d.bucket_code, d.code_owner, d.code_owner_user_id], ['HOS-LEAD-COLD-v1', 'MK', null]);
  // no code: filed by the later rules, and it says why
  const e = deriveCampaign({ name: 'Hotels 5-Step', companies: hotels, verticals: T, initials });
  assert.deepEqual([e.bucket_code, e.vertical, e.vertical_via, e.no_code, e.no_code_why], [null, 'hospitality', 'majority', true, 'its name carries no code']);
  const miss = n => { const x = deriveCampaign({ name: n, verticals: T, initials }); return [x.bucket_code, x.no_code, x.no_code_why, x.code_owner]; };
  assert.deepEqual(miss('ALL-LEAD-LOCAL-v1 | JC | SF Benefits'), [null, true, 'LOCAL is not a type (COLD · SIGNAL · VISIT · PARTNER · REFERRAL · EVENT · WARM)', 'JC']);
  assert.deepEqual(miss('PRT-LO | JC | Loan Officers'), [null, true, 'PRT-LO is not VERT-BUCKET-TYPE-vN', 'JC']);
  assert.deepEqual(miss('XYZ-LEAD-COLD-v1 | JC | x'), [null, true, 'XYZ is no vertical’s code'.replace('’', "'"), 'JC']);
  assert.deepEqual(miss('HOS-SOON-COLD-v1 | JC | x').slice(0, 2), [null, true]);
  assert.equal(standardCode('Re-engage | now', T), null, 'a name with one bar is not the standard’s shape');
  assert.deepEqual(deriveCampaign({ name: 'EMP-FIT | CY | Gyms', verticals: T, initials }).bucket_code, 'EMP-FIT', 'a legacy code written with bars still files by the legacy map');
});

test('V5 a family is one code across its versions; the best version reads Scale first, then a whole history, then the reply rate', () => {
  const c = (cid, name, family, version, verdict, people, replies, partial = false) => ({ id: cid, name, family, version, verdict, verdict_word: verdict, verdict_line: '', status: 'live', vertical: 'hospitality', play: 'fix_and_push', metrics: { people, replies: { n: replies }, meetings: { n: 0 }, partial } });
  const list = [c('a', 'v1', 'HOS-PUSH-COLD', 1, 'keep_testing', 200, 1), c('b', 'v2', 'HOS-PUSH-COLD', 2, 'scale', 150, 3), c('x', 'legacy', null, null, 'scale', 500, 50), c('r', 'r1', 'RET-LEAD-COLD', 1, 'too_small', 10, 0)];
  const g = familyGroups(list, [{ id: 'd', name: 'v3 draft', family: 'HOS-PUSH-COLD', version: 3, status: 'draft', verdict: 'draft' }]);
  assert.deepEqual(g.map(f => [f.family, f.versions.map(v => v.version), f.best]), [['HOS-PUSH-COLD', [1, 2, 3], { id: 'b', version: 2 }], ['RET-LEAD-COLD', [1], { id: 'r', version: 1 }]]);
  assert.deepEqual(g[0].versions.map(v => [v.people, v.replies]), [[200, 1], [150, 3], [null, null]], 'the same measures side by side; a draft holds none');
  assert.equal(bestVersion([c('p', 'p', 'F', 1, 'scale', 10, 9, true), c('w', 'w', 'F', 2, 'scale', 100, 2)]).id, 'w');
});

test('V9 the dictionary: enrolled is not held and says so; replies are per 100 people emailed; a partial campaign prints no rate; lives carry their unknowns', () => {
  const metrics = { delivered: 400, people: 200, replies: { n: 3, of: 200 }, human_opens: { n: 50, of: 400 }, partial: false };
  const row = metricRow({ metrics, credited: { meetings: 2, opportunities: 1, signed: 1 }, lives: { sum: 1200, signed: 1, unknown: 0 }, delivery: { delivered: 400, hard_bounced: 4, spam_blocked: 1 } });
  assert.deepEqual([row.enrolled, row.replies_per_100, row.bounced, row.first_meetings.value, row.lives, row.opens.greyed, row.positive.value], [{ value: null, note: METRIC.enrolled.note }, { value: 1.5, base: 'people emailed', note: null }, { value: 5, of: 400 }, 2, { value: 1200, unknown: 0 }, true, null]);
  assert.equal(metricRow({ metrics: { ...metrics, partial: true }, credited: { meetings: 0, opportunities: 0, signed: 0 }, lives: { sum: 0, signed: 0, unknown: 0 }, delivery: { delivered: 0, hard_bounced: 0, spam_blocked: 0 } }).replies_per_100.value, null);
  assert.deepEqual(outlookRows({ outlook: [{ owner_user_id: CY, companies: 2, meetings: 1, opportunities: 0, signed: 0 }, { owner_user_id: null, companies: 1, meetings: 0, opportunities: 0, signed: 0 }] }, new Map([[CY, 'Cyrus']])).map(r => [r.key, r.name, r.computed, r.companies]),
    [['outlook:' + CY, 'Outlook · Cyrus', true, 2], ['outlook:unmapped', 'Outlook · no member mapped', true, 1]]);
  assert.ok(Object.values(METRIC).every(m => m.word && (m.held ? m.says : m.note)));
});

test('V2 Owners: everything starts unassigned; plan writes nothing; act moves the lead with one event; support comes from its own move; undo puts the set back', async () => {
  const sb = db(), count = async t => (await sb.from(t).select('id')).data.length;
  const board = (await listOwners(sb, B)).body;
  assert.deepEqual([board.verticals.length, board.responsibilities.length, board.unassigned, board.members.map(m => m.name), board.initials], [16, 8, { verticals: 16, responsibilities: 8 }, ['Jack', 'Cyrus', 'Seif'], []]);
  assert.deepEqual(board.responsibilities.map(r => r.key), RESPONSIBILITIES);
  assert.ok(board.verticals.every(v => !v.lead && !v.support.length) && board.responsibilities.every(r => !r.lead && !r.support.length));
  const move = (key, kind, user, subject = 'vertical') => ({ subject, key, move: kind, user_id: user });
  // plan: the confirm card's words, and no write
  const p1 = (await planOwner(sb, { businessId: B, body: move('hospitality', 'set_lead', JACK) })).body;
  assert.deepEqual([p1.text, p1.from, p1.to.lead.name, p1.unchanged, p1.confirm.expect], ['Move Hospitality lead to Jack', { lead: null, support: [] }, 'Jack', false, { lead: null, support: [] }]);
  assert.deepEqual([await count('sales_vertical_owners'), await count('sales_owner_events')], [0, 0]);
  // act
  const a1 = await actOwner(sb, { businessId: B, userId: JACK, body: p1.confirm });
  assert.deepEqual([a1.status, a1.body.done, a1.body.now.lead.name, a1.body.event.kind, await count('sales_vertical_owners'), await count('sales_owner_events')], [200, 'Move Hospitality lead to Jack', 'Jack', 'set_lead', 1, 1]);
  // a stale screen is refused
  assert.equal((await actOwner(sb, { businessId: B, userId: JACK, body: { ...move('hospitality', 'set_lead', CY), expect: { lead: null, support: [] } } })).status, 409);
  assert.equal((await actOwner(sb, { businessId: B, userId: JACK, body: move('hospitality', 'set_lead', CY) })).status, 400, 'no expect, no write');
  // the lead moves: Jack -> Cyrus, and Jack is off it (a drop is lead only)
  const p2 = (await planOwner(sb, { businessId: B, body: move('hospitality', 'set_lead', CY) })).body;
  assert.equal(p2.text, 'Move Hospitality lead: Jack → Cyrus');
  const a2 = (await actOwner(sb, { businessId: B, userId: JACK, body: p2.confirm })).body;
  assert.deepEqual([(await sb.from('sales_vertical_owners').select('user_id, role')).data, a2.now.support], [[{ user_id: CY, role: 'lead' }], []]);
  // support: its own move; the lead cannot also support; a viewer may support (Q3: ownership, not permission)
  assert.equal((await planOwner(sb, { businessId: B, body: move('hospitality', 'add_support', CY) })).status, 409);
  const p3 = (await planOwner(sb, { businessId: B, body: move('hospitality', 'add_support', SEIF) })).body;
  assert.equal(p3.text, 'Add Seif as support on Hospitality');
  const a3 = (await actOwner(sb, { businessId: B, userId: JACK, body: p3.confirm })).body;
  assert.deepEqual([a3.now.lead.name, a3.now.support.map(s => s.name)], ['Cyrus', ['Seif']]);
  // a support member made lead stops being support
  const p4 = (await planOwner(sb, { businessId: B, body: move('hospitality', 'set_lead', SEIF) })).body;
  const a4 = (await actOwner(sb, { businessId: B, userId: JACK, body: p4.confirm })).body;
  assert.deepEqual([(await sb.from('sales_vertical_owners').select('user_id, role')).data, p4.text], [[{ user_id: SEIF, role: 'lead' }], 'Move Hospitality lead: Cyrus → Seif']);
  // undo: the set before comes back; an older move that has been moved over is refused; an undo is not undone
  assert.equal((await undoOwnerEvent(sb, { businessId: B, userId: JACK, eventId: a3.event.id })).status, 409);
  const u = await undoOwnerEvent(sb, { businessId: B, userId: JACK, eventId: a4.event.id });
  assert.deepEqual([u.status, u.body.now.lead.name, u.body.now.support.map(s => s.name), u.body.event.kind], [200, 'Cyrus', ['Seif'], 'undo']);
  assert.equal((await undoOwnerEvent(sb, { businessId: B, userId: JACK, eventId: a4.event.id })).status, 409);
  assert.equal((await undoOwnerEvent(sb, { businessId: B, userId: JACK, eventId: u.body.event.id })).status, 409);
  // unassign: the lead leaves, the vertical stands in Unassigned and keeps its support
  const p5 = (await planOwner(sb, { businessId: B, body: move('hospitality', 'unassign', CY) })).body;
  const a5 = (await actOwner(sb, { businessId: B, userId: JACK, body: p5.confirm })).body;
  assert.deepEqual([p5.text, a5.now.lead, a5.now.support.map(s => s.name)], ['Take Cyrus off Hospitality', null, ['Seif']]);
  assert.equal((await planOwner(sb, { businessId: B, body: move('hospitality', 'unassign', JACK) })).status, 409);
  // a responsibility moves the same way; nobody outside the workspace; nothing that is not on the lists
  const r1 = (await planOwner(sb, { businessId: B, body: move('outbound', 'set_lead', JACK, 'responsibility') })).body;
  await actOwner(sb, { businessId: B, userId: JACK, body: r1.confirm });
  assert.deepEqual([r1.text, (await sb.from('sales_responsibility_owners').select('key, user_id, role')).data], ['Move Outbound lead to Jack', [{ key: 'outbound', user_id: JACK, role: 'lead' }]]);
  assert.deepEqual([(await planOwner(sb, { businessId: B, body: move('hospitality', 'set_lead', GONE) })).status, (await planOwner(sb, { businessId: B, body: move('crypto', 'set_lead', JACK) })).status, (await planOwner(sb, { businessId: B, body: move('sales', 'set_lead', JACK, 'responsibility') })).status, (await planOwner(sb, { businessId: B, body: move('hospitality', 'drop', JACK) })).status], [400, 404, 400, 400]);
  const events = (await sb.from('sales_owner_events').select('kind, vertical_id, responsibility_key')).data;
  assert.deepEqual([events.map(e => e.kind), events.every(e => !!e.vertical_id !== !!e.responsibility_key)], [['set_lead', 'set_lead', 'add_support', 'set_lead', 'undo', 'unassign', 'set_lead'], true]);
  const o = await loadOwners(sb, B), leads = await loadLeads(sb, B);
  assert.deepEqual([o.byResponsibility.get('outbound'), leads.size], [{ lead: JACK, support: [] }, 0]);
});

test('V2 initials: the owner maps them, a sequence name’s OWNER reads through the map, unmapped initials read nobody', async () => {
  const sb = db();
  assert.deepEqual([(await saveInitials(sb, { businessId: B, userId: JACK, body: { initials: 'cy', user_id: CY } })).body.initials, (await saveInitials(sb, { businessId: B, userId: JACK, body: { initials: 'JC', user_id: JACK } })).body.initials.map(i => [i.initials, i.member.name])],
    [[{ initials: 'CY', member: { id: CY, name: 'Cyrus' } }], [['CY', 'Cyrus'], ['JC', 'Jack']]]);
  assert.deepEqual([(await saveInitials(sb, { businessId: B, userId: JACK, body: { initials: 'J', user_id: JACK } })).status, (await saveInitials(sb, { businessId: B, userId: JACK, body: { initials: 'MK', user_id: GONE } })).status], [400, 400]);
  const { initials } = await loadOwners(sb, B);
  assert.deepEqual(initials, { CY, JC: JACK });
  assert.deepEqual((await saveInitials(sb, { businessId: B, userId: JACK, body: { initials: 'CY', user_id: null } })).body.initials.map(i => i.initials), ['JC']);
  assert.equal((await sb.from('sales_settings_events').select('key')).data.filter(e => e.key === 'owner_initials').length, 3, 'every change of the map leaves a settings event');
});

test('V2 responsibility labels: the owner renames one (a settings event), the board and the hub read the label, the settings Undo puts the word back; the key never moves', async () => {
  const sb = db(), label = async key => (await listOwners(sb, B)).body.responsibilities.find(r => r.key === key).label;
  const saved = await saveLabel(sb, { businessId: B, userId: JACK, body: { key: 'outbound', label: '  Cold   outbound ' } });
  assert.deepEqual([saved.status, saved.body.label, saved.body.unchanged, !!saved.body.event.id, await label('outbound')], [200, 'Cold outbound', false, true, 'Cold outbound']);
  assert.deepEqual((await loadOwners(sb, B)).labels, { outbound: 'Cold outbound' });
  assert.deepEqual([(await saveLabel(sb, { businessId: B, userId: JACK, body: { key: 'outbound', label: 'Cold outbound' } })).body.unchanged, (await saveLabel(sb, { businessId: B, userId: JACK, body: { key: 'nope', label: 'x' } })).status,
    (await saveLabel(sb, { businessId: B, userId: JACK, body: { key: 'outbound', label: 'x'.repeat(41) } })).status, (await saveLabel(sb, { businessId: B, userId: JACK, body: { key: 'outbound', label: 'government' } })).status], [true, 400, 400, 409]);
  const undone = await undoLabel(sb, { businessId: B, userId: JACK, eventId: saved.body.event.id });
  assert.deepEqual([undone.status, await label('outbound'), (await undoLabel(sb, { businessId: B, userId: JACK, eventId: saved.body.event.id })).status, (await undoLabel(sb, { businessId: B, userId: JACK, eventId: 'x' })).status], [200, 'Outbound', 409, 404]);
  // the key's own word, or nothing, stores no label
  await saveLabel(sb, { businessId: B, userId: JACK, body: { key: 'government', label: 'Gov' } });
  assert.deepEqual([(await saveLabel(sb, { businessId: B, userId: JACK, body: { key: 'government', label: null } })).body.label, (await loadOwners(sb, B)).labels], ['Government', {}]);
});

test('V2 the plan line reads its vertical’s lead: "lead is <name>" when the typed owner differs; the typed owner stays; the investor version holds neither', () => {
  const goal = (n, vertical, owner) => ({ id: id(n), parent_id: null, level: 'company', year: 2027, name: `Line ${n}`, measure_kind: 'funnel', measure_key: 'approached', vertical, owner_user_id: owner, period_start: '2027-01-01', period_end: '2027-12-31', target: 10, created_at: `2026-12-0${n}T00:00:00Z`, updated_at: 'u' });
  const names = new Map([[JACK, 'Jack'], [CY, 'Cyrus']]), leads = new Map([['hospitality', CY], ['retail', CY]]);
  const rows = buildPlan([goal(1, 'hospitality', JACK), goal(2, 'retail', CY), goal(3, 'tech', JACK), goal(4, null, JACK)], { today: '2027-02-19', names, leads });
  assert.deepEqual(rows.map(r => [r.vertical, r.owner.name, r.lead?.name || null, r.lead_is]), [[null, 'Jack', null, null], ['hospitality', 'Jack', 'Cyrus', 'lead is Cyrus'], ['retail', 'Cyrus', 'Cyrus', null], ['tech', 'Jack', null, null]]);
  const card = verticalCard(rows, [], { year: 2027, today: '2027-02-19', leads, names });
  assert.deepEqual(card.rows.filter(r => r.lead).map(r => [r.word, r.owner?.name || null, r.lead.name]), [['Hospitality', 'Jack', 'Cyrus'], ['Retail', 'Cyrus', 'Cyrus']]);
  assert.ok(!/lead|Cyrus|Jack/.test(JSON.stringify(investorPlan({ goals: rows, verticals: card }))));
});
