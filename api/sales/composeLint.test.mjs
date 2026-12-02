// node --test api/sales/composeLint.test.mjs  (react-scripts' Jest only runs src/)
// intent-score-v1 S7 - the hard rules on a draft: a claim that does not trace to a Brief line, a number not in the
// Brief or the proof points, a banned phrase, pricing, an em / en dash, a wrong sign-off, length, an address.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lintDraft, mergeRules, DEFAULT_COMPOSE_RULES, RESEARCH_MARK, stripRefs, usageNotes, askMinutesOf } from './composeLint.js';
import { composeSystem, parseDraft } from './composeRoutes.js';

const REFS = [{ ref: 'B1', text: 'Quarry Labs · target · stage researching · 800 employees' }, { ref: 'B2', text: 'Visited 6 times in 7 d · pages /pricing' }, { ref: 'B3', text: 'Why HomeLover: Big relocation program' }];
const GOOD = { subject: 'Quick idea for your relocation program', body: 'Hi there,\n\nSaw a few visits from Quarry Labs to our site this week, so I looked you up - the relocation program stood out.\n\nHomeLover gives relocating employees a home-search concierge, which tends to land well with a program like yours.\n\nWorth 15 minutes next week? [Tue 10am] [Thu 2pm]\n\nJack', claims: [{ claim: 'visits this week', brief_ref: 'B2' }, { claim: 'relocation program', brief_ref: 'B3' }] };
const rules = m => lintDraft({ ...GOOD, refs: REFS, signOff: 'Jack', ...m }).issues.map(i => i.rule);

test('a clean draft passes every rule', () => {
  const r = lintDraft({ ...GOOD, refs: REFS, signOff: 'Jack' });
  assert.deepEqual([r.ok, r.issues], [true, []]);
  assert.ok(r.words > 20 && r.words < 150);
});

test('a claim that does not trace to a Brief line fails (missing ref, unknown ref); a claim may cite several lines, all of which must exist', () => {
  assert.deepEqual(rules({ claims: [{ claim: 'they raised a round', brief_ref: 'B9' }] }), ['claim_unmatched']);
  assert.deepEqual(rules({ claims: [{ claim: 'they raised a round' }] }), ['claim_unmatched']);
  assert.deepEqual(rules({ claims: [{ claim: 'visits + relocation', brief_ref: 'B2, B3' }] }), [], 'two real refs in one string (the model does this)');
  assert.deepEqual(rules({ claims: [{ claim: 'visits + relocation', brief_ref: ['b2', 'B3'] }] }), [], 'an array, case-insensitive');
  const r = lintDraft({ ...GOOD, refs: REFS, signOff: 'Jack', claims: [{ claim: 'x', brief_ref: 'B2, B9' }] });
  assert.match(r.issues[0].detail, /B9 is not in the Brief/);
});

test('a number not in the Brief or the proof points fails; the ask minutes and Brief numbers are fine; proof points allow their numbers', () => {
  assert.deepEqual(rules({ body: GOOD.body.replace('a few visits', '12 visits') }), ['number_unverified']);
  assert.deepEqual(rules({ body: GOOD.body.replace('a few visits', '6 visits') }), []);
  assert.deepEqual(rules({ body: GOOD.body.replace('a few visits', '40% of employees relocate and we saw 6 visits') }), ['number_unverified']);
  assert.deepEqual(rules({ body: GOOD.body.replace('a few visits', '40% of employees relocate and we saw 6 visits'), rules: mergeRules({ proof_points: ['40% of relocating employees use the concierge'] }) }), []);
});

test('a dash (em or en) fails; a hyphen is fine', () => {
  assert.deepEqual(rules({ body: GOOD.body.replace(' - the', ' — the') }), ['dash']);
  assert.deepEqual(rules({ subject: 'Quick idea – relocation' }), ['dash']);
  assert.deepEqual(rules({}), []);
});

test('pricing fails: a dollar amount, "per employee", the word pricing', () => {
  assert.deepEqual(rules({ body: GOOD.body.replace('Worth 15 minutes', 'It is $5 per employee. Worth 15 minutes') }), ['number_unverified', 'pricing']);
  assert.deepEqual(rules({ body: GOOD.body.replace('Worth 15 minutes', 'Happy to share pricing. Worth 15 minutes') }), ['pricing']);
});

test('a banned phrase fails, case-insensitively; the rules row can replace the list', () => {
  assert.deepEqual(rules({ body: GOOD.body.replace('tends to land well', 'is Best In Class') }), ['banned_claim']);
  assert.deepEqual(rules({ body: GOOD.body.replace('tends to land well', 'is best in class'), rules: mergeRules({ banned_claims: ['synergy'] }) }), []);
  assert.deepEqual(rules({ body: GOOD.body.replace('tends to land well', 'brings synergy'), rules: mergeRules({ banned_claims: ['synergy'] }) }), ['banned_claim']);
});

test('the last line must be the first name alone; no sign-off rule without a name', () => {
  assert.deepEqual(rules({ body: GOOD.body.replace(/Jack$/, 'Best,\nJack Carlson') }), ['sign_off']);
  assert.deepEqual(rules({ body: GOOD.body.replace(/Jack$/, 'Jack,') }), []);
  assert.deepEqual(rules({ body: GOOD.body.replace(/Jack$/, 'Cheers'), signOff: null }), []);
});

test('length over the cap fails; a custom cap applies', () => {
  const long = { body: `${'word '.repeat(160)}\nJack` };
  assert.deepEqual(rules(long), ['length']);
  assert.deepEqual(rules({ ...long, rules: mergeRules({ max_words: 200 }) }), []);
  assert.deepEqual(rules({ rules: mergeRules({ max_words: 10 }) }), ['length']);
});

test('an email address or phone number in the draft fails; a missing subject or body fails', () => {
  assert.deepEqual(rules({ body: GOOD.body.replace('Hi there,', 'Hi there, reach me at jack@homelover.example') }), ['address']);
  assert.deepEqual(rules({ body: GOOD.body.replace('Hi there,', 'Hi there, call 312-555-0100') }), ['number_unverified', 'number_unverified', 'number_unverified', 'address']);
  assert.deepEqual(rules({ subject: '' }), ['subject_missing']);
  assert.deepEqual(rules({ body: '' }), ['body_missing', 'sign_off']);
});

test('mergeRules: defaults for NULL and bad values, overrides for good ones', () => {
  assert.deepEqual(mergeRules(null), DEFAULT_COMPOSE_RULES);
  assert.deepEqual(mergeRules({ max_words: -5, ask_minutes: 'x', proof_points: 'no', banned_claims: null }), DEFAULT_COMPOSE_RULES);
  assert.equal(mergeRules({ max_words: 120 }).max_words, 120);
});

test('composeSystem carries the hard rules and the sign-off; parseDraft reads the JSON block and scrubs an address', () => {
  const sys = composeSystem({ prompt: 'VOICE', rules: DEFAULT_COMPOSE_RULES, signOff: 'Jack' });
  assert.ok(sys.startsWith('VOICE') && sys.includes('"Jack"') && sys.includes('No pricing') && sys.includes('brief_ref'));
  // the ask's minutes are written as a number, never as the template's own placeholder
  assert.ok(sys.includes('(none - use no numbers except the 15-minute ask)') && !sys.includes('${'));
  assert.ok(composeSystem({ prompt: 'p', rules: { ...DEFAULT_COMPOSE_RULES, ask_minutes: 20 }, signOff: 'Jack' }).includes('except the 20-minute ask'));
  const d = parseDraft('Here you go:\n{"subject":"Hi","body":"Line one\\nJack","why_this_company":"visits","claims":[{"claim":"visits","brief_ref":"B2"},{"bad":1}]}');
  assert.deepEqual([d.subject, d.body, d.why, d.claims.length, d.claims[1].brief_ref], ['Hi', 'Line one\nJack', 'visits', 2, null]);
  assert.ok(!parseDraft('{"subject":"mail me@x.example","body":"ok"}').subject.includes('@'));
  assert.throws(() => parseDraft('no json here'), e => e.status === 502);
});

// FIX claude-pack-dossier P3 - units: a visits count is page loads, never people; a research line's number is context.
test('P3: "97 visits" passes, "97 employees" / "97 Flowserve employees" / "97 people" fail; the distinct-visitors number may count people; a research-only number is refused', () => {
  const refs = [
    { ref: 'B1', kind: 'company', text: 'Flowserve · target · stage researching · 16,000 employees' },
    { ref: 'B2', kind: 'visit', text: 'visits (page loads) in 7 d: 97 · pages /employers, /pricing · last Nov 20' },
    { ref: 'B3', kind: 'visit', text: 'distinct visitors in 7 d: 12' },
    { ref: 'B4', kind: 'research', text: `Summary: Flowserve relocates staff across 50 countries ${RESEARCH_MARK}` },
  ];
  const run = body => lintDraft({ subject: 's', body: `${body}\n\nAna`, refs, signOff: 'Ana' }).issues.map(i => i.rule);
  assert.deepEqual(run('Your team made 97 visits to our site this week.'), []);
  assert.deepEqual(run('97 Flowserve employees checked out HomeLover this week.'), ['visits_as_people']);
  assert.deepEqual(run('We saw 97 people from your team.'), ['visits_as_people']);
  assert.deepEqual(run('97 of your staff looked.'), ['visits_as_people']);
  assert.deepEqual(run('We counted 97 visits by your staff.'), [], 'the number is paired with visits');
  assert.deepEqual(run('12 people from Flowserve visited, 97 visits in all.'), []);
  assert.deepEqual(run('With 16,000 employees, housing matters.'), []);
  assert.deepEqual(run('We help you relocate across 50 countries.'), ['research_number']);
  const same = [{ ref: 'B1', text: 'visits (page loads) in 7 d: 12' }, { ref: 'B2', text: 'distinct visitors in 7 d: 12' }];
  assert.deepEqual(lintDraft({ subject: 's', body: '12 people visited.\n\nAna', refs: same, signOff: 'Ana' }).issues, [], 'the same number on both lines is a people count too');
  assert.match(composeSystem({ prompt: 'p', rules: DEFAULT_COMPOSE_RULES, signOff: 'Ana' }), /counts visits, never people[\s\S]*use no number from it/);
});

// company-context-v1 follow-up (Dec 1 live findings) - fixture replies, no model call.
test('F-1: refs never in the body - the renderer strips "(C…)" from the subject and the body, a placeholder stays; a ref left in a pasted draft is ref_in_body, and its digits are not a number finding', () => {
  const reply = JSON.stringify({ subject: 'A benefit for Solidcore (C1)', body: 'Hi Dana,\n\nHomeLover is free for the company and its people (C1). 40 employers already offer it (C3, C13) and coaches rent near the studio [B2].\n\nWorth 15 minutes? [Tue 10am] [Thu 2pm]\n\nJack', why_this_company: 'w', claims: [{ claim: 'free', brief_ref: 'C1' }, { claim: '40 employers', brief_ref: 'C3, C13' }] });
  const d = parseDraft(reply);
  assert.equal(d.subject, 'A benefit for Solidcore');
  assert.equal(d.body, 'Hi Dana,\n\nHomeLover is free for the company and its people. 40 employers already offer it and coaches rent near the studio.\n\nWorth 15 minutes? [Tue 10am] [Thu 2pm]\n\nJack');
  assert.deepEqual(d.claims.map(c => c.brief_ref), ['C1', 'C3, C13'], 'the claims list keeps its refs');
  assert.equal(stripRefs('See (Ref: B3 & C2) and (see below) and (C4x)'), 'See and (see below) and (C4x)');
  const own = [{ ref: 'C1', kind: 'about', text: 'HomeLover is free for the company and its people' }, { ref: 'C3', kind: 'proof_point', text: '40 employers offer HomeLover today' }, { ref: 'C13', kind: 'proof_point', text: 'Live in a day' }];
  const lint = body => lintDraft({ subject: 'Quick idea', body: `${body}\n\nWorth 15 minutes? [Tue 10am]\n\nJack`, claims: [{ claim: '40 employers', brief_ref: 'C3' }], refs: REFS, own, rules: { ...mergeRules(null), proof_points: ['40 employers offer HomeLover today'] }, signOff: 'Jack' }).issues;
  assert.deepEqual(lint('40 employers already offer it.'), []);
  const flagged = lint('40 employers already offer it (C3, C13). Per C1 it is free.');
  assert.deepEqual(flagged.map(i => i.rule), ['ref_in_body'], 'its own class: 13 and 1 are not number_unverified');
  assert.match(flagged[0].detail, /^C3, C13, C1 are written in the draft/);
  assert.deepEqual(lint('Vitamin C9 and (C77) sit in the draft.').map(i => i.rule), ['ref_in_body', 'number_unverified'], 'a bracketed ref is flagged whatever it names; C9 names no line, so its 9 is a number');
  assert.ok(composeSystem({ prompt: 'p', rules: DEFAULT_COMPOSE_RULES, signOff: 'Jack' }).includes('Refs go in "claims" only'));
});

test('F-3: a cited row that says \'Say "X"\' or "Always say X" requires X in the draft - usage_note_missed; an uncited row, a "never say" and prose that merely holds "say" ask for nothing', () => {
  assert.deepEqual(usageNotes('The median homeowner\'s net worth is about 38 times a renter\'s. (Federal Reserve) Say "roughly 40x" in prose.'), [['roughly 40x']]);
  assert.deepEqual(usageNotes('In prose say "free" or "zero cost" rather than "$0." Always say partners, not resellers.'), [['free', 'zero cost'], ['partners']]);
  assert.deepEqual(usageNotes('Never say "cheap". Do not say "matched". The tools say honestly whether now is the time; if not, they say wait.'), []);
  const own = [{ ref: 'C1', kind: 'proof_point', text: 'The median homeowner\'s net worth is about 38 times a renter\'s. Say "roughly 40x" in prose.' }, { ref: 'C2', kind: 'about', text: 'Free for the company. Say "free" or "zero cost" rather than "$0."' }];
  const lint = (body, refs) => lintDraft({ subject: 'Quick idea', body: `${body}\n\nWorth 15 minutes? [Tue 10am]\n\nJack`, claims: refs.map(r => ({ claim: 'x', brief_ref: r })), refs: REFS, own, rules: { ...mergeRules(null), proof_points: [own[0].text] }, signOff: 'Jack' }).issues;
  assert.deepEqual(lint('Homeowners hold roughly 40x the net worth of renters.', ['C1']), []);
  const missed = lint('Homeowners hold 38 times the net worth of renters.', ['C1']);
  assert.deepEqual(missed.map(i => [i.rule, i.detail]), [['usage_note_missed', 'C1 says to say "roughly 40x" - the draft does not']]);
  assert.deepEqual(lint('Homeowners hold 38 times the net worth of renters.', []), [], 'not cited, not required');
  assert.deepEqual(lint('It is Zero Cost to you.', ['C2']), [], 'either phrase, any case');
  assert.deepEqual(lint('It costs you nothing.', ['C1, C2']).map(i => i.detail), ['C1 says to say "roughly 40x" - the draft does not', 'C2 says to say "free" or "zero cost" - the draft does not']);
});

test('F-4: the minutes an ask row names; with none set the number rule names THE ASK and the lint knows no minutes', () => {
  assert.deepEqual([askMinutesOf('a 20-minute intro call'), askMinutesOf('"worth a 10-minute look?", "could we grab 20 minutes next week?"'), askMinutesOf('30 min'), askMinutesOf('who owns benefits?'), askMinutesOf(null)], [20, 10, 30, null, null]);
  const none = { ...DEFAULT_COMPOSE_RULES, ask: 'who owns benefits?', ask_minutes: null };
  assert.ok(composeSystem({ prompt: 'p', rules: none, signOff: 'Jack' }).includes('(none - use no numbers except the ones THE ASK names)'));
  assert.deepEqual(rules({ rules: none }), ['number_unverified'], 'the 15 of the old constant is no longer known');
  assert.deepEqual(rules({ rules: { ...none, ask: 'a 15-minute call', ask_minutes: 15 } }), []);
});
