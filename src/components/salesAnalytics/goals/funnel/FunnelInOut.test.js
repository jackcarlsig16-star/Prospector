import { render } from '@testing-library/react';
import FunnelInOut from './FunnelInOut';
import { funnelInOutBody } from './funnelInOutFixture';
import { lives, pct, perWeek, shown } from './funnelInOutText';

// funnel-in-out-v1 F2 - the in → out view over a fixture of the route's body: five boxes with the two inputs in one,
// a tag on every rate, the amber rule between the measured and the model stages, solid and hatched bars, the deals
// count amber only at 0, the two lists against the plan row, and the phone stack. Invented figures.
let mockStack = false;
jest.mock('../../../../utils/useMediaQuery', () => () => mockStack);
const view = (over = {}) => render(<FunnelInOut data={funnelInOutBody(over)} />);
const text = sel => document.querySelector(sel).textContent;
const all = sel => [...document.querySelectorAll(sel)];
beforeEach(() => { mockStack = false; });

test('the boxes: emails and visiting companies share one outlined box, then first meetings, deals, customers - each with its count and scope', () => {
  view();
  expect(all('[data-fio-box]').map(b => b.dataset.fioBox)).toEqual(['emails', 'visiting', 'meetings', 'deals', 'customers']);
  expect(all('[data-fio-box] [data-fio-big]').map(b => b.textContent)).toEqual(['1,400', '40', '2', '0', '1']);
  const inputs = document.querySelector('[role="group"][aria-label="Inputs"]');
  expect([...inputs.querySelectorAll('[data-fio-box]')].map(b => b.dataset.fioBox)).toEqual(['emails', 'visiting']);
  expect(text('[data-fio-box="emails"]')).toContain('7 weeks · Oct 19 – Dec 6 · sequences');
  expect(text('[data-fio-box="emails"]')).toContain('From Jan 18600 a week, plan file');
  expect(text('[data-fio-box="visiting"]')).toContain('Qualified12 · 240K lives');
  expect(text('[data-fio-box="visiting"]')).toContain('New a week4 companies, first visit');
  expect(text('[data-fio-box="meetings"]')).toContain('6 to date, last Nov 19 · Apollo deals not read');
  expect(text('[data-fio-box="meetings"]')).toContain('Plan peak14.5 a week · W14');
  expect(text('[data-fio-box="customers"]')).toContain('Q1 target255K covered lives · W13');
  expect(text('[data-fio-box="customers"]')).toContain('Registered users no read yet · plan 0 to date');
});

test('where the two meet: the four buckets with their lives, never the count repeated, and the email → site read beside them', () => {
  view();
  expect(all('[data-fio-bucket]').map(b => b.textContent.replace(/^ · /, ''))).toEqual(['3 emailed, then visited (9K lives)', '6 visited, then we followed up (80K lives)', '4 emailed from Outlook (30K lives)', '27 not emailed (150K lives)']);
  expect(text('[data-fio-meet]')).toContain('email → site: 11 of the 300 companies emailed in the window were on the site in it');
});

test('tags: the measured rate is tagged measured, every model rate is tagged model with where it comes from and its actual beside it', () => {
  view();
  expect(all('[data-fio-rates] [data-fio-rate]').map(r => [r.dataset.fioRate, r.querySelector('[data-tag]').dataset.tag])).toEqual([['inputs', 'measured'], ['meet', 'model · from the plan file'], ['sign', 'model · from the plan file'], ['register', 'model · from the plan file']]);
  expect(text('[data-fio-rate="inputs"]')).toBe('30 % of visiting companies qualify · 50 % of qualified lives are high intentmeasured12 of 40 · 120K of 240K (plan file: 22 %)');
  expect(text('[data-fio-rate="meet"]')).toBe('70 % of high-intent lives meetmodelfrom the plan file · actual: 1 of 5 high-intent companies have had a first meeting');
  expect(text('[data-fio-rate="register"]')).toBe('5 % of signed lives registermodelfrom the plan file · actual: registered users: no read yet');
  expect(document.querySelector('.fio-tag--measured')).toBeTruthy();
  expect(all('.fio-tag--model').length).toBe(3);
});

test('the lives table: five stages, companies beside lives, solid bars above the amber rule and hatched below it, to scale', () => {
  view();
  const rows = all('[data-fio-lives="table"] tbody tr');
  expect(rows.map(r => r.dataset.fioStage || 'rule')).toEqual(['qualified', 'high_intent', 'rule', 'first_meetings', 'sign', 'registered']);
  expect(text('[data-fio-rule]')).toBe('measured above · model below, until real meetings exist');
  expect(all('[data-fio-bar]').map(b => [b.dataset.fioBar, b.style.width])).toEqual([['measured', '100.00%'], ['measured', '50.00%'], ['model', '35.00%'], ['model', '8.75%'], ['model', '0.44%']]);
  expect(text('[data-fio-stage="qualified"]')).toContain('240K 12 cos');
  expect(text('[data-fio-stage="high_intent"]')).toContain('4 active 3+ weeks');
  expect(text('[data-fio-stage="first_meetings"]')).toContain('actual: 30K · 2 cos');
  expect(text('[data-fio-stage="first_meetings"]')).toContain('70 % meet · model');
  expect(all('[data-fio-lives="table"] thead th').map(h => h.textContent)).toEqual(['Stage · in lives', '7 weeks total, to scale', '7 weeks', 'A week', 'A year', '2027 pace', 'Rate in']);
});

test('deals at 0 is amber; with a deal it is the text ink', () => {
  view();
  expect(document.querySelector('[data-fio-box="deals"] [data-fio-big]').className).toContain('fio-gap');
  expect(all('.fio-gap').length).toBe(1);
  const b = funnelInOutBody();
  document.body.innerHTML = '';
  render(<FunnelInOut data={{ ...b, boxes: { ...b.boxes, deals: { ...b.boxes.deals, n: 2 } } }} />);
  expect(document.querySelector('[data-fio-box="deals"] [data-fio-big]').className).not.toContain('fio-gap');
});

test('inputs and outputs: each value against the plan file’s row; a measure with no count says so; the cautions line is computed', () => {
  view();
  expect(all('[data-fio-list="inputs"] [data-fio-line]').map(l => l.textContent)).toEqual([
    'Emails delivered40target 300 a week, 600 from Jan 18', 'New employers reached9target 100 a week', 'Fortune 500 reachedNo list yettarget 25 a week · 78 to date',
    'LinkedIn tasksNot typedtarget 150 a week', 'High-intent employers emailed3 of 575 % of their lives · visiting in the 7 weeks',
  ]);
  expect(all('[data-fio-list="outputs"] [data-fio-line]').map(l => l.textContent)).toEqual([
    'Replies1no target in the plan file', 'New qualified lives this week12K2 cos, new companies only, not repeats · target 0', 'New high-intent lives this week8K1 co · 7-week pace: 17K a week · target 0',
    'First meetings0target 2 a week', 'Covered lives signed0target 0',
  ]);
  expect(text('[data-fio-cautions]')).toContain('83 % of high-intent lives sit at 1 co with 100K+ staff; Northwind alone is 83 %.');
  expect(text('[data-fio-cautions]')).toContain('about 6.5 % of the plan file’s 2.4M; the file puts 700K on strategic deals');
});

test('this week and 2027 pace: the words follow the window; pace scales the bars to the file’s row', () => {
  const b = funnelInOutBody();
  view({ window: { key: 'week', from: '2026-12-07', to: '2026-12-10', weeks: 1, closed: false } });
  expect(text('[data-fio-box="visiting"]')).toContain('This week · Dec 7 – Dec 10');
  expect(text('[data-fio-box="visiting"]')).toContain('New this week');
  document.body.innerHTML = '';
  render(<FunnelInOut data={{ ...b, window: { ...b.window, key: 'pace' }, lives: { ...b.lives, scale: 'pace', rows: b.lives.rows.map((r, i) => ({ ...r, pace: 1000 / (i + 1) })) } }} />);
  expect(all('[data-fio-lives="table"] thead th')[1].textContent).toBe('2027 pace, to scale');
  expect(all('[data-fio-bar]').map(x => x.style.width).slice(0, 2)).toEqual(['100.00%', '50.00%']);
});

test('phone: the boxes stack, the rate and its tag sit on each arrow, the lives table is rows', () => {
  mockStack = true;
  view();
  expect(document.querySelector('[data-fio-layout="stack"]')).toBeTruthy();
  expect(document.querySelector('[data-fio-layout="row"], [data-fio-rates], table')).toBeNull();
  expect(all('[data-fio-layout="stack"] > *').map(e => e.dataset.fioBox || (e.dataset.fioRate ? `rate:${e.dataset.fioRate}` : e.dataset.fioMeet ? 'meet' : 'pair'))).toEqual(['pair', 'meet', 'rate:inputs', 'meetings', 'rate:meet', 'deals', 'rate:sign', 'customers', 'rate:register']);
  expect(all('.fio-step [data-tag]').map(t => t.textContent)).toEqual(['measured', 'model', 'model', 'model']);
  expect(document.querySelector('.fio-rows')).toBeNull();
  expect(all('[data-fio-lives="cards"] li').map(l => l.dataset.fioStage)).toEqual(['qualified', 'high_intent', 'first_meetings', 'sign', 'registered']);
  expect(document.querySelector('li[data-fio-stage="first_meetings"] [data-fio-rule]')).toBeTruthy();
});

test('the number shapes: lives, shares and a-week figures', () => {
  expect([lives(2324318), lives(864078), lives(78650), lives(2880), lives(687), lives(null)]).toEqual(['2.32M', '864K', '79K', '2.9K', '687', '—']);
  expect([pct(0.3758), pct(0.0369), pct(0), pct(null)]).toEqual(['38 %', '3.7 %', '0 %', '—']);
  expect([perWeek(56.28), perWeek(0.4286), perWeek(2), perWeek(null)]).toEqual(['56', '0.4', '2', '—']);
  expect([shown(14.5), shown(1200), shown(null)]).toEqual(['14.5', '1,200', '—']);
});

test('qualification-score-v2 Stage 3: the visiting box carries the review / partner tallies as round pills; with neither, no pill row', () => {
  const body = funnelInOutBody();
  const { unmount } = render(<FunnelInOut data={{ ...body, boxes: { ...body.boxes, visiting: { ...body.boxes.visiting, flags: { review: 6, partner: 29 } } } }} />);
  const box = document.querySelector('[data-fio-box="visiting"]');
  expect(all('[data-fio-box="visiting"] [data-track-flag]').map(p => [p.dataset.trackFlag, p.textContent, p.dataset.k2Shape])).toEqual([['review', 'Review 6', 'round'], ['partner', 'Partner 29', 'round']]);
  expect(box.querySelector('[data-fio-big]').textContent).toBe('40');
  unmount();
  render(<FunnelInOut data={{ ...body, boxes: { ...body.boxes, visiting: { ...body.boxes.visiting, flags: { review: 0, partner: 0 } } } }} />);
  expect(document.querySelector('[data-fio-flags]')).toBeNull();
  view();
  expect(all('[data-fio-flags]')).toHaveLength(0);
});
