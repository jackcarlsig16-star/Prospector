// node --test api/sales/companyContext.test.mjs  (react-scripts' Jest only runs src/)
// company-context-v1 Stage 1: the segment a record reads, the C lines a draft is handed, the lint on a draft that
// cites one, the sender's voice and its footer line, the plan -> act -> event -> undo writes, the import (a fixture
// call) and its cap, the call-note proposals, Scout's intent and verb, the Brief's angle line. In-memory Supabase,
// invented companies. 0 network, 0 Claude, 0 Apollo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { segmentOf, segmentOfRecord, segmentsFor, contextFor, contextMarkdown, voiceSummary, composeContext, listContext, planContext, actContext, undoContextEvent, fileProposals, callContextItems, proposeFromCall, readFields, CONTEXT_SEGMENTS, VOICE_WORDS_MAX } from './companyContext.js';
import { importContext, importUse, importDeps, contextBoard, IMPORT_CAP_DEFAULT, IMPORT_CALL_TYPE } from './companyContextRoutes.js';
import { lintDraft, mergeRules, refsOf } from './composeLint.js';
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
  assert.equal(CONTEXT_SEGMENTS.length, 17);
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
  assert.deepEqual([calls.length, calls[0].callType, calls[0].max_tokens, calls[0].thinking], [1, IMPORT_CALL_TYPE, 4000, false]);
  assert.ok(!calls[0].messages[0].content.includes(at) && !calls[0].messages[0].content.includes('555'), 'the model never sees an address or phone');
  assert.deepEqual([r.body.proposed.map(p => [p.kind, p.segment, p.status, p.source]), r.body.skipped, r.body.import], [[['proof_point', 'all', 'proposed', 'import'], ['angle', 'all', 'proposed', 'import']], { invalid: 1, pii: 1, duplicate: 1 }, { used: 1, max: 2 }]);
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
  assert.deepEqual([board.body.counts, board.body.import, board.body.can_edit, board.body.segments.length], [{ active: 1, proposed: 1, retired: 1 }, { used: 2, max: 2 }, true, 17]);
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
  assert.deepEqual((await proposeFromCall(db, { businessId: B, userId: JACK, noteId: randomUUID(), raw, now: NOW })).skipped, { invalid: 0, pii: 0, duplicate: 3 });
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
