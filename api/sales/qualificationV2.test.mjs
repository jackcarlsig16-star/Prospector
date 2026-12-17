// node --test api/sales/qualificationV2.test.mjs  (react-scripts' Jest only runs src/)
// qualification-score-v2 Stage 2 - the title-based grader: the spec's twelve cases from the Dec 14 hand run, the fit
// gate, the window, the config merge, and the book (the qual_* columns, the tier history, v1 selectable).
// Invented people; real company names only where the spec names the case. 0 network, 0 Claude, 0 Apollo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { grade, mergeConfigV2, roleClassStamp, CONFIG_V2 } from './qualificationV2.js';
import { qualifyBook, loadQualItems, versionOf, reasonCode } from './qualificationRun.js';
import { qualSummary } from './qualification.js';
import { fakeSupabase } from './testing/fakeSupabase.mjs';

const AS_OF = '2026-12-14';
const co = (over = {}) => ({ name: 'Harbor Lane Foods', domain: 'harborlane.example', kind: 'employer', hq_country: 'United States', place_known: true, employees: 2400, size_band: null, active_weeks: 1, as_of: AS_OF, ...over });
const seen = (title, over = {}) => ({ title, last_seen: '2026-12-01', archived_at: null, ...over });
const EMPLOYEE = seen('Software Engineer');

test('the spec cases, verbatim from the hand run', () => {
  const cloudflare = grade(co({ name: 'Cloudflare', employees: 5200, active_weeks: 5 }), [seen('Global Total Rewards Expert'), EMPLOYEE]);
  assert.deepEqual([cloudflare.tier, cloudflare.score_v2, cloudflare.fit_pts, cloudflare.intent_level], ['A', 7, 3, 'INFLUENCER_SEEN']);
  assert.deepEqual(cloudflare.points, { fit: 3, weeks: 2, people: 1, role: 1 });
  assert.deepEqual(cloudflare.influencer_titles, ['Global Total Rewards Expert']);

  const ilitch = grade(co({ name: 'Ilitch Sports + Entertainment', employees: 690, active_weeks: 1 }), [seen('Human Resources Director')]);
  assert.deepEqual([ilitch.tier, ilitch.score_v2, ilitch.fit_pts, ilitch.intent_level], ['A', 4, 1, 'BUYER_SEEN']);

  const littleGreek = grade(co({ name: 'Little Greek Fresh Grill', employees: 350, active_weeks: 1 }), [seen('Owner')]);
  assert.deepEqual([littleGreek.tier, littleGreek.score_v2, littleGreek.buyer_titles], ['A', 3, ['Owner']]);

  const typed = [seen('Chief Operating Officer', { last_seen: '2026-12-14', source: 'typed' }), seen('Chief Financial Officer', { last_seen: '2026-12-14', source: 'typed' })];
  const woodland = grade(co({ name: 'Woodland Gourmet', employees: 350, active_weeks: 3 }), typed);
  assert.deepEqual([woodland.tier, woodland.intent_level, woodland.buyer_titles.length], ['A', 'BUYER_SEEN', 2]);
  assert.equal(grade(co({ name: 'Woodland Gourmet', employees: 350, active_weeks: 3 }), []).tier, 'B', 'without the typed history it is not A');

  const apple = grade(co({ name: 'Apple', employees: 167000, active_weeks: 5 }), [EMPLOYEE, EMPLOYEE, EMPLOYEE]);
  assert.deepEqual([apple.tier, apple.score_v2, apple.intent_level, apple.buyer_titles], ['B', 6, 'REPEAT', []]);

  const toshiba = grade(co({ name: 'Toshiba Global Commerce Solutions', employees: 6800, active_weeks: 5 }), []);
  assert.deepEqual([toshiba.tier, toshiba.score_v2], ['B', 5]);

  const prudential = grade(co({ name: 'Prudential Financial', employees: 37000, active_weeks: 1 }), [seen('Chief Financial Officer')]);
  assert.deepEqual([prudential.tier, prudential.intent_level, prudential.influencer_titles, prudential.buyer_titles], ['B', 'INFLUENCER_SEEN', ['Chief Financial Officer'], []]);

  const duke = grade(co({ name: 'Duke University', employees: 49000, active_weeks: 2 }), [seen('Professor of Finance'), EMPLOYEE]);
  assert.deepEqual([duke.tier, duke.intent_level, duke.influencer_titles], ['B', 'REPEAT', []], 'a professor is NOT_INTENT: no influencer, so two weeks do not make A');

  const kaiser = grade(co({ name: 'Kaiser Permanente', employees: 230000, active_weeks: 1 }), [seen('Registered Nurse')]);
  assert.deepEqual([kaiser.tier, kaiser.score_v2, kaiser.intent_level], ['C', 3, 'ONE_WEEK']);

  const hilton = grade(co({ name: 'Hilton', employees: 182000, active_weeks: 9 }), [seen('Front Desk Agent')]);
  assert.deepEqual([hilton.flags.review, hilton.tier, hilton.buyer_titles], [true, 'C', []]);
  assert.match(hilton.track_reason, /^Always-on review: 9 active weeks/);

  const metlife = grade(co({ name: 'MetLife', domain: 'metlife.com', employees: 46000, active_weeks: 7 }), [seen('VP and Associate General Counsel')]);
  assert.deepEqual([metlife.flags.partner_track, metlife.tier, metlife.gate_reason, metlife.track_reason], [true, 'NQ', 'partner_kind', 'Partner track']);

  // Affirm's record is a lending-shaped name with a partner-shaped industry; the override keeps it an employer.
  const affirm = grade(co({ name: 'Affirm Lending', domain: 'affirm.com', kind: 'partner', employees: 2400, active_weeks: 2 }), []);
  assert.deepEqual([affirm.flags.partner_track, affirm.tier, affirm.gate_reason], [false, 'C', null]);
  assert.match(affirm.override_note, /^Employer by override \(affirm\)/);
  assert.equal(grade(co({ name: 'Affirm Lending', domain: 'affirm-loans.example', kind: 'partner' }), []).flags.partner_track, true, 'without the override it is partner track');
});

test('the fit gate: country, then partner, then size; no headcount = cannot place, never "under 20"', () => {
  assert.deepEqual([grade(co({ hq_country: 'Canada', kind: 'partner' })).gate_reason, grade(co({ hq_country: 'Canada' })).track_reason], ['non_us', 'Non-US']);
  assert.equal(grade(co({ employees: 19 })).track_reason, 'Under 20 staff');
  assert.equal(grade(co({ employees: 20 })).tier, 'C');
  for (const d of ['aflac.com', 'ajg.com', 'wtw.com', 'hubinternational.com', 'cbiz.com']) assert.equal(grade(co({ domain: d })).flags.partner_track, true, d);
  assert.equal(grade(co({ name: 'Gallagher', domain: null, company_key: 'gallagher' })).flags.partner_track, true, 'a bare name on the list');
  assert.equal(grade(co({ domain: 'aonix.example' })).flags.partner_track, false, 'the first label is matched whole');
  const usNoSize = grade(co({ employees: null, size_band: null }), [seen('Chief People Officer')]);
  assert.deepEqual([usNoSize.tier, usNoSize.cannot_place, usNoSize.gate_reason, usNoSize.track_reason], ['NQ', true, 'size_unknown', 'Cannot place: headcount unknown']);
  assert.deepEqual(usNoSize.buyer_titles, ['Chief People Officer'], 'the buyer is still on the grade');
  const nothing = grade(co({ employees: null, size_band: null, hq_country: null, place_known: false }));
  assert.deepEqual([nothing.cannot_place, nothing.track_reason], [true, 'Cannot place: HQ country and headcount unknown']);
  const band = grade(co({ employees: null, size_band: '10k_plus', hq_country: null, active_weeks: 3 }), [seen('Chief Financial Officer')]);
  assert.deepEqual([band.tier, band.fit_pts, band.influencer_titles.length], ['A', 3, 1], 'a 500+ band = US, large: the CFO is an influencer, 3 weeks make A');
  assert.equal(grade(co({ employees: null, size_band: '500_10k' })).fit_pts, 1);
  assert.match(grade(co({ domain: 'ey.com' })).override_note, /^Review before outreach \(ey\)/);
  assert.equal(grade(co({ domain: 'ey.com' })).flags.review, false, 'a note, not the always-on flag');
  const upside = grade(co({ owner_team: 'both', active_weeks: 9 }), [seen('Benefits Manager')]);
  assert.deepEqual([upside.tier, upside.gate_reason, upside.track_reason, upside.flags.review], ['NQ', 'upside', 'Upside-owned or joint', false]);
  assert.equal(grade(co({ owner_team: 'upside', hq_country: 'Canada' })).gate_reason, 'non_us', 'country is asked first');
  const long = grade(co({ active_weeks: 3 }), Array.from({ length: 6 }, (_, i) => seen(`Senior Director of Total Rewards and Benefits @ Region ${i}`)));
  assert.equal(long.track_reason.length <= 200 && !long.track_reason.includes('@'), true);
});

test('size-aware roles, the intent ladder, the score steps, the 90-day window', () => {
  assert.equal(grade(co({ employees: 499 }), [seen('CEO')]).intent_level, 'BUYER_SEEN');
  assert.equal(grade(co({ employees: 500 }), [seen('CEO')]).intent_level, 'INFLUENCER_SEEN');
  assert.equal(grade(co({ employees: 500, active_weeks: 2 }), [seen('CEO')]).tier, 'A');
  assert.equal(grade(co({ employees: 499 }), [seen('Vice President of Operations')]).intent_level, 'ONE_WEEK', 'president never matches inside vice president');
  assert.deepEqual([1, 2, 3, 6].map(w => grade(co({ active_weeks: w })).intent_level), ['ONE_WEEK', 'CAME_BACK', 'REPEAT', 'REPEAT']);
  assert.deepEqual([1, 2, 3, 6].map(w => grade(co({ active_weeks: w })).tier), ['C', 'C', 'B', 'C']);
  assert.equal(grade(co({ active_weeks: 6 })).flags.review, true);
  assert.equal(grade(co({ active_weeks: 6 }), [seen('Benefits Manager')]).flags.review, false, 'a buyer seen = not always-on');
  assert.equal(grade(co({ active_weeks: 1 }), [EMPLOYEE, EMPLOYEE]).intent_level, 'REPEAT');
  assert.deepEqual([19, 499, 500, 999, 1000, 4999, 5000].map(n => grade(co({ employees: n })).fit_pts), [0, 0, 1, 1, 2, 2, 3]);
  const top = grade(co({ employees: 9000, active_weeks: 4 }), [seen('Chief People Officer'), EMPLOYEE]);
  assert.deepEqual([top.fit_pts, top.intent_pts, top.score_v2], [3, 6, 9]);
  const old = seen('Chief People Officer', { last_seen: '2026-09-14' });
  assert.equal(grade(co(), [old]).intent_level, 'ONE_WEEK', '91 days before as_of: outside the window');
  assert.equal(grade(co(), [seen('Chief People Officer', { last_seen: '2026-09-15' })]).intent_level, 'BUYER_SEEN', '90 days: inside');
  assert.equal(grade(co(), [seen('Chief People Officer', { archived_at: '2026-12-10T00:00:00Z' })]).people, 0, 'an archived person is not counted');
});

test('config: the code default, merged under qualification_rules.v2; v1 gate lists feed the partner rules; the class stamp does not move', () => {
  assert.equal(mergeConfigV2(null), CONFIG_V2);
  const merged = mergeConfigV2({ gate: { excluded_name_words: ['harbor'] }, v2: { fit_gate: { min_employees: 50 }, tracks: { review_weeks: 4 } } });
  assert.deepEqual([merged.fit_gate.min_employees, merged.fit_gate.hq_country, merged.tracks.review_weeks, merged.tracks.a_influencer_weeks, merged.version], [50, 'United States', 4, 2, 'v2']);
  assert.equal(grade(co({ employees: 40 }), [], merged).gate_reason, 'partner_kind', "the row's own name word");
  assert.equal(grade(co({ name: 'Quarry Works', employees: 40 }), [], merged).track_reason, 'Under 20 staff');
  assert.equal(grade(co({ name: 'Quarry Works', active_weeks: 4 }), [], merged).flags.review, true);
  assert.equal(roleClassStamp(merged), roleClassStamp(CONFIG_V2));
  assert.deepEqual([versionOf(null), versionOf({ qualification_version: 'v1' }), versionOf({ qualification_version: 'v9' })], ['v2', 'v1', 'v2']);
});

const NOW = Date.parse('2026-12-14T20:00:00Z');
const B = 'b1';
const visit = (key, name, weeks, over = {}) => ({ company_key: key, company_name: name, pulled_on: '2026-12-14', hq_country: 'United States', size_band: null, domain: `${key}.example`, naics_codes: [], weekly: weeks.map(w => ({ week_start: w, count: 2 })), ...over });
const W = ['2026-10-16', '2026-10-23', '2026-10-30', '2026-11-06', '2026-11-13', '2026-11-20', '2026-11-27', '2026-12-04', '2026-12-11'];
const record = (id, name, key, employees) => ({ type: 'target', id, name, kind: 'employer', vertical: null, industry: null, owner_team: null, employees, people: [], visit: { company_key: key } });
const BOOK = {
  inputs: [record('t1', 'Harbor Lane Foods', 'harborlane', 690), record('t2', 'Quarry Works', 'quarry', 182000), record('t3', 'Tide Mutual', 'metlife', 46000)],
  visits: [visit('harborlane', 'Harbor Lane Foods', W.slice(8)), visit('quarry', 'Quarry Works', W), visit('metlife', 'Tide Mutual', W.slice(2), { domain: 'metlife.com' }), visit('nosize', 'Pine Row', W.slice(6))],
  history: [{ company_key: 'harborlane', title: 'Human Resources Director', last_seen: '2026-12-12', archived_at: null }],
};

test('the book under v2: the columns, the items, the summary; reason is words in the column and a code for the readers', async () => {
  const book = qualifyBook({ ...BOOK, settings: null, now: NOW });
  assert.equal(book.version, 'v2');
  const harbor = book.columns(BOOK.inputs[0]);
  assert.deepEqual([harbor.qual_tier, harbor.qual_points, harbor.qual_always_on], ['A', 4, false]);
  assert.match(harbor.qual_reason, /^Sales-ready: buyer seen \(Human Resources Director\) · 1 active week · identified people: 1$/);
  assert.deepEqual([harbor.qual_parts.version, harbor.qual_parts.gate_reason, harbor.qual_parts.why, harbor.qual_parts.repeat.weeks, harbor.qual_parts.people.count, harbor.qual_parts.size.employees],
    ['v2', null, harbor.qual_reason, 1, 1, 690]);
  assert.deepEqual(harbor.qual_parts.decider, { points: 3, titles: ['Human Resources Director'] });
  const quarry = book.columns(BOOK.inputs[1]);
  assert.deepEqual([quarry.qual_tier, quarry.qual_points, quarry.qual_always_on, quarry.qual_parts.flags.review], ['C', 5, true, true]);
  const tide = book.columns(BOOK.inputs[2]);
  assert.deepEqual([tide.qual_tier, tide.qual_reason, tide.qual_parts.gate_reason, tide.qual_parts.flags.partner_track], ['NQ', 'Partner track', 'partner_kind', true]);
  const items = Object.fromEntries(book.items.map(i => [i.key, i]));
  assert.deepEqual([items.nosize.tier, items.nosize.reason, items.nosize.parts.cannot_place, items.nosize.employees], ['NQ', 'size_unknown', true, null]);
  assert.deepEqual([book.summary.tiers.A.companies, book.summary.tiers.B.companies, book.summary.tiers.C.companies, book.summary.tiers.NQ.companies, book.summary.nq_reasons.partner_kind, book.summary.nq_reasons.size_unknown, book.summary.always_on], [1, 0, 1, 2, 1, 1, 1]);
  assert.deepEqual(book.summary.qualified, { companies: 1, lives: 690, known: 1 }, 'A + B leaves the review-flagged company out');

  const db = fakeSupabase({});
  await book.writeSiblings(db, B);
  db.db.sales_company_scores = BOOK.inputs.map(i => ({ business_id: B, company_type: i.type, company_id: i.id, components: { meta: { name: i.name } }, duplicate_of: null, ...book.columns(i) }));
  const read = Object.fromEntries((await loadQualItems(db, B)).map(i => [i.key, i]));
  assert.deepEqual([read.metlife.reason, read.harborlane.reason, read.nosize.reason], ['partner_kind', null, 'size_unknown'], 'the readers get the code');
  assert.deepEqual(qualSummary(Object.values(read)).tiers, book.summary.tiers);
  assert.equal(reasonCode({ why: 'x' }, 'under_500'), 'under_500', 'a v1 row keeps its column');
});

test('the tier history: every company on the first run of a day, then only the ones that moved', async () => {
  const db = fakeSupabase({});
  const first = await qualifyBook({ ...BOOK, settings: null, now: NOW }).writeRuns(db, B);
  assert.deepEqual(first, { written: 4, unchanged: 0 });
  const rows = db.db.sales_qualification_runs;
  const harbor = rows.find(r => r.company_key === 'harborlane');
  assert.deepEqual([harbor.version, harbor.tier, harbor.score_v2, harbor.intent_level, harbor.flags, harbor.run_at], ['v2', 'A', 4, 'BUYER_SEEN', { review: false, partner_track: false }, new Date(NOW).toISOString()]);
  assert.equal(harbor.reasons.length, 1);
  assert.deepEqual(await qualifyBook({ ...BOOK, settings: null, now: NOW + 60e3 }).writeRuns(db, B), { written: 0, unchanged: 4 });
  const moved = { ...BOOK, history: [...BOOK.history, { company_key: 'quarry', title: 'Chief People Officer', last_seen: '2026-12-14', archived_at: null }] };
  assert.deepEqual(await qualifyBook({ ...moved, settings: null, now: NOW + 120e3 }).writeRuns(db, B), { written: 1, unchanged: 3 });
  assert.deepEqual(db.db.sales_qualification_runs.filter(r => r.company_key === 'quarry').map(r => r.tier), ['C', 'A']);
  assert.deepEqual(await qualifyBook({ ...moved, settings: null, now: NOW + 864e5 }).writeRuns(db, B), { written: 4, unchanged: 0 }, 'the next day: every company again');
  assert.equal(db.db.sales_qualification_runs.length, 9);
});

test('v1 stays selectable: by the settings row or by the argument; the people history is not read', () => {
  const v1 = qualifyBook({ ...BOOK, settings: { qualification_version: 'v1' }, now: NOW });
  const asked = qualifyBook({ ...BOOK, settings: null, version: 'v1', now: NOW });
  assert.equal(v1.version, 'v1');
  const cols = v1.columns(BOOK.inputs[0]);
  assert.deepEqual([cols.qual_tier, cols.qual_reason, cols.qual_parts.version, cols.qual_parts.decider.titles], ['C', null, undefined, []], 'a 690-staff, one-week company with no stored decider is 2 points under v1: C, not the A v2 gives its HR director');
  assert.deepEqual(asked.columns(BOOK.inputs[0]), cols);
  assert.notEqual(v1.columns(BOOK.inputs[2]).qual_reason, 'partner_kind', 'the partner domain list is v2 only');
  const run = v1.items.find(i => i.key === 'metlife').run;
  assert.deepEqual([run.score_v2, run.intent_level, run.flags.partner_track], [null, null, false]);
});
