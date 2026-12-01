import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import CampaignList from './CampaignList';
import CampaignRecs from './CampaignRecs';
import PlanCampaigns from './PlanCampaigns';
import CampaignsFact from '../CampaignsFact';
import { goalsApi } from '../goalsApi';

// campaign-tracking-v1 Stage 2 - Pipeline › Campaigns on screen: the list prints the server's rows and words (a count
// beside its base; a partial campaign's ruling-3 words, never a rate; the audience as two numbers), the selects narrow
// it, a row opens the drawer (numbers, Steps with senders by name, typed fields with Undo), the suggestions card says
// which rule fired and why and never creates a campaign, the plan band and the company window line read their routes.
// No address is rendered anywhere.
let mockNarrow = false;
jest.mock('../../../../utils/useMediaQuery', () => () => mockNarrow);
jest.mock('../goalsApi', () => ({
  OPEN_PIPELINE_RECORD: 'prospector:open-pipeline-record', TODOS_CHANGED: 'prospector:todos-changed',
  goalsApi: { campaigns: jest.fn(), campaign: jest.fn(), updateCampaign: jest.fn(), undoCampaignEvent: jest.fn(), archiveCampaign: jest.fn(), restoreCampaign: jest.fn(), syncCampaigns: jest.fn(), campaignRecommendations: jest.fn(),
    planRecommendation: jest.fn(), planLines: jest.fn(), companyCampaigns: jest.fn() },
}));

const size = (sum, companies, unknown = 0) => ({ sum, companies, known: companies - unknown, unknown });
const word = (n, base) => (base ? { n, base, note: null } : { n, base: null, note: 'rate not comparable · partial history' });
const camp = (id, name, over = {}) => ({
  id, sequence_id: `seq-${id}`, name, vertical: null, vertical_word: null, vertical_via: null, vertical_typed: false, kind: 'employer', kind_typed: false, owner: { id: 'u-jack', name: 'Jack' }, owner_typed: false, angle: null,
  started_on: '2026-11-04', last_sent_on: '2026-11-19', status: 'live', status_typed: false, goal_id: null, goal: null, note: null, archived_at: null, updated_at: '2026-11-20T00:00:00Z', partial: false,
  metrics: { accounts: 185, people: 285, delivered: 375, clients: { n: 0, of: 185 }, verbal_yes: 0, audience: size(1500, 185, 180), partner_reach: size(0, 0) },
  words: { human_opens: word(44, 'of 376 delivered'), human_clicks: word(2, 'of 376 delivered'), replies: word(0, 'of 285 people'), visited: word(0, 'of 185 companies'), returned: word(0, 'of 185 companies'), meetings: word(0, 'of 185 companies'), partial_base: null, audience: '1,500 employees · 180 unknown' },
  this_week: { week_start: '2026-11-16', delivered: 80, replies: 0 }, shape: { steps: 3, days_between_steps: 8 }, ...over,
});
const FINTECH = camp('c1', 'V2 Fintech - HomeLover 5-Step');
const GYMS = camp('c2', 'HomeLover 5-Step - Fitness Employers / Gyms', { partial: true, started_on: '2026-08-28', owner: { id: 'u-cy', name: 'Cyrus' },
  metrics: { accounts: 39, people: 107, delivered: 782, clients: { n: 0, of: 39 }, verbal_yes: 0, audience: size(16950, 39, 36), partner_reach: size(0, 0) },
  words: { human_opens: word(128), human_clicks: word(3), replies: word(4), visited: word(0), returned: word(0), meetings: word(0), partial_base: '107 answered of ? delivered', audience: '16,950 employees · 36 unknown' } });
const HOTELS = camp('c3', 'Hotel / Motels A/B Test', { status: 'done', vertical: 'hospitality', vertical_word: 'Hospitality', vertical_via: 'majority', kind: 'mixed', owner: null,
  words: { ...FINTECH.words, audience: 'reach 6,930,794 (partners) · employees 800' } });
const LIST = (campaigns = [FINTECH, GYMS, HOTELS]) => ({ today: '2026-11-30', campaigns, thresholds: { live_days: 14, min_people: 50, quiet_days: 60, audience_pct: 50, set: {} }, statuses: ['live', 'paused', 'done'], kinds: ['employer', 'partner', 'mixed'],
  vertical_words: { hospitality: 'Hospitality', peo_platforms: 'PEO · platforms' }, partial_note: 'Partial history before Oct 26: only emails that were opened, clicked or replied are held per person; delivered is the daily count.' });
const ONE = (c = FINTECH, over = {}) => ({ campaign: c, weekly: [{ week_start: '2026-11-02', delivered: 120, replied: 0 }, { week_start: '2026-11-09', delivered: 175, replied: 0 }, { week_start: '2026-11-16', delivered: 80, replied: 0 }],
  accounts: [{ key: 'employer:o1', type: 'employer', id: 'o1', name: 'Mission Lane', first_touch: '2026-11-04', employees: 900, visited: true, returned: false, replied: false, meeting: false, client: false }, { key: 'name:zeta', type: 'name', id: 'zeta', name: 'Zeta Corp', first_touch: '2026-11-05', employees: null, visited: false, returned: false, replied: false, meeting: false, client: false }],
  partial_note: null, steps: [{ step: 1, messages: 285, delivered: 285, opened: 40, replied: 0, open_rate: 0.14, reply_rate: 0, bounce_rate: 0 }, { step: 2, messages: 90, delivered: 90, opened: 4, replied: 0, open_rate: 0.044, reply_rate: 0, bounce_rate: 0 }],
  senders: ['Jack', 'Cyrus'], unmapped_mailboxes: 1, events: [{ id: 'e0', kind: 'create', at: '2026-11-30T20:00:00Z', undone_at: null, by: 'The sync' }], ...over });
const REC = (rule, over = {}) => ({ rank: 1, rule, rule_word: rule === 'R1' ? 'A vertical with audience and no live campaign' : 'The best campaign shape so far', vertical: 'peo_platforms', vertical_word: 'PEO · platforms', suggestion: 'A campaign for PEO · platforms',
  why: 'Because PEO · platforms has 42 known companies - reach 6,930,794 (partners) · employees 800 - reach at or above the 50th percentile of the seven verticals (304,657) - and no campaign has been filed to it. Live means a send in the last 14 days.',
  serves: { id: 'g1', name: 'Meetings with target accounts' }, numbers: {}, brief: 'Campaign brief - A campaign for PEO · platforms', ...over });
const RECS = [REC('R1'), REC('R3', { rank: 2, vertical: null, vertical_word: null, too_few: true, suggestion: 'No campaign shape to repeat yet', why: 'Too few to rely on: the largest campaign with its whole history reached 32 people, and a rate is read from 50 people or more.', serves: null, brief: 'Campaign brief - none' })];
const MEMBERS = [{ user_id: 'u-jack', name: 'Jack Zz' }, { user_id: 'u-cy', name: 'Cyrus Yy' }];
const noAddress = () => expect(document.body.textContent).not.toMatch(/@/);
const row = id => document.querySelector(`[data-campaign-row="${id}"]`);
const view = (props = {}) => render(<CampaignList businessId="b1" canEdit members={MEMBERS} {...props} />);

beforeEach(() => {
  mockNarrow = false; jest.clearAllMocks();
  goalsApi.campaigns.mockResolvedValue(LIST()); goalsApi.campaign.mockResolvedValue(ONE()); goalsApi.campaignRecommendations.mockResolvedValue({ recommendations: RECS });
  goalsApi.planLines.mockResolvedValue([{ id: 'g1', year: 2027, name: 'Meetings with target accounts', vertical_word: null }]);
  Object.assign(navigator, { clipboard: { writeText: jest.fn(() => Promise.resolve()) } });
});

test('the list: one row per campaign with the server’s numbers and words; a count beside its base; a partial campaign prints "rate not comparable · partial history" and "n answered of ? delivered", never a base; the audience as two numbers', async () => {
  view();
  await waitFor(() => expect(row('c1')).toBeTruthy());
  expect([...document.querySelectorAll('[data-campaign-table] thead th')].map(th => th.textContent)).toEqual(['Campaign', 'Owner', 'Status', 'Size', 'Delivered', 'Opens', 'Replies', 'Visited', 'Meetings', 'Audience', 'Started']);
  const cells = id => [...row(id).children].map(c => c.textContent);
  expect(cells('c1')).toEqual(['V2 Fintech - HomeLover 5-StepUnclassifiedEmployers', 'Jack', '●Live', '185285 people', '375', '44of 376', '0of 285', '0of 185', '0of 185', '1,500 employees · 180 unknown', 'Nov 4']);
  expect(cells('c2')).toEqual(['HomeLover 5-Step - Fitness Employers / GymsUnclassifiedEmployersrate not comparable · partial history · 107 answered of ? delivered', 'Cyrus', '●Live', '39107 people', '782', '128—', '4—', '0—', '0—', '16,950 employees · 36 unknown', 'Aug 28']);
  expect(row('c2').textContent).not.toMatch(/of 107|4 of/);
  expect(row('c3').querySelector('[data-campaign-cell="audience"]').textContent).toBe('reach 6,930,794 (partners) · employees 800');
  expect(cells('c3').slice(0, 3)).toEqual(['Hotel / Motels A/B TestHospitalityMixed', 'none', '✓Done']);
  expect(document.querySelector('[data-campaigns-count]').textContent).toBe('3 of 3 campaigns · 2 live · 0 paused · 1 done. Live = a send in the last 14 days. A campaign is an Apollo sequence one of our mailboxes sent; a count stands beside its base.');
  expect(screen.getByText(LIST().partial_note)).toBeTruthy();
  noAddress();
});

test('the four selects narrow the list and say how many are shown; only what the rows hold is offered', async () => {
  view();
  await waitFor(() => expect(row('c1')).toBeTruthy());
  const options = label => [...screen.getByLabelText(label).options].map(o => o.textContent);
  expect([options('Vertical'), options('Status'), options('Owner'), options('Kind')]).toEqual([['All', 'Hospitality', 'Unclassified'], ['All', 'Live', 'Done'], ['All', 'Jack', 'Cyrus', 'No owner'], ['All', 'Employers', 'Mixed']]);
  const shown = () => [...document.querySelectorAll('[data-campaign-row]')].map(r => r.dataset.campaignRow);
  fireEvent.change(screen.getByLabelText('Vertical'), { target: { value: 'none' } });
  expect(shown()).toEqual(['c1', 'c2']);
  fireEvent.change(screen.getByLabelText('Owner'), { target: { value: 'u-cy' } });
  expect(shown()).toEqual(['c2']);
  expect(document.querySelector('[data-campaigns-count]').textContent).toMatch(/^1 of 3 campaigns/);
  fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'done' } });
  expect(shown()).toEqual([]);
  expect(screen.getByText('No campaign matches these filters.')).toBeTruthy();
});

test('Sync campaigns files what the stored emails hold and says so; a Viewer has no Sync and no Plan it; with nothing filed the page says how a campaign appears', async () => {
  goalsApi.syncCampaigns.mockResolvedValue({ created: [{ id: 'c9' }], updated: [], unchanged: 3, not_ours: 2 });
  const { unmount } = view();
  await waitFor(() => expect(row('c1')).toBeTruthy());
  fireEvent.click(screen.getByRole('button', { name: 'Sync campaigns' }));
  await screen.findByText('Synced from the stored emails: 1 new, 0 refreshed, 3 unchanged. No Apollo call was made.');
  expect(goalsApi.campaigns).toHaveBeenCalledTimes(2);
  unmount();
  goalsApi.campaigns.mockResolvedValue(LIST([]));
  view({ canEdit: false });
  await waitFor(() => expect(document.querySelector('[data-campaigns-empty]')).toBeTruthy());
  expect(document.querySelector('[data-campaigns-empty]').textContent).toBe('No campaign is filed yet. A campaign appears after the next Apollo sync sees a sequence one of our mailboxes sent.');
  await waitFor(() => expect(document.querySelector('[data-campaign-rec]')).toBeTruthy());
  expect(screen.queryByRole('button', { name: 'Sync campaigns' })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Plan it/ })).toBeNull();
});

test('the drawer: the numbers as worded, delivered per week, the shape, Steps with the senders by name (never a mailbox), the companies with what happened after', async () => {
  view();
  await waitFor(() => expect(row('c1')).toBeTruthy());
  fireEvent.click(within(row('c1')).getByRole('button', { name: FINTECH.name }));
  const d = await screen.findByRole('complementary', { name: `Campaign ${FINTECH.name}` });
  await waitFor(() => expect(d.querySelector('[data-campaign-shape]')).toBeTruthy());
  expect(goalsApi.campaign).toHaveBeenCalledWith('b1', 'c1');
  const numbers = within(d).getByRole('region', { name: 'Numbers' });
  expect([...numbers.querySelectorAll('div[style*="border-radius: 10px"]')].map(t => t.textContent)).toEqual(['Companies185285 people emailed', 'Delivered375', 'Human opens44of 376 delivered', 'Clicks2of 376 delivered', 'Replies0of 285 people', 'Visited after0of 185 companies', 'Came back0of 185 companies', 'Meetings0of 185 companies', 'Clients0']);
  expect(d.querySelector('[data-campaign-audience]').textContent).toBe('Audience reached 1,500 employees · 180 unknown');
  expect(within(d).getByRole('img').getAttribute('aria-label')).toBe('Delivered per week: Nov 2 120, Nov 9 175, Nov 16 80');
  expect(d.querySelector('[data-campaign-shape]').textContent).toBe('3 steps · 8 days between steps · sent by Jack, Cyrus · no angle written · vertical unclassified · Employers');
  const steps = d.querySelector('[data-campaign-steps]');
  expect(steps.querySelector('[data-campaign-senders]').textContent).toBe('Sent by Jack, Cyrus · 1 sending mailbox is not in the mailbox map.');
  expect([...steps.querySelectorAll('tbody tr')].map(r => [...r.children].map(c => c.textContent))).toEqual([['Step 1', '285', '40', '0', '14.0%', '0.0%'], ['Step 2', '90', '4', '0', '4.4%', '0.0%']]);
  expect([...d.querySelectorAll('[data-campaign-account]')].map(r => [...r.children].map(c => c.textContent))).toEqual([['Mission Lane', 'Nov 4', '900', 'visited after'], ['Zeta Corp', 'Nov 5', 'unknown', 'nothing yet']]);
  const opened = jest.fn();
  window.addEventListener('prospector:open-pipeline-record', opened);
  fireEvent.click(within(d).getByRole('button', { name: 'Mission Lane' }));
  expect(opened.mock.calls[0][0].detail).toEqual({ key: 'employer-o1' });
  expect(within(d).queryByRole('button', { name: 'Zeta Corp' })).toBeNull();
  window.removeEventListener('prospector:open-pipeline-record', opened);
  noAddress();
  fireEvent.click(within(d).getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('complementary')).toBeNull();
});

test('a partial campaign’s drawer says so ONCE, in the banner with the base "n answered of ? delivered"; every tile prints its count and a dash (D1)', async () => {
  goalsApi.campaign.mockResolvedValue(ONE(GYMS, { partial_note: LIST().partial_note }));
  view();
  await waitFor(() => expect(row('c2')).toBeTruthy());
  fireEvent.click(within(row('c2')).getByRole('button', { name: GYMS.name }));
  const d = await screen.findByRole('complementary', { name: `Campaign ${GYMS.name}` });
  await waitFor(() => expect(d.querySelector('[data-campaign-partial]')).toBeTruthy());
  expect(d.querySelector('[data-campaign-partial]').textContent).toBe(`rate not comparable · partial history · 107 answered of ? delivered. ${LIST().partial_note}`);
  const numbers = within(d).getByRole('region', { name: 'Numbers' });
  expect([...numbers.querySelectorAll('div[style*="border-radius: 10px"]')].map(t => t.textContent)).toEqual(['Companies39107 people emailed', 'Delivered782the daily count', 'Human opens128—', 'Clicks3—', 'Replies4—', 'Visited after0—', 'Came back0—', 'Meetings0—', 'Clients0']);
  expect(numbers.textContent.split('rate not comparable').length).toBe(2);
  expect(numbers.textContent).not.toMatch(/4of|of 107/);
});

test('a typed vertical: one PUT with the row’s stamp, "Vertical saved." with Undo, Undo takes that one event back; empty hands it back to the derivation; a Viewer cannot type', async () => {
  goalsApi.updateCampaign.mockResolvedValue({ campaign: {}, events: [{ id: 'ev-1', kind: 'vertical' }] });
  goalsApi.undoCampaignEvent.mockResolvedValue({ undone: 'ev-1' });
  const { unmount } = view();
  await waitFor(() => expect(row('c1')).toBeTruthy());
  fireEvent.click(within(row('c1')).getByRole('button', { name: FINTECH.name }));
  const d = await screen.findByRole('complementary', { name: `Campaign ${FINTECH.name}` });
  const vertical = await within(d).findByLabelText('Vertical');
  expect([...vertical.options].map(o => o.textContent)).toEqual(['Derived · unclassified', 'Hospitality', 'PEO · platforms']);
  expect(d.querySelector('[data-campaign-via]').textContent).toBe('No rule names a vertical for it: fewer than half its companies share one and its name says none.');
  goalsApi.campaign.mockResolvedValue(ONE({ ...FINTECH, vertical: 'peo_platforms', vertical_word: 'PEO · platforms', vertical_via: 'typed', vertical_typed: true, updated_at: '2026-11-30T21:00:00Z' }));
  fireEvent.change(vertical, { target: { value: 'peo_platforms' } });
  await waitFor(() => expect(goalsApi.updateCampaign).toHaveBeenCalledWith('b1', 'c1', { vertical: 'peo_platforms', expect_updated_at: '2026-11-20T00:00:00Z' }));
  const said = await waitFor(() => { const el = d.querySelector('[data-campaign-said]'); expect(el.textContent).toBe('Vertical saved.Undo'); return el; });
  expect(d.querySelector('[data-campaign-via]').textContent).toBe('Vertical typed by a member.');
  expect([...within(d).getByLabelText('Vertical').options].map(o => o.textContent)[0]).toBe('Back to derived');
  expect(goalsApi.campaigns).toHaveBeenCalledTimes(2);
  fireEvent.click(within(said).getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(goalsApi.undoCampaignEvent).toHaveBeenCalledWith('b1', 'ev-1'));
  await waitFor(() => expect(d.querySelector('[data-campaign-said]').textContent).toBe('Taken back.'));
  fireEvent.change(within(d).getByLabelText('Vertical'), { target: { value: '' } });
  await waitFor(() => expect(goalsApi.updateCampaign).toHaveBeenLastCalledWith('b1', 'c1', { vertical: null, expect_updated_at: '2026-11-30T21:00:00Z' }));
  fireEvent.change(within(d).getByLabelText('Counts toward'), { target: { value: 'g1' } });
  await waitFor(() => expect(goalsApi.updateCampaign).toHaveBeenLastCalledWith('b1', 'c1', { goal_id: 'g1', expect_updated_at: '2026-11-30T21:00:00Z' }));
  unmount();
  goalsApi.campaign.mockResolvedValue(ONE());
  view({ canEdit: false });
  await waitFor(() => expect(row('c1')).toBeTruthy());
  fireEvent.click(within(row('c1')).getByRole('button', { name: FINTECH.name }));
  const v = await screen.findByRole('complementary', { name: `Campaign ${FINTECH.name}` });
  expect((await within(v).findByLabelText('Vertical')).disabled).toBe(true);
  expect(within(v).queryByLabelText('Angle')).toBeNull();
  expect(within(v).queryByRole('button', { name: 'Archive this campaign' })).toBeNull();
});

test('a write the server refuses says why and saves nothing', async () => {
  goalsApi.updateCampaign.mockRejectedValue(Object.assign(new Error('This campaign changed since you opened it - reload'), { status: 409 }));
  view();
  await waitFor(() => expect(row('c1')).toBeTruthy());
  fireEvent.click(within(row('c1')).getByRole('button', { name: FINTECH.name }));
  const d = await screen.findByRole('complementary', { name: `Campaign ${FINTECH.name}` });
  fireEvent.change(await within(d).findByLabelText('Status'), { target: { value: 'paused' } });
  await within(d).findByText('This campaign changed since you opened it - reload');
  expect(d.querySelector('[data-campaign-said]')).toBeNull();
  expect(goalsApi.campaign).toHaveBeenCalledTimes(2);
});

test('the suggestions card: each row names its rule, its reason and the plan line; Draft a brief copies the server’s text; Plan it asks for one to-do; a row with nothing to plan has no Plan it', async () => {
  goalsApi.planRecommendation.mockResolvedValue({ todo: { id: 't1', text: 'Plan a campaign: A campaign for PEO · platforms' }, serves: { id: 'g1', name: 'Meetings with target accounts' } });
  const changed = jest.fn();
  window.addEventListener('prospector:todos-changed', changed);
  render(<CampaignRecs businessId="b1" canEdit />);
  await waitFor(() => expect(document.querySelectorAll('[data-campaign-rec]').length).toBe(2));
  const [r1, r3] = document.querySelectorAll('[data-campaign-rec]');
  expect(r1.textContent).toContain('A campaign for PEO · platformsR1 · A vertical with audience and no live campaign');
  expect(r1.querySelector('[data-campaign-rec-why]').textContent).toBe(RECS[0].why);
  expect([r1.querySelector('[data-campaign-rec-serves]').textContent, r3.querySelector('[data-campaign-rec-serves]').textContent]).toEqual(['Would serve Meetings with target accounts', 'Serves no plan line by name']);
  fireEvent.click(within(r1).getByRole('button', { name: /^Draft a brief/ }));
  await within(r1).findByText('Brief copied. Paste it into Claude.');
  expect(navigator.clipboard.writeText).toHaveBeenCalledWith('Campaign brief - A campaign for PEO · platforms');
  fireEvent.click(within(r1).getByRole('button', { name: /^Plan it/ }));
  await within(r1).findByText('Added to Today: “Plan a campaign: A campaign for PEO · platforms”, counting toward Meetings with target accounts.');
  expect(goalsApi.planRecommendation).toHaveBeenCalledWith('b1', { rule: 'R1', vertical: 'peo_platforms', campaign_id: null });
  expect(changed).toHaveBeenCalledTimes(1);
  window.removeEventListener('prospector:todos-changed', changed);
  expect(within(r3).queryByRole('button', { name: /^Plan it/ })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Show all/ })).toBeNull();
  expect(within(r3).getByRole('button', { name: /^Draft a brief/ })).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/predict|forecast/i);
});

test('the card on Campaigns shows its first two rows and the rest behind "Show all n suggestions"; inside the Plan band every row shows', async () => {
  const five = ['hospitality', 'peo_platforms', 'membership', 'government', 'real_estate'].map((vertical, i) => REC('R1', { rank: i + 1, vertical, suggestion: `A campaign for ${vertical}` }));
  goalsApi.campaignRecommendations.mockResolvedValue({ recommendations: five });
  const { unmount } = render(<CampaignRecs businessId="b1" canEdit />);
  await waitFor(() => expect(document.querySelectorAll('[data-campaign-rec]').length).toBe(2));
  fireEvent.click(screen.getByRole('button', { name: 'Show all 5 suggestions' }));
  expect(document.querySelectorAll('[data-campaign-rec]').length).toBe(5);
  fireEvent.click(screen.getByRole('button', { name: 'Show fewer' }));
  expect(document.querySelectorAll('[data-campaign-rec]').length).toBe(2);
  unmount();
  render(<CampaignRecs bare businessId="b1" canEdit rows={five} title="Next campaigns · suggested for this line" />);
  expect(document.querySelectorAll('[data-campaign-rec]').length).toBe(5);
});

test('with no rule firing the card says so; a failed read says why', async () => {
  goalsApi.campaignRecommendations.mockResolvedValue({ recommendations: [] });
  const { unmount } = render(<CampaignRecs businessId="b1" canEdit />);
  await waitFor(() => expect(document.querySelector('[data-campaign-recs-empty]')).toBeTruthy());
  expect(document.querySelector('[data-campaign-recs-empty]').textContent).toBe('No rule fires on today’s rows, so nothing is suggested.');
  unmount();
  goalsApi.campaignRecommendations.mockRejectedValue(new Error('The rules could not be read'));
  render(<CampaignRecs businessId="b1" canEdit />);
  await screen.findByText('The rules could not be read');
});

test('at 390 the list is cards with the same numbers and words', async () => {
  mockNarrow = true;
  view();
  await waitFor(() => expect(row('c2')).toBeTruthy());
  expect(document.querySelector('[data-campaign-table]')).toBeNull();
  expect(row('c1').textContent).toBe('V2 Fintech - HomeLover 5-Step●LiveUnclassifiedEmployers185 companies · 285 people · 375 delivered · Jack · started Nov 4opens 44 of 376 delivered · replies 0 of 285 people · visited 0 of 185 companies · meetings 0 of 185 companiesaudience 1,500 employees · 180 unknown');
  expect(row('c2').textContent).toContain('replies 4 · visited 0');
  expect(row('c2').querySelector('[data-campaign-partial]').textContent).toBe('rate not comparable · partial history · 107 answered of ? delivered');
});

test('the Plan band: "Campaigns moving this · n" with how each one counts, its numbers as worded, and the suggestions for the line; loading and none say so', async () => {
  const onNav = jest.fn();
  const band = { campaigns: [{ id: 'c1', name: 'V2 Fintech', status: 'live', vertical_word: null, via: 'rule', line: null, delivered: 375, replies: word(0, 'of 285 people'), meetings: word(0, 'of 185 companies'), partial: false },
    { id: 'c2', name: 'Gyms', status: 'done', vertical_word: null, via: 'linked', line: { id: 'g2', name: 'Hospitality' }, delivered: 782, replies: word(4), meetings: word(0), partial: true }], recommendations: [RECS[0]] };
  const { rerender } = render(<PlanCampaigns businessId="b1" band={undefined} canEdit onNav={onNav} />);
  expect(document.querySelector('[data-plan-campaigns]').textContent).toBe('Reading the campaigns…');
  rerender(<PlanCampaigns businessId="b1" band={band} canEdit onNav={onNav} />);
  expect(document.querySelector('[data-plan-campaigns]').dataset.planCampaigns).toBe('2');
  expect([...document.querySelectorAll('[data-plan-campaign]')].map(li => li.textContent)).toEqual(['V2 Fintech●LiveBy rule375 delivered · replies 0 of 285 people · meetings 0 of 185 companies', 'Gyms✓DoneLinked · Hospitality782 delivered · replies 4 · meetings 0rate not comparable · partial history']);
  expect(screen.getByText('Campaigns moving this · 2')).toBeTruthy();
  expect(screen.getByText('Next campaigns · suggested for this line')).toBeTruthy();
  expect(goalsApi.campaignRecommendations).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Open Campaigns ▸' }));
  expect(onNav).toHaveBeenCalledWith('pipeline', 'campaigns');
  rerender(<PlanCampaigns businessId="b1" band={{ campaigns: [], recommendations: [] }} canEdit onNav={onNav} />);
  expect(document.querySelector('[data-plan-campaigns]').textContent).toBe('Campaigns moving this · 0Open Campaigns ▸No campaign is linked to this line, and no live campaign matches it by rule.');
});

test('the company window line: "Campaigns · n" with each sequence and its dates; a company in none, or a failed read, shows no line', async () => {
  goalsApi.companyCampaigns.mockResolvedValue([{ id: 'c1', name: 'V2 Fintech', status: 'live', archived: false, first_email_on: '2026-11-04', last_email_on: '2026-11-19', people_emailed: 2 }, { id: 'c3', name: 'Hotels', status: 'done', archived: true, first_email_on: '2026-10-02', last_email_on: '2026-10-02', people_emailed: 1 }]);
  const { rerender } = render(<CampaignsFact businessId="b1" row={{ type: 'employer', id: 'o1' }} />);
  await waitFor(() => expect(document.querySelector('[data-campaigns-fact]')).toBeTruthy());
  expect(goalsApi.companyCampaigns).toHaveBeenCalledWith('b1', 'employer', 'o1');
  expect(document.querySelector('[data-campaigns-fact]').textContent).toBe('Campaigns · 2V2 Fintech · live · Nov 4 – Nov 19 · 2 people emailedHotels · done · archived · Oct 2 · 1 person emailed');
  goalsApi.companyCampaigns.mockResolvedValue([]);
  rerender(<CampaignsFact businessId="b1" row={{ type: 'target', id: 't1' }} />);
  await waitFor(() => expect(document.querySelector('[data-campaigns-fact]')).toBeNull());
  expect(goalsApi.companyCampaigns).toHaveBeenLastCalledWith('b1', 'target', 't1');
  goalsApi.companyCampaigns.mockRejectedValue(new Error('down'));
  rerender(<CampaignsFact businessId="b1" row={{ type: 'partner', id: 'p1' }} />);
  await waitFor(() => expect(goalsApi.companyCampaigns).toHaveBeenLastCalledWith('b1', 'partner', 'p1'));
  expect(document.querySelector('[data-campaigns-fact]')).toBeNull();
});
