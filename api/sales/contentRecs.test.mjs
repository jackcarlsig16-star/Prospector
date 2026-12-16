import test from 'node:test';
import assert from 'node:assert/strict';
import { contentRecommendations, CONTENT_RULES } from './contentRecs.js';

// owners-and-verticals-v1 V6 (option b: C1 + C2) - rules over invented rows; no model, nothing stored.
const camp = (id, name, vertical, over = {}) => ({ id, name, vertical, vertical_word: vertical, status: 'live', verdict: 'keep_testing', family: null, version: null, metrics: { people: 120, replies: { n: 1 }, meetings: { n: 0 }, partial: false }, shape: { steps: 4, days_between_steps: 3 }, ...over });
const ctx = (kind, segment, text = 'x', status = 'active') => ({ kind, segment, text, status });
const LEADS = [{ key: 'hospitality', label: 'Hospitality' }, { key: 'retail', label: 'Retail' }, { key: 'tech', label: 'Tech' }];
const KINDS = { hospitality: 'employer', retail: 'employer', tech: 'employer' };
const FACTS = [{ vertical: 'hospitality', word: 'Hospitality', companies: 40, approached: 12, untouched: 28 }];

test('C1: a led vertical with a live or draft campaign and nothing of its own in the context; one stored proof point, angle or objection silences it; a retired or proposed row does not; no campaign, no row', () => {
  const campaigns = [camp('a', 'Hotels v1', 'hospitality'), camp('p', 'Old retail', 'retail', { status: 'done' })], drafts = [{ id: 'd', name: 'Hotels draft', vertical: 'hospitality', status: 'draft' }, { id: 'e', name: 'Tech draft', vertical: 'tech', status: 'draft' }];
  const rows = contentRecommendations({ leads: LEADS, campaigns, drafts, context: [ctx('proof_point', 'all'), ctx('objection', 'employer'), ctx('angle', 'hospitality', 'x', 'retired'), ctx('proof_point', 'hospitality', 'x', 'proposed'), ctx('about', 'hospitality'), ctx('angle', 'tech')], facts: FACTS, kinds: KINDS });
  assert.deepEqual(rows.map(r => [r.rule, r.key, r.suggestion, r.segment]), [['C1', 'C1:hospitality', 'Write the Hospitality context (0 proof points stored)', 'hospitality']]);
  assert.equal(rows[0].why, 'Hospitality has 1 live campaign and 1 draft, and no proof point, angle or objection is filed to Hospitality.');
  assert.deepEqual(rows[0].sources, { campaigns: ['Hotels v1', 'Hotels draft'], context: { proof_point: 0, angle: 0, objection: 0 } });
  assert.match(rows[0].brief, /Campaigns that would read it: “Hotels v1” \(live\) · “Hotels draft” \(draft\)/);
  assert.match(rows[0].brief, /40 companies · 12 approached · 28 not yet approached/);
  assert.match(rows[0].brief, /from the rows filed wider: 1 proof point · 0 angles · 1 objection/);
  assert.deepEqual(contentRecommendations({ leads: [], campaigns, drafts }), [], 'a vertical he only supports is not his to write');
});

test('C2: a campaign of mine that reads Stop or rewrite - one row per family (its newest stopped version), the brief carries the family\'s best version\'s shape and the objections its drafts are handed', () => {
  const v1 = camp('v1', 'HOS-PUSH-COLD-v1 | CY | Hotels', 'hospitality', { family: 'HOS-PUSH-COLD', version: 1, verdict: 'scale', metrics: { people: 200, replies: { n: 9 }, meetings: { n: 0 }, partial: false }, shape: { steps: 5, days_between_steps: 4 }, angle: 'retention' });
  const v2 = camp('v2', 'HOS-PUSH-COLD-v2 | CY | Hotels', 'hospitality', { family: 'HOS-PUSH-COLD', version: 2, verdict: 'stop_or_rewrite', metrics: { people: 310, replies: { n: 0 }, meetings: { n: 0 }, partial: false } });
  const v3 = camp('v3', 'HOS-PUSH-COLD-v3 | CY | Hotels', 'hospitality', { family: 'HOS-PUSH-COLD', version: 3, verdict: 'stop_or_rewrite', metrics: { people: 150, replies: { n: 1 }, meetings: { n: 0 }, partial: true } });
  const loose = camp('l', 'Gyms autumn', 'fitness', { verdict: 'stop_or_rewrite', kind: 'employer' });
  const other = camp('o', 'Not mine', 'retail', { verdict: 'stop_or_rewrite' });
  const context = [ctx('objection', 'hospitality', 'We already have a perks vendor'), ctx('objection', 'all', 'No budget this year'), ctx('objection', 'partner', 'Not for partners'), ctx('objection', 'employer', 'Old one', 'retired')];
  const rows = contentRecommendations({ campaigns: [v1, v2, v3, loose, other], mine: [v1, v2, v3, loose], context, facts: FACTS, kinds: KINDS });
  assert.deepEqual(rows.map(r => [r.rule, r.key, r.suggestion, r.campaign_id, r.sources]), [
    ['C2', 'C2:HOS-PUSH-COLD', 'Rewrite brief: HOS-PUSH-COLD', 'v3', { campaign: v3.name, best: v1.name, objections: 2 }],
    ['C2', 'C2:l', 'Rewrite brief: Gyms autumn', 'l', { campaign: 'Gyms autumn', best: 'Gyms autumn', objections: 1 }]]);
  assert.equal(rows[0].why, `“${v3.name}” reads Stop or rewrite: 1 reply from 150 people on held rows.`);
  assert.match(rows[0].brief, /The family’s best version to start from - “HOS-PUSH-COLD-v1 \| CY \| Hotels”: 5 steps · 4 days between steps · angle: retention · 9 replies from 200 people emailed/);
  assert.match(rows[0].brief, /- We already have a perks vendor\n- No budget this year\n/);
  assert.doesNotMatch(rows[0].brief, /Not for partners|Old one/);
  assert.match(rows[1].brief, /Its shape today - “Gyms autumn”: 4 steps · 3 days between steps/);
  assert.deepEqual(CONTENT_RULES, ['C1', 'C2']);
});
