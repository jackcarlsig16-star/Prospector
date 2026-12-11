// node --test api/sales/companyContext.test.mjs  (react-scripts' Jest only runs src/)
// company-context-v1 Stage 1: the segment a record reads, the C lines a draft is handed, the lint on a draft that
// cites one, the sender's voice and its footer line, the plan -> act -> event -> undo writes, the import (a fixture
// call) and its cap, the call-note proposals, Scout's intent and verb, the Brief's angle line. In-memory Supabase,
// invented companies. 0 network, 0 Claude, 0 Apollo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { segmentOf, segmentOfRecord, segmentsFor, contextFor, contextMarkdown, voiceSummary, composeContext, listContext, planContext, actContext, undoContextEvent, fileProposals, callContextItems, proposeFromCall, readFields, linesNotImported, contextSegments, VOICE_WORDS_MAX } from './companyContext.js';
import { importContext, importUse, importDeps, importSystem, contextBoard, saveContextSettings, mayUndo, IMPORT_CAP_DEFAULT, IMPORT_CALL_TYPE } from './companyContextRoutes.js';
import { ADMIN_OPS, LINES_BY_KIND, LINES_MAX, DECLINE_DAYS_DEFAULT, declineWindow } from './companyContext.js';
import { lintDraft, mergeRules, refsOf } from './composeLint.js';
import { readMessageStream } from '../businesses/shared.js';
import { composeEmail, lintPasted, composeSystem, DEFAULT_COMPOSE_PROMPT } from './composeRoutes.js';
import { companyBrief } from './companyBrief.js';
import { salesIntents, isContextAsk, contextSegment } from './scoutIntents.js';
import { salesVerbs } from './scoutVerbs.js';

const NOW = Date.parse('2026-12-01T18:00:00Z');
const B = randomUUID(), JACK = randomUUID(), CYRUS = randomUUID(), HOTEL = randomUUID(), BROKER = randomUUID();
const at = '@';
const row = (kind, text, segment = 'all', extra = {}) => ({ id: randomUUID(), business_id: B, kind, text, segment, source: 'typed', confidence: 'stated', status: 'active', created_at: new Date(NOW - 864e5).toISOString(), updated_at: new Date(NOW - 864e5).toISOString(), ...extra });
const seed = (context = [], extra = {}) => ({
  business_members: [{ business_id: B, user_id: JACK, name: 'Jack Carlson', role: 'owner', created_at: '2026-01-01' }, { business_id: B, user_id: CYRUS, name: 'Cyrus Y', role: 'member', created_at: '2026-02-01' }],
  profiles: [{ id: JACK, email: `jack${at}homelover.test`, display_name: 'Jack Carlson' }, { id: CYRUS, email: `cyrus${at}homelover.test`, display_name: 'Cyrus Y' }],
  voice_profiles: [{ id: randomUUID(), user_email: `jack${at}homelover.test`, profile: { tone: 'direct and warm', greeting: 'Hi <first name>,', closing: 'first name alone', keyTraits: ['short sentences', 'one ask'], avoidPhrases: ['circle back'], signatureStyle: 'Jack 312-555-0142' } }],
  sales_settings: [{ business_id: B, compose_prompt: null, compose_rules: null, context_import_cap: 2, buyer_titles: [], score_weights: null, saved_views: [] }],
  sales_goals: [{ id: BROKER, business_id: B, goal_type: 'partnership', name: 'Harbor Benefits', category: '4. Brokers', pipeline_status: 'replied', owner_user_id: JACK, owner_team: 'homelover', archived_at: null, source_kind: 'inbound' }],
  sales_opportunities: [],
  sales_targets: [{ id: HOTEL, business_id: B, name: 'Quarry Hotels', kind: 'employer', status: 'researching', owner_user_id: JACK, owner_team: 'homelover', employees: 800, source_kind: 'website', vertical: 'hospitality', vertical_via: null, created_at: new Date(NOW - 5 * 864e5).toISOString(), updated_at: new Date(NOW - 5 * 864e5).toISOString() }],
  sales_company_context: context, sales_company_context_events: [], business_anthropic_usage: [],
  web_visits: [], sales_visit_skip: [], research_runs: [], sales_people: [], sales_prospect_state: [], sales_email_messages: [], sales_email_activity: [], sales_partner_events: [], sales_opportunity_events: [], sales_week_goals: [], visit_priority_override: [], sales_company_scores: [], sales_company_score_days: [],
  ...extra,
});

test('segment resolution: a record reads its vertical, its kind and all - most specific first; a NULL segment reads as all; a row filed elsewhere is not read', () => {
  assert.equal(segmentOf(null), 'all');
  assert.equal(contextSegments().ids.length, 19);
  assert.deepEqual(segmentOfRecord('target', { kind: 'employer', vertical: 'hospitality', vertical_via: null }), { kind: 'employer', vertical: 'hospitality' });
  assert.deepEqual(segmentOfRecord('partner', { category: '4. Brokers' }).kind, 'partner');
  assert.deepEqual(segmentOfRecord('employer', {}), { kind: 'employer', vertical: null });
  assert.deepEqual(segmentOfRecord('visitor', {}), { kind: null, vertical: null });
  assert.deepEqual(segmentsFor({ kind: 'employer', vertical: 'hospitality' }), ['hospitality', 'employer', 'all']);
  assert.deepEqual(segmentsFor({}), ['all']);
  const rows = [row('angle', 'for everyone'), row('angle', 'for employers', 'employer'), row('angle', 'for hotels', 'hospitality'), row('angle', 'for partners', 'partner'), row('about', 'filed with no segment', null), row('about', 'retired', 'all', { status: 'retired' }), row('proof_point', 'proposed only', 'all', { status: 'proposed' })];
  const hotel = contextFor(rows, { kind: 'employer', vertical: 'hospitality' });
  assert.deepEqual(hotel.lines.map(l => [l.ref, l.text]), [['C1', 'filed with no segment'], ['C2', 'for hotels'], ['C3', 'for employers'], ['C4', 'for everyone']]);
  assert.equal(hotel.angle, 'for hotels');
  assert.deepEqual(contextFor(rows, { kind: 'partner', vertical: null }).lines.map(l => l.text), ['filed with no segment', 'for partners', 'for everyone']);
  assert.deepEqual(contextFor(rows, {}).lines.map(l => l.text), ['filed with no segment', 'for everyone'], 'no record: the all rows, a NULL one among them');
  assert.ok(!JSON.stringify(hotel).includes('proposed only') && !JSON.stringify(hotel).includes('retired'));
});

test('lint: a draft citing C1 with the proof point\'s number is clean; without the row the number and the ref are refused; a never row bans; an about line\'s number is not ours to cite', () => {
  const c = contextFor([row('proof_point', '40 employers offer HomeLover today'), row('about', 'Founded in 2019, HomeLover helps employees buy a first home'), row('never', 'free down payment')], {});
  const rules = { ...mergeRules(null), proof_points: c.proof_points, banned_claims: [...mergeRules(null).banned_claims, ...c.never] };
  const refs = [{ ref: 'B1', text: 'Quarry Hotels · target · 800 employees' }];
  const draft = body => ({ subject: 'Quick idea', body: `${body}\n\nWorth 15 minutes? [Tue 10am]\n\nJack`, signOff: 'Jack', refs });
  assert.deepEqual(refsOf('B1, C2; c3'), ['B1', 'C2', 'C3']);
  const proof = c.lines.find(l => l.kind === 'proof_point').ref;
  assert.deepEqual(lintDraft({ ...draft('40 employers already offer HomeLover.'), claims: [{ claim: '40 employers offer it', brief_ref: proof }], own: c.lines, rules }).issues, []);
  assert.deepEqual(lintDraft({ ...draft('40 employers already offer HomeLover.'), claims: [{ claim: '40 employers', brief_ref: 'C1' }], rules: mergeRules(null) }).issues.map(i => i.rule), ['claim_unmatched', 'number_unverified']);
  assert.match(lintDraft({ ...draft('We help.'), claims: [{ claim: 'x', brief_ref: 'C9' }], own: c.lines, rules }).issues[0].detail, /C9 is not in the Brief or our own lines/);
  assert.deepEqual(lintDraft({ ...draft('Founded in 2019, we help employees buy.'), own: c.lines, rules }).issues.map(i => i.rule), ['number_unverified'], 'an about line names no number we may cite');
  assert.deepEqual(lintDraft({ ...draft('We offer a free down payment.'), own: c.lines, rules }).issues.map(i => i.rule), ['banned_claim']);
  assert.deepEqual(lintDraft({ ...draft('Got 20 minutes?'), rules: { ...rules, ask: 'a 20-minute call' } }).issues, [], "the ask row's own number");
  assert.match(contextMarkdown(c.lines), /^# WHAT WE KNOW ABOUT OURSELVES\n- \[C1\] \(about us\)/);
  assert.equal(contextMarkdown([]), '');
});

test('composeSystem: with no rows the prompt is unchanged; with rows it gains the voice block, the ask and the C wording', () => {
  const plain = composeSystem({ prompt: DEFAULT_COMPOSE_PROMPT, rules: mergeRules(null), signOff: 'Jack' });
  assert.equal(plain, composeSystem({ prompt: DEFAULT_COMPOSE_PROMPT, rules: mergeRules(null), signOff: 'Jack', context: { lines: [], voice: [], profile: null } }));
  assert.ok(!plain.includes('VOICE (how we write)') && !plain.includes('THE ASK:') && plain.includes('WHAT WE KNOW ABOUT OURSELVES'), 'the default prompt names the block');
  const full = composeSystem({ prompt: 'P', rules: { ...mergeRules(null), ask: 'a 20-minute call' }, signOff: 'Jack', context: { lines: [{ ref: 'C1', kind: 'about', text: 'x' }], voice: ['No exclamation marks'], profile: 'Tone: direct.' } });
  assert.match(full, /^P\n\nVOICE \(how we write\):\n- No exclamation marks\n- The sender's own style, learned from their sent mail: Tone: direct\.\n\nTHE ASK: a 20-minute call\n\nHARD RULES/);
  assert.ok(full.includes('a Brief line (B) or one of our own lines (C)') && full.includes('"B3" or "C1"'));
});

test('voice: the sender\'s own profile in at most 60 words with no phone; a member without one gets the company voice and the footer line - never another member\'s profile', async () => {
  const many = Array(30).fill('word').join(' ');
  const long = voiceSummary({ tone: many, greeting: many, closing: many, keyTraits: ['a', 'b'] });
  assert.equal(long.split(/\s+/).length, VOICE_WORDS_MAX);
  assert.equal(voiceSummary(null), null);
  assert.equal(voiceSummary({ learnedAt: 'x', emailCount: 25 }), null, 'no style field, no block');
  const db = fakeSupabase(seed([row('voice', 'Plain words, no hype'), row('proof_point', '40 employers offer HomeLover today'), row('ask', 'a 20-minute intro call')]));
  const rules = mergeRules(null);
  const jack = await composeContext(db, { businessId: B, userId: JACK, userName: 'Jack Carlson', type: 'target', id: HOTEL, rules });
  assert.deepEqual([jack.voice.source, jack.voice.line], ['profile', 'voice profile of Jack + company voice']);
  assert.ok(jack.context.profile.startsWith('Tone: direct and warm.') && !/555|signature/i.test(jack.context.profile));
  assert.deepEqual(jack.record, { kind: 'employer', vertical: 'hospitality' });
  assert.deepEqual([jack.rules.proof_points, jack.rules.ask], [['40 employers offer HomeLover today'], 'a 20-minute intro call']);
  const cyrus = await composeContext(db, { businessId: B, userId: CYRUS, userName: 'Cyrus Y', type: 'target', id: HOTEL, rules });
  assert.deepEqual([cyrus.voice.source, cyrus.voice.line, cyrus.context.profile, cyrus.context.voice], ['company', 'no voice profile for Cyrus — company voice', null, ['Plain words, no hype']]);
  assert.deepEqual(rules.proof_points, [], 'the workspace rules are not written into');
});

test('composeEmail and the pasted-draft lint read the same context: the C block rides in the user turn, C1 lints clean on both, the reply carries the voice footer', async () => {
  const db = fakeSupabase(seed([row('proof_point', '40 employers offer HomeLover today'), row('angle', 'Hotel staff rent near work and rarely own', 'hospitality')]));
  const calls = [];
  const body = 'Hi,\n\n40 employers already offer HomeLover to their teams.\n\nWorth 15 minutes? [Tue 10am] [Thu 2pm]\n\nCyrus';
  const call = async args => { calls.push(args); return { stop_reason: 'end_turn', usage: { input_tokens: 900, output_tokens: 200 }, content: [{ type: 'text', text: JSON.stringify({ subject: 'Quick idea for Quarry Hotels', body, why_this_company: 'hotel staff', claims: [{ claim: '40 employers', brief_ref: 'C2' }] }) }] }; };
  const r = await composeEmail(db, { businessId: B, userId: CYRUS, userName: 'Cyrus Y', type: 'target', id: HOTEL, now: NOW, call });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.context.lines.map(l => [l.ref, l.kind, l.segment]), [['C1', 'angle', 'hospitality'], ['C2', 'proof_point', 'all']]);
  assert.ok(calls[0].messages[0].content.includes('# WHAT WE KNOW ABOUT OURSELVES\n- [C1] (angle) Hotel staff rent near work') && calls[0].messages[0].content.indexOf('# Brief:') < calls[0].messages[0].content.indexOf('# WHAT WE KNOW'));
  assert.ok(calls[0].system.includes('these proof points: 40 employers offer HomeLover today.') && !calls[0].system.includes('VOICE (how we write)'));
  assert.deepEqual([r.body.lint.ok, r.body.lint.issues], [true, []]);
  assert.deepEqual(r.body.voice, { source: 'company', line: 'no voice profile for Cyrus — company voice' });
  assert.ok(r.body.brief.lines.some(l => l.kind === 'context' && l.text === 'Why HomeLover for them: Hotel staff rent near work and rarely own'), 'X7: the angle row is a Brief line');
  const pasted = await lintPasted(db, { businessId: B, userName: 'Cyrus Y', type: 'target', id: HOTEL, body: { subject: 'Quick idea', body, claims: [{ claim: '40 employers', brief_ref: 'C2' }] }, now: NOW });
  assert.deepEqual([pasted.body.lint.ok, pasted.body.own], [true, 2]);
  const partner = await lintPasted(db, { businessId: B, userName: 'Cyrus Y', type: 'partner', id: BROKER, body: { subject: 's', body, claims: [{ claim: 'x', brief_ref: 'C2' }] }, now: NOW });
  assert.deepEqual([partner.body.own, partner.body.lint.issues.map(i => i.rule)], [1, ['claim_unmatched']], 'a broker is not handed the hotel angle, so C2 is not a line there');
  const bare = await companyBrief(fakeSupabase(seed()), { businessId: B, type: 'target', id: HOTEL, now: NOW });
  assert.ok(!bare.body.lines.some(l => l.kind === 'context'), 'no angle row, no line');
});

test('writes: plan writes nothing; act adds one row + one event; an address or a phone is refused; a stale stamp is 409; undo puts it back; a created row is retired, never deleted', async () => {
  const db = fakeSupabase(seed());
  assert.equal(readFields({ kind: 'about', text: `write to sales${at}homelover.test`, segment: 'all' }).error, "A context row can't hold an email address or phone number");
  assert.equal(readFields({ kind: 'about', text: 'call 312-555-0142', segment: 'all' }).error, "A context row can't hold an email address or phone number");
  assert.match(readFields({ kind: 'about', text: 'x'.repeat(401), segment: 'all' }).error, /cap is 400/);
  assert.match(readFields({ kind: 'slogan', text: 'x' }).error, /kind must be/);
  assert.match(readFields({ kind: 'about', text: 'x', segment: 'broker' }).error, /segment must be/);
  assert.equal(readFields({ kind: 'about', text: '  two   spaces ' }).fields.segment, 'all', 'the writer writes all explicitly');
  const add = { op: 'add', kind: 'proof_point', text: '40 employers offer HomeLover today', segment: 'hospitality' };
  const plan = await planContext(db, { businessId: B, body: add });
  assert.deepEqual([plan.status, plan.body.says, plan.body.expect, db.db.sales_company_context.length], [200, 'Add proof point · Hospitality: “40 employers offer HomeLover today”', null, 0]);
  const made = await actContext(db, { businessId: B, userId: JACK, body: plan.body.confirm, now: NOW });
  assert.deepEqual([made.status, made.body.row.status, made.body.row.source, made.body.row.segment, made.body.event.kind], [201, 'active', 'typed', 'hospitality', 'create']);
  assert.equal((await actContext(db, { businessId: B, userId: JACK, body: add, now: NOW })).status, 409, 'the same fact twice');
  assert.equal((await actContext(db, { businessId: B, userId: JACK, body: { ...add, text: `mail me${at}x.test` }, now: NOW })).status, 400);
  const id = made.body.row.id;
  const edit = await planContext(db, { businessId: B, body: { op: 'edit', id, text: '45 employers offer HomeLover today' } });
  assert.deepEqual([edit.body.from.text, edit.body.to.text, edit.body.unchanged], ['40 employers offer HomeLover today', '45 employers offer HomeLover today', false]);
  assert.equal((await actContext(db, { businessId: B, userId: JACK, body: { ...edit.body.confirm, expect: 'stale' }, now: NOW + 1000 })).status, 409);
  assert.equal((await actContext(db, { businessId: B, userId: JACK, body: { op: 'edit', id, text: 'no stamp' }, now: NOW + 1000 })).status, 400);
  const edited = await actContext(db, { businessId: B, userId: JACK, body: edit.body.confirm, now: NOW + 1000 });
  assert.deepEqual([edited.status, edited.body.row.text, edited.body.event.kind], [200, '45 employers offer HomeLover today', 'edit']);
  const back = await undoContextEvent(db, { businessId: B, userId: JACK, eventId: edited.body.event.id, now: NOW + 2000 });
  assert.deepEqual([back.status, back.body.row.text], [200, '40 employers offer HomeLover today']);
  assert.equal((await undoContextEvent(db, { businessId: B, userId: JACK, eventId: edited.body.event.id, now: NOW + 3000 })).status, 409, 'already undone');
  const retire = await planContext(db, { businessId: B, body: { op: 'retire', id } });
  const retired = await actContext(db, { businessId: B, userId: JACK, body: retire.body.confirm, now: NOW + 4000 });
  assert.deepEqual([retired.body.row.status, retired.body.event.kind], ['retired', 'retire']);
  assert.equal((await planContext(db, { businessId: B, body: { op: 'retire', id } })).status, 409);
  assert.equal((await undoContextEvent(db, { businessId: B, userId: JACK, eventId: made.body.event.id, now: NOW + 5000 })).status, 409, 'the row moved since it was created');
  const fresh = await actContext(db, { businessId: B, userId: JACK, body: { op: 'add', kind: 'voice', text: 'Plain words' }, now: NOW + 6000 });
  const gone = await undoContextEvent(db, { businessId: B, userId: JACK, eventId: fresh.body.event.id, now: NOW + 7000 });
  assert.deepEqual([gone.body.row.status, db.db.sales_company_context.length], ['retired', 2]);
  assert.deepEqual(db.db.sales_company_context_events.map(e => e.kind), ['create', 'edit', 'undo', 'retire', 'create', 'undo']);
  assert.equal((await planContext(db, { businessId: B, body: { op: 'drop', id } })).status, 400);
  assert.equal((await planContext(db, { businessId: B, body: { op: 'retire', id: randomUUID() } })).status, 404);
});

test('import: the cap is read from the settings row; ONE call; what comes back is filed proposed, never active; a row with an address, a bad kind or a repeat is left out; accept and decline', async () => {
  const db = fakeSupabase(seed([row('about', 'HomeLover helps employees buy a first home')]));
  assert.deepEqual(await importUse(db, B, NOW), { used: 0, max: 2 });
  assert.equal((await importUse(fakeSupabase(seed([], { sales_settings: [{ business_id: B }] })), B, NOW)).max, IMPORT_CAP_DEFAULT);
  const calls = [];
  importDeps.call = async args => {
    calls.push(args);
    db.db.business_anthropic_usage.push({ id: randomUUID(), business_id: B, call_type: args.callType, created_at: new Date(NOW).toISOString() });
    return { stop_reason: 'end_turn', usage: { input_tokens: 500, output_tokens: 200 }, content: [{ type: 'text', text: JSON.stringify({ rows: [
      { kind: 'proof_point', segment: 'all', text: '40 employers offer HomeLover today', confidence: 'stated' },
      { kind: 'angle', segment: 'brokers', text: 'A broker keeps the client by adding a benefit', confidence: 'inferred' },
      { kind: 'about', segment: 'all', text: 'homelover helps employees buy a first home', confidence: 'stated' },
      { kind: 'about', segment: 'all', text: `Write to sales${at}homelover.test`, confidence: 'stated' },
      { kind: 'slogan', segment: 'all', text: 'Home is everything', confidence: 'stated' },
    ] }) }] };
  };
  const r = await importContext(db, { businessId: B, userId: JACK, body: { text: `About us. Reach Jack at jack${at}homelover.test or 312-555-0142.` }, now: NOW });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([calls.length, calls[0].callType, calls[0].max_tokens, calls[0].thinking, calls[0].stream], [1, IMPORT_CALL_TYPE, 24000, false, true]);
  assert.ok(!calls[0].messages[0].content.includes(at) && !calls[0].messages[0].content.includes('555'), 'the model never sees an address or phone');
  assert.deepEqual([r.body.proposed.map(p => [p.kind, p.segment, p.status, p.source]), r.body.skipped, r.body.import], [[['proof_point', 'all', 'proposed', 'import'], ['angle', 'all', 'proposed', 'import']], { invalid: 1, pii: 1, duplicate: 1, declined: 0 }, { used: 1, max: 2 }]);
  assert.ok(db.db.sales_company_context.filter(x => x.source === 'import').every(x => x.status === 'proposed'));
  assert.deepEqual(contextFor(db.db.sales_company_context, {}).proof_points, [], 'a proposal is in no draft');
  assert.equal(new Set(db.db.sales_company_context_events.map(e => e.batch_id)).size, 1);
  const [proof, angle] = r.body.proposed;
  const yes = await actContext(db, { businessId: B, userId: CYRUS, body: (await planContext(db, { businessId: B, body: { op: 'accept', id: proof.id } })).body.confirm, now: NOW + 1000 });
  const no = await actContext(db, { businessId: B, userId: CYRUS, body: (await planContext(db, { businessId: B, body: { op: 'decline', id: angle.id } })).body.confirm, now: NOW + 1000 });
  assert.deepEqual([yes.body.row.status, yes.body.event.kind, no.body.row.status], ['active', 'accept', 'retired']);
  assert.deepEqual(contextFor(db.db.sales_company_context, {}).proof_points, ['40 employers offer HomeLover today']);
  assert.equal((await planContext(db, { businessId: B, body: { op: 'accept', id: angle.id } })).status, 409);
  const undone = await undoContextEvent(db, { businessId: B, userId: CYRUS, eventId: yes.body.event.id, now: NOW + 2000 });
  assert.equal(undone.body.row.status, 'proposed');
  await importContext(db, { businessId: B, userId: JACK, body: { text: 'again' }, now: NOW });
  const capped = await importContext(db, { businessId: B, userId: JACK, body: { text: 'a third time' }, now: NOW });
  assert.deepEqual([capped.status, calls.length], [429, 2]);
  assert.equal((await importContext(db, { businessId: B, userId: JACK, body: { text: '  ' }, now: NOW })).status, 400);
  const board = await contextBoard(db, B, { canEdit: true, now: NOW });
  assert.deepEqual([board.body.counts, board.body.import.used, board.body.import.max, board.body.can_edit, board.body.segments.length], [{ active: 1, proposed: 1, retired: 1 }, 2, 2, true, 19]);
});

test('call notes: our proof points and the objections heard become proposals with the note id; no evidence, no item; a repeat is skipped', async () => {
  const raw = { our_proof_points: [{ text: '40 employers offer HomeLover today', evidence: 'we are at 40 employers now' }, { text: 'no evidence given' }], objections_heard: [{ objection: 'It costs too much for a small team', answer: 'The employer pays nothing', company: 'Quarry Hotels', evidence: 'pays nothing' }, { objection: 'Legal will stall it', answer: null, evidence: 'legal will stall' }] };
  assert.deepEqual(callContextItems(raw).map(i => [i.kind, i.confidence]), [['proof_point', 'stated'], ['objection', 'stated'], ['objection', 'inferred']]);
  assert.deepEqual(callContextItems(null), []);
  const db = fakeSupabase(seed()), note = randomUUID();
  const filed = await proposeFromCall(db, { businessId: B, userId: JACK, noteId: note, raw, now: NOW });
  assert.deepEqual(filed.proposed.map(p => [p.kind, p.status, p.source, p.source_ref]), [['proof_point', 'proposed', 'call', note], ['objection', 'proposed', 'call', note], ['objection', 'proposed', 'call', note]]);
  assert.equal(filed.proposed[1].text, 'Objection: It costs too much for a small team - Our answer: The employer pays nothing');
  assert.deepEqual(db.db.sales_company_context_events.map(e => [e.kind, e.origin]), Array(3).fill(['propose', 'call_notes']));
  assert.deepEqual((await proposeFromCall(db, { businessId: B, userId: JACK, noteId: randomUUID(), raw, now: NOW })).skipped, { invalid: 0, pii: 0, duplicate: 3, declined: 0 });
  assert.deepEqual((await fileProposals(db, { businessId: B, userId: JACK, items: [{ kind: 'about', text: 'x', segment: 'nowhere' }], source: 'call', origin: 'call_notes', now: NOW })).proposed.map(p => p.segment), ['all']);
});

test('Scout: the context asks read the active rows, narrowed by kind, segment and an objection\'s topic; "add a proof point" is a card for an owner or admin, one active row, undone by its event', async () => {
  const db = fakeSupabase(seed([row('proof_point', '40 employers offer HomeLover today'), row('proof_point', 'Proposed only', 'all', { status: 'proposed' }), row('objection', 'Objection: the cost is too high - Our answer: the employer pays nothing'), row('objection', 'Objection: legal review - Our answer: no contract change'), row('angle', 'A broker keeps the client by adding a benefit', 'brokers_consultants')]));
  const ask = q => ({ q, company: [], flags: {} });
  const intent = salesIntents.find(i => i.id === 'company_context');
  assert.ok(isContextAsk(ask('what are our proof points')) && isContextAsk(ask('how do we answer the cost objection')) && isContextAsk(ask('what do we say to brokers')));
  assert.ok(!isContextAsk(ask('who visited yesterday')) && !isContextAsk({ q: 'how do we answer Hilton', company: ['Hilton'], flags: {} }));
  assert.equal(salesIntents.find(i => i.match(ask('what are our proof points'))).id, 'company_context');
  const texts = async q => (await intent.run(db, { businessId: B, ask: ask(q) })).items.slice(1).map(i => i.text.split(' · ')[2]);
  assert.deepEqual(await texts('what are our proof points'), ['40 employers offer HomeLover today']);
  assert.deepEqual(await texts('how do we answer the cost objection'), ['Objection: the cost is too high - Our answer: the employer pays nothing']);
  assert.equal((await texts('how do we answer objections')).length, 2);
  const brokers = await intent.run(db, { businessId: B, ask: ask('what do we say to brokers') });
  assert.equal(contextSegment(ask('what do we say to brokers'), [{ id: 'all', word: 'All' }, { id: 'brokers_consultants', word: 'Brokers · consultants' }]), 'brokers_consultants');
  assert.ok(brokers.items.some(i => i.text.includes('A broker keeps the client')) && brokers.items[0].text.includes('for Brokers · consultants'));
  const verb = salesVerbs.find(v => v.id === 'add_context');
  const raw = 'Add a proof point: 12 hotel groups signed in 2026';
  assert.ok(verb.lead.test(raw.toLowerCase()) && !verb.lead.test('add a task to call quarry'));
  const ctx = role => ({ businessId: B, auth: { user: { id: JACK }, isPlatformOwner: false, roles: new Map([[B, role]]) }, today: '2026-12-01', now: NOW, planId: randomUUID() });
  assert.match((await verb.plan(db, ctx('member'), [], { raw })).cant.reason, /owner or admin/);
  assert.match((await verb.plan(db, ctx('owner'), [], { raw: 'add a proof point' })).cant.reason, /Say the fact/);
  const p = await verb.plan(db, ctx('owner'), [], { raw });
  assert.deepEqual([p.rows[0].title, p.rows[0].to], ['12 hotel groups signed in 2026', 'active proof point · All']);
  const done = await verb.act(db, ctx('owner'), p.rows[0].exec);
  const saved = db.db.sales_company_context.find(x => x.text === '12 hotel groups signed in 2026');
  assert.deepEqual([saved.status, saved.source, db.db.sales_company_context_events.at(-1).origin], ['active', 'typed', 'scout']);
  await verb.undo(db, ctx('owner'), p.rows[0].exec, done.undo);
  assert.equal(saved.status, 'retired');
  assert.equal((await listContext(db, B)).body.counts.retired, 1);
});

// ---- Stage 2 (rulings 2020) ----------------------------------------------------------------------------------------
test('rulings 2020: accept and decline are an edit (Owner + Admin); a member proposes - one proposed row, "mine" for its author, taken back by its author alone', async () => {
  const db = fakeSupabase(seed());
  assert.deepEqual(ADMIN_OPS, ['add', 'edit', 'retire', 'restore', 'accept', 'decline']);
  const body = { op: 'propose', kind: 'objection', text: 'Objection: too small - Our answer: a logo and an invite', segment: 'employer' };
  const plan = await planContext(db, { businessId: B, body });
  assert.deepEqual([plan.status, plan.body.says, plan.body.to.status, db.db.sales_company_context.length], [200, 'Propose objection · Employers: “Objection: too small - Our answer: a logo and an invite”', 'proposed', 0]);
  const made = await actContext(db, { businessId: B, userId: CYRUS, body: plan.body.confirm, now: NOW });
  assert.deepEqual([made.status, made.body.row.status, made.body.row.source, made.body.row.mine, made.body.event.kind], [201, 'proposed', 'typed', true, 'propose']);
  assert.equal((await actContext(db, { businessId: B, userId: CYRUS, body, now: NOW })).status, 409, 'the same proposal twice');
  assert.deepEqual(contextFor(db.db.sales_company_context, { kind: 'employer' }).lines, [], 'a proposal is in no draft');
  const names = new Map([[CYRUS, 'Cyrus']]);
  assert.deepEqual((await listContext(db, B, { names, userId: CYRUS })).body.rows.map(r => [r.mine, r.created_by]), [[true, 'Cyrus']]);
  assert.deepEqual((await listContext(db, B, { names, userId: JACK })).body.rows.map(r => r.mine), [false]);
  const ev = db.db.sales_company_context_events[0];
  assert.deepEqual([mayUndo(ev, CYRUS), mayUndo(ev, JACK), mayUndo({ ...ev, kind: 'accept' }, CYRUS), mayUndo({ ...ev, origin: 'import' }, CYRUS), mayUndo(null, CYRUS)], [true, false, false, false, false]);
  const back = await undoContextEvent(db, { businessId: B, userId: CYRUS, eventId: ev.id, now: NOW + 1000 });
  assert.deepEqual([back.body.row.status, db.db.sales_company_context.length], ['retired', 1]);
});

test('rulings 2020: a declined proposal (same text, same segment) is not proposed again inside the window - 90 days, or the settings row - and is after it; rows keep the order they came in', async () => {
  const db = fakeSupabase(seed());
  const items = [{ kind: 'angle', segment: 'partner', text: 'A broker keeps the client' }, { kind: 'about', text: 'First' }, { kind: 'about', text: 'Second' }, { kind: 'about', text: 'Third' }];
  const first = await fileProposals(db, { businessId: B, userId: JACK, items, source: 'import', origin: 'import', now: NOW });
  assert.deepEqual([first.proposed.length, first.decline_days], [4, DECLINE_DAYS_DEFAULT]);
  assert.deepEqual((await listContext(db, B)).body.rows.filter(r => r.kind === 'about').map(r => r.text), ['First', 'Second', 'Third']);
  const stamps = db.db.sales_company_context.map(r => r.created_at);
  assert.equal(new Set(stamps).size, 4, 'one stamp per row, so the order is the text\'s');
  const angle = first.proposed[0];
  await actContext(db, { businessId: B, userId: JACK, body: (await planContext(db, { businessId: B, body: { op: 'decline', id: angle.id } })).body.confirm, now: NOW + 1000 });
  const again = [{ kind: 'angle', segment: 'partner', text: '  a BROKER keeps the client ' }, { kind: 'angle', segment: 'all', text: 'A broker keeps the client' }];
  const soon = await fileProposals(db, { businessId: B, userId: JACK, items: again, source: 'call', sourceRef: 'n1', origin: 'call_notes', now: NOW + 30 * 864e5 });
  assert.deepEqual([soon.skipped, soon.proposed.map(p => p.segment)], [{ invalid: 0, pii: 0, duplicate: 0, declined: 1 }, ['all']], 'the same text for another segment is a different proposal');
  const late = await fileProposals(db, { businessId: B, userId: JACK, items: again.slice(0, 1), source: 'import', origin: 'import', now: NOW + 91 * 864e5 });
  assert.deepEqual([late.skipped.declined, late.proposed.length], [0, 1], 'after the window it is proposed again');
  const short = fakeSupabase(seed([], { sales_settings: [{ business_id: B, context_import_cap: 2, context_decline_days: 10 }] }));
  const one = await fileProposals(short, { businessId: B, userId: JACK, items: again.slice(0, 1), source: 'import', origin: 'import', now: NOW });
  await actContext(short, { businessId: B, userId: JACK, body: (await planContext(short, { businessId: B, body: { op: 'decline', id: one.proposed[0].id } })).body.confirm, now: NOW + 1000 });
  assert.deepEqual(await declineWindow(short, B), { days: 10, set: 10, pending: false });
  assert.equal((await fileProposals(short, { businessId: B, userId: JACK, items: again.slice(0, 1), source: 'import', origin: 'import', now: NOW + 9 * 864e5 })).skipped.declined, 1);
  assert.equal((await fileProposals(short, { businessId: B, userId: JACK, items: again.slice(0, 1), source: 'import', origin: 'import', now: NOW + 11 * 864e5 })).proposed.length, 1);
  // a row an owner retired is on file: restored, never proposed again
  const kept = fakeSupabase(seed([row('about', 'Retired by an owner', 'all', { status: 'retired' })]));
  assert.deepEqual((await fileProposals(kept, { businessId: B, userId: JACK, items: [{ kind: 'about', text: 'retired by an owner' }], source: 'import', origin: 'import', now: NOW })).skipped, { invalid: 0, pii: 0, duplicate: 1, declined: 0 });
});

test('a long table: one draft is handed each kind up to its share, so About never crowds out the proof points, the angle and the objections', () => {
  const many = (kind, n) => Array.from({ length: n }, (_, i) => row(kind, `${kind} ${String(i + 1).padStart(2, '0')}`, 'all', { created_at: new Date(NOW + i).toISOString() }));
  const c = contextFor([...many('about', 44), ...many('proof_point', 34), ...many('angle', 21), ...many('objection', 25)], {});
  const count = k => c.lines.filter(l => l.kind === k).length;
  assert.deepEqual([count('about'), count('angle'), count('proof_point'), count('objection'), c.lines.length], [LINES_BY_KIND.about, LINES_BY_KIND.angle, LINES_BY_KIND.proof_point, LINES_BY_KIND.objection, LINES_MAX]);
  assert.equal(Object.values(LINES_BY_KIND).reduce((a, b) => a + b, 0), LINES_MAX);
  assert.deepEqual([c.lines[0].text, c.proof_points.length, c.proof_points[0]], ['about 01', 10, 'proof_point 01']);
  assert.equal(c.footer, 'our lines: All only · about us 6 of 6 · angle 3 of 3 · proof point 10 of 10 · objection 5 of 5');
  // rulings 2240 #3: the slots fill with the record's vertical first, then its kind, then all - never the About lines first
  const late = (kind, text, segment) => row(kind, text, segment, { created_at: new Date(NOW + 9e5).toISOString() });
  const hotel = contextFor([...many('about', 44), ...many('angle', 21), late('angle', 'for employers', 'employer'), late('angle', 'for hotels', 'hospitality'), late('about', 'hotels: about', 'hospitality'), ...many('proof_point', 2)], { kind: 'employer', vertical: 'hospitality' });
  assert.deepEqual(hotel.lines.filter(l => l.kind === 'angle').map(l => l.text), ['for hotels', 'for employers', 'angle 01']);
  assert.deepEqual(hotel.lines.filter(l => l.kind === 'about').map(l => l.segment), ['hospitality', 'all', 'all', 'all', 'all', 'all']);
  assert.equal(hotel.footer, 'our lines: Hospitality first, then Employers, then All · about us 6 of 6 · angle 3 of 3 · proof point 2 of 10 · objection 0 of 5');
  assert.equal(contextFor([], {}).footer, null);
});

test('settings: the owner\'s two numbers - the imports a day and the decline window - each inside its range; null puts the window back to 90', async () => {
  const db = fakeSupabase(seed([], { sales_settings: [{ business_id: B, context_import_cap: 2, context_decline_days: null }] }));
  assert.equal((await saveContextSettings(db, { businessId: B, body: {} })).status, 400);
  assert.equal((await saveContextSettings(db, { businessId: B, body: { context_import_cap: 51 } })).status, 400);
  assert.equal((await saveContextSettings(db, { businessId: B, body: { context_decline_days: 0 } })).status, 400);
  assert.equal((await saveContextSettings(db, { businessId: B, body: { context_decline_days: 1.5 } })).status, 400);
  const r = await saveContextSettings(db, { businessId: B, body: { context_import_cap: 7, context_decline_days: 30 } });
  assert.deepEqual([r.status, r.body.import.max, r.body.decline.days, r.body.decline.set, db.db.sales_settings.length], [200, 7, 30, 30, 1]);
  const back = await saveContextSettings(db, { businessId: B, body: { context_decline_days: null } });
  assert.deepEqual([back.body.decline.days, back.body.decline.set, back.body.import.max], [90, null, 7]);
  const board = await contextBoard(db, B, { canEdit: true, canSet: true, userId: JACK, now: NOW });
  assert.deepEqual([board.body.can_set, board.body.decline.days, board.body.decline.pending, board.body.import.text_max, board.body.import.rows_max], [true, 90, false, 40000, 200]);
});

test('the import reads its reply as a stream: text deltas joined across any chunk boundary, the stop reason and both token counts kept; an error event, a cut stream and a plain JSON reply each read as what they are', async () => {
  const sse = events => events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
  const whole = sse([
    { type: 'message_start', message: { id: 'm1', model: 'claude-sonnet-4-6', usage: { input_tokens: 9000, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'ping' },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '{"rows":[{"kind":"about","text":"Caf\u00e9 ' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'benefit \u2014 free"}]}' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 11500 } },
    { type: 'message_stop' },
  ]);
  const bytes = new TextEncoder().encode(whole);
  const response = (body, { size = 7, type = 'text/event-stream', ok = true } = {}) => ({ ok, headers: { get: () => type }, json: async () => JSON.parse(new TextDecoder().decode(body)),
    body: (async function* () { for (let i = 0; i < body.length; i += size) yield body.slice(i, i + size); })() });
  for (const size of [1, 7, 4096]) {
    const d = await readMessageStream(response(bytes, { size }));
    assert.deepEqual([d.content, d.stop_reason, d.usage, d.model], [[{ type: 'text', text: '{"rows":[{"kind":"about","text":"Café benefit — free"}]}' }], 'end_turn', { input_tokens: 9000, output_tokens: 11500 }, 'claude-sonnet-4-6'], `chunks of ${size}`);
  }
  const failed = await readMessageStream(response(new TextEncoder().encode(sse([{ type: 'message_start', message: { usage: { input_tokens: 5 } } }, { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }]))));
  assert.deepEqual([failed.type, failed.error.message], ['error', 'Overloaded']);
  const cut = await readMessageStream(response(bytes.slice(0, bytes.length - 120)));
  assert.equal(cut.type, 'error');
  const plain = await readMessageStream(response(new TextEncoder().encode(JSON.stringify({ type: 'error', error: { message: 'invalid x-api-key' } })), { type: 'application/json', ok: false }));
  assert.equal(plain.error.message, 'invalid x-api-key');
});

// company-context-v1 follow-up (Dec 1 live findings) - fixtures only.
test('F-2: after an import the reply lists the source lines no returned row covers - a heading is not a line, a split or reworded line is covered, an address never comes back', async () => {
  const text = ['ABOUT', 'HomeLover is a housing benefit that employers offer to their people for free.', '', 'Proof points:', 'A search of 2,600+ down payment assistance programs; closing credits from the realtor and lender network.', `Internal use only: the founder reads replies at founder${at}homelover.test before any pilot starts.`, 'Example: a 400-person hotel group launched in a day.', '# Voice', 'Lead with free.'].join('\n');
  const rows = [{ kind: 'about', text: 'HomeLover is a housing benefit employers offer their people for free' }, { kind: 'proof_point', text: 'A search of 2,600+ down payment assistance programs' }, { kind: 'proof_point', text: 'Closing credits from the realtor and lender network' }, { kind: 'voice', text: 'Lead with free.' }];
  assert.deepEqual(linesNotImported(text.replace(`founder${at}homelover.test`, '[address]'), rows), [{ n: 6, text: 'Internal use only: the founder reads replies at [address] before any pilot starts.' }, { n: 7, text: 'Example: a 400-person hotel group launched in a day.' }]);
  assert.deepEqual(linesNotImported(text, []).map(l => l.n), [2, 5, 6, 7, 9], 'nothing returned: every fact line, no heading');
  assert.deepEqual(linesNotImported('', rows), []);
  const db = fakeSupabase(seed());
  importDeps.call = async args => { db.db.business_anthropic_usage.push({ id: randomUUID(), business_id: B, call_type: args.callType, created_at: new Date(NOW).toISOString() }); return { stop_reason: 'end_turn', usage: { input_tokens: 500, output_tokens: 200 }, content: [{ type: 'text', text: JSON.stringify({ rows: rows.map(r => ({ ...r, segment: 'all', confidence: 'stated' })) }) }] }; };
  const r = await importContext(db, { businessId: B, userId: JACK, body: { text }, now: NOW });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.proposed.length, r.body.not_imported.map(l => l.n)], [4, [6, 7]]);
  assert.ok(!JSON.stringify(r.body.not_imported).includes(at), 'the line comes back as the model saw it: no address');
});

test('F-4: one ask source - an active ask row sets the minutes (its own number, or none), a retired or proposed one does not; with no ask row the setting is read', async () => {
  const set = { compose_rules: { ask_minutes: 25 } };
  const ctx = async (context, rules) => (await composeContext(fakeSupabase(seed(context)), { businessId: B, userId: CYRUS, userName: 'Cyrus Y', type: 'target', id: HOTEL, rules: mergeRules(rules) })).rules;
  assert.deepEqual([(await ctx([], set.compose_rules)).ask_minutes, (await ctx([], set.compose_rules)).ask], [25, null], 'no ask row: the setting');
  assert.deepEqual([(await ctx([row('ask', 'a 20-minute intro call')], set.compose_rules)).ask_minutes], [20], 'the typed ask row wins over the setting');
  assert.equal((await ctx([row('ask', 'who owns benefits?')], set.compose_rules)).ask_minutes, null, 'an ask with no minutes: none, never the setting or a default');
  assert.equal((await ctx([row('ask', 'a 20-minute intro call', 'all', { status: 'proposed' }), row('ask', 'a 40-minute call', 'all', { status: 'retired' })], set.compose_rules)).ask_minutes, 25);
  const db = fakeSupabase(seed([row('ask', 'a 20-minute intro call')], { sales_settings: [{ business_id: B, compose_prompt: null, compose_rules: set.compose_rules, context_import_cap: 2, buyer_titles: [], score_weights: null, saved_views: [] }] }));
  const calls = [];
  const call = async args => { calls.push(args); return { stop_reason: 'end_turn', usage: { input_tokens: 900, output_tokens: 200 }, content: [{ type: 'text', text: JSON.stringify({ subject: 'Quick idea', body: 'Hi,\n\nGot 20 minutes next week? [Tue 10am]\n\nCyrus', why_this_company: 'w', claims: [] }) }] }; };
  const r = await composeEmail(db, { businessId: B, userId: CYRUS, userName: 'Cyrus Y', type: 'target', id: HOTEL, now: NOW, call });
  assert.ok(calls[0].system.includes('THE ASK: a 20-minute intro call') && calls[0].system.includes('except the 20-minute ask') && !calls[0].system.includes('25-minute'));
  assert.deepEqual(r.body.lint.issues, []);
  const old = await lintPasted(db, { businessId: B, userName: 'Cyrus Y', type: 'target', id: HOTEL, body: { subject: 's', body: 'Hi,\n\nGot 25 minutes? [Tue 10am]\n\nCyrus' }, now: NOW });
  assert.deepEqual(old.body.lint.issues.map(i => i.rule), ['number_unverified'], 'the setting no longer rides beside the ask row');
});

test("owners-and-verticals Stage 2: the segments are the workspace's own verticals - one the owner added is offered and filed to, an archived one keeps its rows and takes no new one", async () => {
  const db = fakeSupabase(seed([row('angle', 'gyms churn staff', 'fitness')]));
  assert.equal((await listContext(db, B)).body.segments.length, 19, 'first read: the default set is copied in');
  await db.from('sales_verticals').insert({ business_id: B, key: 'logistics', label: 'Logistics', short_code: 'LOG', code_source: 'prospector', kind: 'employer', rules_json: {}, sort: 16 });
  await db.from('sales_verticals').update({ archived_at: '2026-12-20T00:00:00Z' }).eq('key', 'fitness');
  const { forgetVerticals } = await import('./verticals.js');
  forgetVerticals(db, B);
  const board = (await listContext(db, B)).body;
  assert.deepEqual([board.segments.some(s => s.id === 'logistics' && s.word === 'Logistics'), board.segments.some(s => s.id === 'fitness'), board.segments.length], [true, false, 19]);
  assert.equal(board.rows[0].segment_word, 'archived: Fitness', 'the row on file keeps its segment and says so');
  const plan = await planContext(db, { businessId: B, body: { op: 'add', kind: 'angle', text: 'drivers move often', segment: 'logistics' } });
  assert.equal(plan.status, 200);
  assert.match(plan.body.says, /Add angle · Logistics: /);
  assert.equal((await actContext(db, { businessId: B, userId: JACK, body: plan.body.confirm, now: NOW })).status, 201);
  assert.match((await planContext(db, { businessId: B, body: { op: 'add', kind: 'angle', text: 'gyms hire young', segment: 'fitness' } })).body.error, /segment must be one of .*logistics/);
  assert.match(contextFor(db.db.sales_company_context, { kind: 'employer', vertical: 'logistics' }, contextSegments(await (await import('./verticals.js')).loadVerticals(db, B))).footer, /^our lines: Logistics first, then Employers, then All/);
  const filed = await fileProposals(db, { businessId: B, userId: JACK, items: [{ kind: 'about', text: 'We ship to depots', segment: 'logistics' }, { kind: 'about', text: 'Gyms love us', segment: 'fitness' }], source: 'import', origin: 'import', now: NOW });
  assert.deepEqual(filed.proposed.map(r => r.segment), ['logistics', 'all'], 'a proposal to an archived vertical is filed to all');
  assert.match(importSystem(board.segments.map(s => s.id)), /segment: one of all \| employer \| partner \|.*logistics/);
  assert.doesNotMatch(importSystem(board.segments.map(s => s.id)), /fitness/);
});
