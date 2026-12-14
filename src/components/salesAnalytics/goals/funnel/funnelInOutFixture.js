// funnel-in-out-v1 - a body in GET goals/funnel-in-out's shape for the tests. Invented companies and figures.
const MEASURED = 'measured', MODEL = 'model · from the plan file';
const L = (companies, lives, headcount_unknown = 0) => ({ companies, lives, headcount_unknown });
const stage = (key, label, tag, lives, companies, rate_in, over = {}) => ({ key, label, sub: `${label} sub`, tag, lives, companies, a_week: lives / 7, a_year: (lives / 7) * 52, pace: null, rate_in, ...over });
export const funnelInOutBody = (over = {}) => ({
  today: '2026-12-10', window: { key: '7w', from: '2026-10-19', to: '2026-12-06', weeks: 7, closed: true }, who: null, week_start: '2026-12-07',
  target_row: { label: 'Ramp', week_start: '2026-12-07', quarter: 'Dec 2026' }, tags: { measured: MEASURED, model: MODEL },
  members: [{ id: 'u1', name: 'Jack' }],
  boxes: {
    emails: { n: 1400, from: '2026-10-19', to: '2026-12-06', this_week: { n: 40, cap: 300 }, next_target: { from: '2027-01-18', value: 600 }, target_now: 300, per_meeting: 700 },
    visiting: { n: 40, from: '2026-10-19', to: '2026-12-06', added_views: 25, first_seen_only: 15, qualified: L(12, 240000, 2), high_intent: L(5, 120000), fresh: { companies: 28, a_week: 4 }, tiers_as_of: '2026-12-09' },
    meet: { of: 40, buckets: [{ key: 'emailed_then_visited', label: 'emailed, then visited', ...L(3, 9000) }, { key: 'visited_then_followed', label: 'visited, then we followed up', ...L(6, 80000) }, { key: 'outlook', label: 'emailed from Outlook', ...L(4, 30000) }, { key: 'not_emailed', label: 'not emailed', ...L(27, 150000, 9) }], email_to_site: { emailed: 300, visited: 11 } },
    meetings: { n: 2, taken_out: 0, to_date: 6, a_week: 2 / 7, apollo: 'Apollo deals not read', last: '2026-11-19', target_now: 2, peak: { value: 14.5, label: 'W14', week_start: '2027-04-05' } },
    deals: { n: 0, lives: 0, headcount_unknown: 0, stalled: 0, undated: 0, stall_days: 30, from_meetings: { n: 0, d: 6 } },
    customers: { n: 1, clients: 1, strategic_partners: 0, covered_lives: 4200, direct: 4200, strategic: 0, headcount_unknown: 0, launched: 0, q1: { value: 255000, label: 'W13', week_start: '2027-03-29' }, year: { value: 2400000, label: 'W52', week_start: '2027-12-27' }, registered: { actual_text: 'no read yet', plan_to_date: 0 } },
  },
  rates: [
    { key: 'inputs', tag: MEASURED, parts: [{ n: 12, d: 40, rate: 0.3, text: 'of visiting companies qualify' }, { n: 120000, d: 240000, rate: 0.5, text: 'of qualified lives are high intent', lives: true, plan: 0.22 }] },
    { key: 'meet', tag: MODEL, rate: 0.7, text: 'of high-intent lives meet', actual: { n: 1, d: 5, text: 'high-intent companies have had a first meeting' } },
    { key: 'sign', tag: MODEL, rate: 0.25, text: 'of lives in first meetings sign', actual: { n: 1, d: 6, text: 'companies with a first meeting have signed' } },
    { key: 'register', tag: MODEL, rate: 0.05, text: 'of signed lives register', actual: null, actual_text: 'registered users: no read yet' },
  ],
  lives: {
    model_from: 'first_meetings', scale: 'window',
    rows: [
      stage('qualified', 'Qualified employer audience', MEASURED, 240000, 12, { n: 12, d: 40, rate: 0.3, unit: 'visiting companies pass' }),
      stage('high_intent', 'High-intent audience', MEASURED, 120000, 5, { n: 120000, d: 240000, rate: 0.5, unit: 'of qualified lives' }, { active_weeks: { min: 3, ...L(4, 90000) } }),
      stage('first_meetings', 'In first meetings', MODEL, 84000, null, { rate: 0.7, unit: 'meet', weeks: 52 }, { actual: L(2, 30000) }),
      stage('sign', 'Expected to sign', MODEL, 21000, null, { rate: 0.25, unit: 'of lives in first meetings sign', weeks: 52 }, { actual: L(0, 0), typed_tiers: null }),
      stage('registered', 'Registered users', MODEL, 1050, null, { rate: 0.05, unit: 'of signed lives register', weeks: 52 }, { actual: null, actual_text: 'no read yet' }),
    ],
  },
  cautions: {
    direct: { a_year: 156000, goal: 2400000, share: 0.065, strategic_plan: 700000 },
    concentration: { threshold: 100000, lives: 100000, companies: 1, share: 100000 / 120000, largest: { name: 'Northwind', lives: 100000, share: 100000 / 120000 } },
    average: { weeks: 4, from: '2026-11-09', to: '2026-12-06', high_intent: 60000, qualified: 90000 },
  },
  inputs: [
    { key: 'emails_delivered', label: 'Emails delivered', value: 40, target: 300, next_target: { from: '2027-01-18', value: 600 } },
    { key: 'new_employers_reached', label: 'New employers reached', value: 9, target: 100 },
    { key: 'fortune500_reached', label: 'Fortune 500 reached', value: null, text: 'No list yet', target: 25, to_date: null, to_date_target: 78 },
    { key: 'linkedin_tasks', label: 'LinkedIn tasks', value: null, text: 'Not typed', target: 150 },
    { key: 'high_intent_emailed', label: 'High-intent employers emailed', value: 3, of: 5, lives_share: 0.75, window: '7w' },
  ],
  outputs: [
    { key: 'replies', label: 'Replies', value: 1, target: null },
    { key: 'new_qualified_lives', label: 'New qualified lives this week', value: 12000, companies: 2, target: 0 },
    { key: 'new_high_intent_lives', label: 'New high-intent lives this week', value: 8000, companies: 1, target: 0, pace: { weeks: 7, a_week: 17000 } },
    { key: 'first_meetings', label: 'First meetings', value: 0, target: 2 },
    { key: 'lives_signed', label: 'Covered lives signed', value: 0, target: 0 },
  ],
  gaps: {
    since: '2026-10-26', total: 5, email_rows_no_record: 2, visited_untouched_noise: 0,
    counts: { audience_unknown: 1, touch_unknown: 1, visited_untouched: 2, people_no_company: 1 },
    lists: {
      audience_unknown: [{ key: 'target:t1', type: 'target', id: 't1', name: 'Beta Co', first_touch: '2026-11-05', people_emailed: 1, partner: false }],
      touch_unknown: [{ key: 'name:zeta', type: 'name', id: null, name: 'Zeta Corp', first_touch: '2026-11-12', people_emailed: 2 }],
      visited_untouched: [{ company_key: 'delta', name: 'Delta', type: 'employer', id: 'o2', visit_id: 'v5', last_visit: '2026-11-06', visit_weeks: 1, noise: false }, { company_key: 'gamma', name: 'Gamma', type: null, id: null, visit_id: 'v6', last_visit: '2026-11-07', visit_weeks: 2, noise: false }],
      people_no_company: [{ key: 'name:zeta', type: 'name', id: null, name: 'Zeta Corp', first_touch: '2026-11-12', people_emailed: 2 }],
    },
    rules: [{ key: 'cohort', n: 14, text: 'cohort text with no vertical rule · 14' }, { key: 'naics', n: 3, text: 'NAICS sector with no rule · 3' }],
  },
  gap_words: { audience_unknown: 'Audience unknown', touch_unknown: 'Touch unknown', visited_untouched: 'Visited, never touched', people_no_company: 'People without a company' },
  rollup: { approached: 4, audience: { sum: 183000, companies: 3, known: 2, unknown: 1 }, people_emailed: 14 },
  ...over,
});
