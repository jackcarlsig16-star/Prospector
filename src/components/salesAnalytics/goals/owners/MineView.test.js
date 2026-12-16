import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import MineView from './MineView';
import { goalsApi, OPEN_PIPELINE_RECORD } from '../goalsApi';
import { ToastHost } from '../../../../ui/overlay/Toast';

jest.mock('../goalsApi', () => ({ goalsApi: { mine: jest.fn(), planRecommendation: jest.fn() }, TODOS_CHANGED: 'prospector:todos-changed', OPEN_PIPELINE_RECORD: 'prospector:open-pipeline-record' }));

// owners-and-verticals-v1 Stage 2 - the hub over an invented GET goals/mine: the one filled header card, campaigns by
// family with the campaign-tracking verdict words, the suggestions with "Plan it" and "Draft a brief", the queue's two
// amber flags, visiting companies in the glossary's words with the footnote, the pipeline strip, hygiene; the owner's
// member switch; Content's two rules; the phone's seven rows. Invented rows, 0 network.
const ver = (version, measure, verdict, verdict_word) => ({ id: `c${version}`, name: `HOS-PUSH-COLD-v${version} | CY | Hotels`, version, verdict, verdict_word, measure, partial: false, status: 'live' });
const hub = (over = {}) => ({
  today: '2026-12-11', member: { user_id: 'u2', name: 'Cyrus', role: 'member' }, viewing_as_owner: true, can_switch: true, members: [{ user_id: 'u1', name: 'Jack' }, { user_id: 'u2', name: 'Cyrus' }],
  verticals: [{ key: 'hospitality', label: 'Hospitality', role: 'lead' }, { key: 'retail', label: 'Retail', role: 'support' }], responsibilities: [{ key: 'outbound', label: 'Outbound', role: 'lead' }],
  header: { meetings: { n: 2, goal: null, note: '' }, opportunities: { n: 3, note: '' }, signed: { n: 1, note: '' }, lives: { n: 1200, unknown: 0, note: '' } },
  campaigns: { total: 4, measure: 'replies per 100 people emailed', outlook: { name: 'Outlook · Cyrus', companies: 5 }, rows: [
    { key: 'HOS-PUSH-COLD', family: 'HOS-PUSH-COLD', vertical_word: 'Hospitality', engine_word: 'Outbound', versions: [ver(1, '1.2 per 100', 'keep_testing', 'Keep testing'), ver(2, '3.4 per 100', 'scale', 'Scale')], verdict: 'scale', verdict_word: 'Scale' },
    { key: 'RET-LEAD-COLD', family: 'RET-LEAD-COLD', vertical_word: 'Retail', engine_word: 'Outbound', versions: [{ ...ver(1, '4 of 107 held', 'stop_or_rewrite', 'Stop or rewrite'), partial: true }], verdict: 'stop_or_rewrite', verdict_word: 'Stop or rewrite' },
    { key: 'x9', family: null, name: 'Hotel GMs autumn', code: null, vertical_word: 'Hospitality', engine_word: 'Outbound', versions: [{ ...ver(null, 'no one emailed yet', 'too_small', 'Too small'), version: null }], verdict: 'too_small', verdict_word: 'Too small' },
  ] },
  next: [{ rule: 'R4', rule_word: 'An approached vertical gone quiet', vertical: 'hospitality', vertical_word: 'Hospitality', suggestion: 'Go back to Hospitality', why: 'Because 12 companies in Hospitality have been approached.', brief: 'THE BRIEF', serves: null, campaign_id: null, plannable: true },
    { rule: 'R3', rule_word: 'The best campaign shape so far', vertical: null, vertical_word: null, suggestion: 'No campaign shape to repeat yet', why: 'Too few to rely on.', brief: 'B2', serves: null, campaign_id: null, plannable: false }],
  content: [{ rule: 'C1', key: 'C1:hospitality', vertical: 'hospitality', vertical_word: 'Hospitality', segment: 'hospitality', suggestion: 'Write the Hospitality context (0 proof points stored)', why: 'Hospitality has 1 live campaign, and no proof point, angle or objection is filed to Hospitality.', brief: 'C1 BRIEF' },
    { rule: 'C2', key: 'C2:RET-LEAD-COLD', vertical: 'retail', vertical_word: 'Retail', segment: 'retail', campaign_id: 'c1', suggestion: 'Rewrite brief: RET-LEAD-COLD', why: '“RET-LEAD-COLD-v1” reads Stop or rewrite: 4 replies from 107 people on held rows.', brief: 'C2 BRIEF' }],
  queue: { n: 9, flagged: 2, rows: [
    { key: 't1', text: 'Draft the first email', company: { type: 'target', id: '11111111-1111-4111-8111-111111111111', name: 'Quarry Hotels' }, vertical_word: 'Hospitality', kind_word: 'target', flags: [] },
    { key: 't2', text: null, company: { type: 'employer', id: '22222222-2222-4222-8222-222222222222', name: 'Harbor Inns' }, vertical_word: 'Hospitality', kind_word: 'employer', flags: ['touched by Jack 4 d ago', '3 people here this week'] }] },
  visiting: { n: 2, untouched: 1, window_days: 7, footnote: 'Page views since Oct 16. Identified people are the ones on our Apollo visitor list (last added Nov 13); Apollo may know more.', rows: [
    { key: 'employer:h1', type: 'employer', id: 'h1', name: 'Hilton', vertical_word: 'Hospitality', state: 'in a campaign', untouched: false, page_views: 15, active_weeks: 5, identified: 0 },
    { key: 'target:m1', type: 'target', id: 'm1', name: 'Marlow Resorts', vertical_word: 'Hospitality', state: 'untouched', untouched: true, page_views: 1, active_weeks: 0, identified: 2 }] },
  pipeline: { total: 7, stages: [['target', 'Target', 2], ['contacted', 'Contacted', 4], ['responded', 'Responded', 0], ['meeting', 'Meeting', 1], ['proposal_pilot', 'Proposal/Pilot', 0], ['verbal', 'Verbal', 0], ['contract', 'Contract', 0], ['launched', 'Launched', 0]].map(([id, word, n]) => ({ id, word, n })) },
  hygiene: [{ id: 'no_code', label: 'Sequences with no code', n: 1, note: 'of 4 sequences', rows: [{ name: 'Hotel GMs autumn', note: null }], more: 0 }, { id: 'two_owners', label: 'Touched by two owners inside 30 days', n: 0, note: null, rows: [], more: 0 }],
  rules: { other_owner_days: 30, people_per_week: 3 }, ...over,
});
const lookup = id => ({ color: id === 'u2' ? '#C97626' : '#6F8CF0' });
const panel = id => document.querySelector(`[data-mine-panel="${id}"]`);
const mount = (props = {}) => { const onNav = jest.fn(); render(<><MineView businessId="b1" lookup={lookup} canEdit onNav={onNav} {...props} /><ToastHost /></>); return { onNav }; };
beforeEach(() => { goalsApi.mine.mockResolvedValue(hub()); goalsApi.planRecommendation.mockResolvedValue({ todo: { text: 'Plan a campaign: Go back to Hospitality' }, serves: null }); });
afterEach(() => jest.clearAllMocks());

test('the page: titled by the member\'s name, one read, the header the one filled card - chips with Lead / Support tags and four figures; seven panels in two columns, Content between Next and Hygiene', async () => {
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Cyrus' });
  expect(goalsApi.mine).toHaveBeenCalledTimes(1);
  expect(goalsApi.mine).toHaveBeenCalledWith('b1', null);
  expect(screen.getByText('Home › Mine · viewing as owner')).toBeTruthy();
  expect(document.querySelectorAll('[data-k2="card"]')).toHaveLength(1);
  const head = document.querySelector('[data-mine-header]');
  expect(head).toHaveTextContent('HospitalityLead');
  expect(head).toHaveTextContent('RetailSupport');
  expect(head).toHaveTextContent('OutboundLead');
  expect([...head.querySelectorAll('.ov-stat')].map(n => n.textContent)).toEqual(['Meetings this week2no goal per member yet', 'Active opportunities3owner Cyrus', 'Signed1this year', 'Lives1,200signed headcount']);
  expect([...document.querySelectorAll('[data-mine-panel]')].map(n => n.dataset.minePanel)).toEqual(['campaigns', 'next', 'content', 'hygiene', 'queue', 'visiting', 'pipeline']);
  expect(document.querySelector('.k2-ai')).toBeNull();
});

test('campaigns by family: versions side by side on the same measure, the verdict in the campaign-tracking words (green Scale, red Stop or rewrite, neutral otherwise), a partial one "n of n held", Outlook as one computed row', async () => {
  const { onNav } = mount();
  await screen.findByRole('heading', { level: 1, name: 'Cyrus' });
  const rows = [...panel('campaigns').querySelectorAll('[data-mine-campaign]')];
  expect(rows.map(r => r.dataset.mineCampaign)).toEqual(['HOS-PUSH-COLD', 'RET-LEAD-COLD', 'x9']);
  expect(rows[0]).toHaveTextContent('HOS-PUSH-COLD Hospitality · outboundv1 · 1.2 per 100v2 · 3.4 per 100Scale');
  expect(rows[1]).toHaveTextContent('v1 · 4 of 107 held—Stop or rewrite');
  expect(rows[2]).toHaveTextContent('Hotel GMs autumn Hospitality · outbound · no code');
  const pill = r => r.querySelector('.k2-pill');
  expect([pill(rows[0]).style.color, pill(rows[1]).style.color, pill(rows[2]).textContent]).toEqual(['rgb(61, 214, 140)', 'rgb(255, 120, 120)', 'Too small']);
  expect(pill(rows[0]).dataset.k2Shape).toBe('round');
  const outlook = panel('campaigns').querySelector('[data-mine-outlook]');
  expect(outlook).toHaveTextContent('Outlook · Cyrus touches in no campaign5 companies');
  fireEvent.click(within(outlook).getByRole('button', { name: 'Open ▸' }));
  expect(onNav).toHaveBeenCalledWith('pipeline', 'campaigns');
});

test('next: each suggestion with its why; "Plan it" asks the server for one to-do, "Draft a brief" copies the text and runs nothing; a row with nothing to plan has no Plan it', async () => {
  const writeText = jest.fn().mockResolvedValue();
  Object.assign(navigator, { clipboard: { writeText } });
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Cyrus' });
  expect(panel('next')).toHaveTextContent('Next for Cyrus');
  expect(panel('next')).toHaveTextContent('why: Because 12 companies in Hospitality have been approached.');
  expect(within(panel('next')).getAllByRole('button', { name: /^Plan it/ })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Draft a brief: Go back to Hospitality' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('THE BRIEF'));
  fireEvent.click(screen.getByRole('button', { name: 'Plan it: Go back to Hospitality' }));
  await waitFor(() => expect(goalsApi.planRecommendation).toHaveBeenCalledWith('b1', { rule: 'R4', vertical: 'hospitality', campaign_id: null }));
  await waitFor(() => expect(document.querySelector('[data-ui-toast]')).toHaveTextContent('Added to Today'));
});

test('the queue\'s two rules are amber flags on a row, never a block; a visiting row reads page views, identified people and active weeks, "untouched" in amber, with the footnote; Open goes to the company', async () => {
  const opened = jest.fn();
  window.addEventListener(OPEN_PIPELINE_RECORD, e => opened(e.detail.key));
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Cyrus' });
  const q = [...panel('queue').querySelectorAll('[data-mine-queue]')];
  expect(q[0].querySelector('.ov-gap')).toBeNull();
  expect(q[1].querySelector('.ov-gap')).toHaveTextContent('touched by Jack 4 d ago · 3 people here this week');
  expect(within(q[1]).getByRole('button', { name: 'Open Harbor Inns' })).toBeEnabled();
  expect(panel('queue')).toHaveTextContent('and 7 more');
  fireEvent.click(within(q[0]).getByRole('button', { name: 'Open Quarry Hotels' }));
  expect(opened).toHaveBeenCalledWith('target-11111111-1111-4111-8111-111111111111');
  const v = [...panel('visiting').querySelectorAll('[data-mine-visiting]')];
  expect(v[0]).toHaveTextContent('Hilton Hospitality15 page views · identified people: 0 · active 5 weeksin a campaign');
  expect(v[1]).toHaveTextContent('1 page view · identified people: 2untouched');
  expect(v[1].querySelector('.ov-gap')).toHaveTextContent('untouched');
  expect(panel('visiting')).not.toHaveTextContent(/\bvisits\b/);
  expect(panel('visiting').querySelector('[data-mine-footnote]')).toHaveTextContent('on our Apollo visitor list');
});

test('content: each rule\'s row with its why; "Draft a brief" copies the row\'s own text, "Open context" goes to Settings › Company context; nothing to dismiss, nothing asked of a model; with no row it says no rule fires', async () => {
  const writeText = jest.fn().mockResolvedValue();
  Object.assign(navigator, { clipboard: { writeText } });
  const { onNav } = mount();
  await screen.findByRole('heading', { level: 1, name: 'Cyrus' });
  const rows = [...panel('content').querySelectorAll('[data-mine-content]')];
  expect(panel('content')).toHaveTextContent('Content for Cyrus');
  expect(rows.map(r => r.dataset.mineContent)).toEqual(['C1', 'C2']);
  expect(rows[0]).toHaveTextContent('Write the Hospitality context (0 proof points stored)why: Hospitality has 1 live campaign');
  expect(within(rows[1]).getAllByRole('button').map(b => b.textContent)).toEqual(['Draft a brief ▸', 'Open context ▸']);
  await act(async () => { fireEvent.click(within(rows[1]).getByRole('button', { name: 'Draft a brief: Rewrite brief: RET-LEAD-COLD' })); });
  expect(writeText).toHaveBeenCalledWith('C2 BRIEF');
  fireEvent.click(within(rows[0]).getByRole('button', { name: 'Open the company context: Hospitality' }));
  expect(onNav).toHaveBeenCalledWith('settings', 'company-context');
});

test('content with no row: one line, no button', async () => {
  goalsApi.mine.mockResolvedValue(hub({ content: [] }));
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Cyrus' });
  expect(panel('content')).toHaveTextContent('No content rule fires on today’s rows.');
  expect(within(panel('content')).queryByRole('button')).toBeNull();
});

test('pipeline is eight stage counts in one strip, each a button; hygiene rows open their list; the owner\'s chips go to Owners', async () => {
  const { onNav } = mount();
  await screen.findByRole('heading', { level: 1, name: 'Cyrus' });
  const stages = [...panel('pipeline').querySelectorAll('.ov-stage')];
  expect(stages.map(s => s.textContent)).toEqual(['Target2', 'Contacted4', 'Responded0', 'Meeting1', 'Proposal/Pilot0', 'Verbal0', 'Contract0', 'Launched0']);
  fireEvent.click(stages[1]);
  expect(onNav).toHaveBeenCalledWith('pipeline', 'companies');
  expect(window.location.search).toBe('?owner=cyrus&stage=contacted');
  const h = panel('hygiene').querySelector('[data-hygiene="no_code"]');
  fireEvent.click(within(h).getByRole('button', { name: 'Open the list: Sequences with no code' }));
  expect(h).toHaveTextContent('Hotel GMs autumn');
  expect(within(panel('hygiene').querySelector('[data-hygiene="two_owners"]')).getByRole('button')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Hospitality, lead. Open Settings › Owners' }));
  expect(onNav).toHaveBeenCalledWith('settings', 'owners');
});

test('the owner switches member and the hub is read again for that member; a member has no switch and read-only chips', async () => {
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Cyrus' });
  fireEvent.click(screen.getByRole('button', { name: 'Whose hub: Cyrus' }));
  fireEvent.click(within(screen.getByRole('listbox', { name: 'Whose hub' })).getByRole('option', { name: 'Jack' }));
  await waitFor(() => expect(goalsApi.mine).toHaveBeenLastCalledWith('b1', 'u1'));
});
test('a member: their own hub, no switch, chips that are not buttons, and a viewer gets no Plan it', async () => {
  goalsApi.mine.mockResolvedValue(hub({ viewing_as_owner: false, can_switch: false, members: [] }));
  mount({ canEdit: false });
  await screen.findByRole('heading', { level: 1, name: 'Cyrus' });
  expect(screen.getByText('Home › Mine')).toBeTruthy();
  expect(document.querySelector('[data-mine-switch]')).toBeNull();
  expect(document.querySelector('[data-mine-header] button')).toBeNull();
  expect(screen.queryByRole('button', { name: /^Plan it/ })).toBeNull();
  expect(within(panel('next')).getAllByRole('button', { name: /^Draft a brief/ })).toHaveLength(2);
});

test('phone: the header card, then seven rows of 56 px in the order he works - each opens its list as a full sheet; the switch is 44 px', async () => {
  mount({ compact: true });
  await screen.findByRole('heading', { level: 1, name: 'Cyrus' });
  expect(document.querySelector('[data-mine-panel]')).toBeNull();
  expect([...document.querySelectorAll('[data-mine-row]')].map(n => n.dataset.mineRow)).toEqual(['queue', 'campaigns', 'next', 'content', 'visiting', 'pipeline', 'hygiene']);
  expect(document.querySelector('[data-mine-row="queue"]')).toHaveTextContent('Today’s queue 92 flagged: another owner, or 3 people this week');
  expect(document.querySelector('[data-mine-row="campaigns"]')).toHaveTextContent('Campaigns 4HOS-PUSH-COLD · Scale');
  expect(document.querySelector('[data-mine-switch]').style.height).toBe('44px');
  fireEvent.click(document.querySelector('[data-mine-row="visiting"]'));
  const sheet = screen.getByRole('dialog', { name: 'Visiting companies' });
  expect(sheet.dataset.modalShape).toBe('sheet');
  expect(sheet).toHaveTextContent('Hilton');
  expect(sheet).toHaveTextContent('identified people: 0');
});

test('someone who is not a member (the platform owner) is asked to pick a member', async () => {
  goalsApi.mine.mockResolvedValue({ member: null, can_switch: true, members: [{ user_id: 'u1', name: 'Jack' }] });
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Mine' });
  expect(screen.getByRole('button', { name: 'Whose hub: pick a member' })).toBeTruthy();
});
