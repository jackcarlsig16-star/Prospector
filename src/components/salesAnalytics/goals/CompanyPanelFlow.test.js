import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import CompanyPanel from './CompanyPanel';
import { goalsApi } from './goalsApi';
import { fetchOpportunities, updateOpportunity } from '../pipelineApi';
import { say } from '../../../ui/overlay/Toast';
import { ALWAYS_ON_TAG } from '../../../utils/visitorMetrics';

jest.mock('./goalsApi', () => ({ goalsApi: { companyChannels: jest.fn(), partnerDomains: jest.fn(), partnerSignal: jest.fn(), visitorMetrics: jest.fn(), meetingSources: jest.fn(), companyCampaigns: jest.fn(), todoEvents: jest.fn(), companyDetail: jest.fn(), source: jest.fn(), channelLinks: jest.fn(), fitOf: jest.fn(), flowEvents: jest.fn(), referredBy: jest.fn(), scoreOf: jest.fn(), sourcesNetwork: jest.fn(), clientFiles: jest.fn(), partners: jest.fn(), addCompanyNote: jest.fn(), addCompanyContact: jest.fn(), unappendCompanyLine: jest.fn(), editCompanyFields: jest.fn(), advanceStage: jest.fn(), promoteTarget: jest.fn() }, OPEN_PIPELINE_RECORD: 'x', NeedsMigrationError: class extends Error {} }));
jest.mock('../pipelineApi', () => ({ updateOpportunity: jest.fn(), fetchOpportunities: jest.fn(), archiveOpportunity: jest.fn() }));
jest.mock('../huddleApi', () => ({ updateProspect: jest.fn(), unlinkProspect: jest.fn() }));
jest.mock('../../../utils/useMediaQuery', () => () => false);
jest.mock('../../../ui/overlay/Toast', () => ({ say: jest.fn(), toast: jest.fn() }));
jest.mock('./compose/WriteEmail', () => () => <div data-testid="write-email" />);
jest.mock('./ClientParts', () => ({ MakeClientForm: () => <div data-testid="make-client-form"><input aria-label="Eligible now" /></div>, ClientCard: () => <div data-testid="client-card" />, FilesCard: () => <div data-testid="files-card" /> }));

// facade-v1 Stage 3 (Board 3, rulings 2115) - THE account card over an invented employer, an invented live partner
// and an invented target: one skeleton (head · actions · facts · Journey · Not set · Activity beside Fit and Intel),
// ONE ✕ and Esc (no footer, the backdrop does not close), every form a guarded Modal that closes alone, the done
// lines in the one Toast with Undo on Save note / Save contact, a Viewer read-only, and the card embedded for
// Partner workflow's expanded row.
const MEMBERS = [{ user_id: 'u-jack', name: 'Jack Zz', role: 'owner', color: '#3DBA8C' }, { user_id: 'u-cyrus', name: 'Cyrus Test', role: 'member', color: '#D9A441' }];
const EMP = { type: 'employer', id: 'o1', name: 'Zz Acme Health', stage: 'contacted', owner_user_id: 'u-cyrus', owner: 'Cyrus', owner_team: 'homelover', category: null, priority: 2, top: false };
const TGT = { type: 'target', id: 't1', name: 'Zz Fortem', stage: 'researching', owner_user_id: null, owner: null, owner_team: null, category: null, kind: 'employer' };
const HUB = { type: 'partner', id: 'p1', name: 'Zz HUB', stage: 'live', owner_user_id: 'u-jack', owner: 'Jack', owner_team: 'homelover', category: '4. Brokers & PEOs', next_step: 'Submit joint proposal' };
const detail = (over = {}) => ({ record: { stage: 'contacted', org_type: 'employer', next_step: 'Follow up with the 2 buyers', next_step_due: null, site: { domain: 'acmehealth.example', confirmed: false }, employees: 1250, employees_source: 'apollo', client: {}, ...over.record },
  todos: [], waiting: [], visits: [{ id: 'v1', visits_7d: 6, top_paths: ['/employers', '/pricing'], first_visit: '2026-10-28', last_visit: '2026-11-03' }], signals: [], recent: [], people: [], research: { runs: [{ status: 'done', created_at: '2026-10-28T19:00:00Z', result: { summary: 'They do healthcare.', hq_city: 'Phoenix, AZ' } }], today: 1, cap: 5 }, decisions: [], terms: [],
  stage_history: [{ stage: 'target', at: '2026-10-21T19:00:00Z' }, { stage: 'contacted', at: '2026-10-24T19:00:00Z' }], steps: null, interest: { show: false }, timeline: [{ id: 'v1', kind: 'visited', at: '2026-11-03', text: 'Visited · 2 page views · /employers' }], decision_makers: [], ...over, ...(over.record ? { record: { stage: 'contacted', org_type: 'employer', next_step: 'Follow up with the 2 buyers', site: { domain: 'acmehealth.example', confirmed: false }, employees: 1250, employees_source: 'apollo', client: {}, ...over.record } } : {}) });
const OPP = { id: 'o1', organization: 'Zz Acme Health', stage: 'contacted', org_type: 'employer', channel: 'manual', champion: null, next_action: 'Follow up with the 2 buyers', owner: 'Cyrus Test' };
beforeEach(() => {
  goalsApi.companyChannels.mockResolvedValue({ channels: [], pills: [] });
  goalsApi.visitorMetrics.mockResolvedValue({ start: '2026-10-16', footnote: 'Page views are page loads, not people.' });
  goalsApi.partnerDomains.mockResolvedValue({ domains: [], suggestions: [], apollo_account: null });
  goalsApi.meetingSources.mockResolvedValue({ meetings: [], sources: [], source_words: {} });
  goalsApi.companyCampaigns.mockResolvedValue([{ id: 'c1' }, { id: 'c2' }]);
  goalsApi.todoEvents.mockResolvedValue([]);
  goalsApi.companyDetail.mockResolvedValue(detail());
  goalsApi.source.mockResolvedValue({ source: { source_kind: 'partner_referral', partner_name: 'HUB' }, history: [], journey: null });
  goalsApi.channelLinks.mockResolvedValue([]);
  goalsApi.fitOf.mockResolvedValue({ level: 'strong' });
  goalsApi.flowEvents.mockResolvedValue([]);
  goalsApi.scoreOf.mockResolvedValue({ row: { score: 37, band: 'P2', computed_at: '2026-11-05T18:00:00Z', components: { visits: { points: 9 } }, qual: { tier: 'B', points: 4, always_on: true, why: 'size 2 · 5 active weeks 2', active_weeks: 5 } }, caps: {}, lines: [] });
  goalsApi.referredBy.mockResolvedValue({ total: 0, groups: [], network: null });
  goalsApi.sourcesNetwork.mockResolvedValue({ roots: [], counts: {} });
  goalsApi.clientFiles.mockResolvedValue([]);
  goalsApi.partners.mockResolvedValue([]);
  fetchOpportunities.mockResolvedValue([OPP]);
});
afterEach(() => jest.clearAllMocks());
const mk = () => ({ businessId: 'b1', canEdit: true, members: MEMBERS, meId: 'u-jack', onStar: jest.fn(), onPatch: jest.fn(), onChanged: jest.fn(), onConvert: jest.fn(), onClose: jest.fn() });
const open = async (row, over = {}) => {
  const props = { ...mk(), ...over };
  const view = render(<CompanyPanel row={row} {...props} />);
  await waitFor(() => expect(document.querySelector('[data-company-drawers]')).not.toBeNull());
  await waitFor(() => expect(goalsApi.scoreOf).toHaveBeenCalled());
  return { props, ...view };
};
const win = () => document.querySelector('[data-center-window]');
const act = id => document.querySelector(`[data-action="${id}"]`);
const facts = () => [...document.querySelectorAll('[data-facts-row] [data-fact]')].map(f => f.dataset.fact);
const drawers = () => [...document.querySelectorAll('[data-drawer]')].map(d => `${d.dataset.drawer}:${d.querySelector('[data-row-link]')?.dataset.rowLink || '-'}`);
const esc = () => fireEvent.keyDown(window, { key: 'Escape' });

test('an employer: head = name · type tag · tier chip + the always-on flag · Intent tag (not a button) · Pin · site · ONE ✕; then one actions row, the facts strip, the Journey, the Not-set line; Activity beside Fit and Intel with no buttons; no footer', async () => {
  await open(EMP);
  const head = document.querySelector('[data-window-head]');
  await waitFor(() => expect(head.querySelector('[data-intent-tag]')).not.toBeNull());
  expect(within(head).getByRole('heading', { name: 'Zz Acme Health' })).toBeInTheDocument();
  expect(head.querySelector('[data-type-tag]').textContent).toBe('Employer');
  expect(head.querySelector('[data-tier="B"]').textContent).toMatch(/B · Qualified/);
  expect(head.querySelector('[data-always-on]').textContent).toBe(ALWAYS_ON_TAG);
  expect(ALWAYS_ON_TAG).toBe('always-on · no decision maker identified');
  const intent = head.querySelector('[data-intent-tag]');
  expect([intent.textContent, intent.tagName, intent.title]).toEqual(['Intent 37', 'SPAN', 'Intent score. Recompute is in More.']);
  expect(head.querySelector('[data-window-pin]')).not.toBeNull();
  expect(within(head).getByRole('link', { name: /acmehealth\.example/ })).toHaveAttribute('target', '_blank');
  expect(within(win()).getAllByRole('button', { name: /^Close/ })).toHaveLength(1);
  expect(head.querySelector('[data-open-full]')).toBeNull();
  expect(win().textContent).not.toMatch(/Esc closes|Open full card|Everything else|generated/);
  // the order of the blocks
  const order = [...head.querySelectorAll('.cw-head, [data-actions-row], [data-facts-row], [data-journey], [data-not-set]')].map(el => (el.className.includes('cw-head') ? 'head' : el.dataset.actionsRow ? 'actions' : el.dataset.factsRow ? 'facts' : el.dataset.journey ? 'journey' : 'not-set'));
  expect(order).toEqual(['head', 'actions', 'facts', 'journey', 'not-set']);
  expect(facts()).toEqual(['Owner', 'Team', 'Priority', 'Employees', 'Type', 'Source', 'Touches', 'Page views']);
  expect(document.querySelector('[data-fact="Page views"]').textContent).toMatch(/6 this week.*active 5 of \d+ weeks/);
  expect([...document.querySelectorAll('[data-not-set-link]')].map(b => b.dataset.notSetLink)).toEqual(['Champion', 'Decision maker']);
  // A16: seven rows, one link each
  expect(drawers()).toEqual(['signals:open', 'people:contact', 'todos:todo', 'waiting:waiting', 'notes:note', 'client:client', 'files:open']);
  await waitFor(() => expect(document.querySelector('[data-drawer="signals"] [data-preview]').textContent).toBe('Page view · 2 page views · /employers · Nov 3 · 6 page views in 7 days · in 2 campaigns'));
  expect(document.querySelector('[data-drawer="client"] [data-row-link]').textContent).toBe('Make client ▸');
  // A17: Fit and Intel carry no button
  const right = document.querySelector('[data-fit-intel]');
  expect(within(right).queryAllByRole('button')).toHaveLength(0);
  expect(right.querySelector('[data-intel-status]').textContent).toMatch(/^researched Oct 28 · refresh with Research$/);
  expect(screen.queryByRole('button', { name: /Recompute|Run research|Refresh|Follow up|Find who/ })).toBeNull();
  expect(document.querySelector('select')).toBeNull();
});

test('Close = ✕ and Esc only: the backdrop does not close the window', async () => {
  const { props } = await open(EMP);
  fireEvent.click(screen.getByTestId('side-panel-backdrop'));
  fireEvent.mouseDown(screen.getByTestId('side-panel-backdrop'));
  expect(props.onClose).not.toHaveBeenCalled();
  fireEvent.click(within(win()).getByRole('button', { name: 'Close' }));
  expect(props.onClose).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(props.onClose).toHaveBeenCalledTimes(2);
});

test('A18: Note is a guarded Modal over the window - Esc on typed text shows the DirtyGuard and closes nothing; Discard closes the modal alone; Save note says so in the Toast and its Undo takes the line back', async () => {
  goalsApi.addCompanyNote.mockResolvedValue({ line: '(11/05) Talked to the benefits coordinator' });
  goalsApi.unappendCompanyLine.mockResolvedValue({});
  const { props } = await open(EMP);
  fireEvent.click(act('note'));
  const modal = screen.getByRole('dialog', { name: 'Add a note · Zz Acme Health' });
  expect(modal).toHaveAttribute('data-ui-modal');
  fireEvent.change(within(modal).getByRole('textbox', { name: 'Note' }), { target: { value: 'Talked to the benefits coordinator' } });
  esc();
  expect(within(modal).getByRole('alertdialog', { name: 'Unsaved changes' }).textContent).toMatch(/Not saved yet\. Save it, or Discard\./);
  expect(props.onClose).not.toHaveBeenCalled();
  expect(goalsApi.addCompanyNote).not.toHaveBeenCalled();
  fireEvent.click(within(modal).getByRole('button', { name: 'Keep editing' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  esc();
  fireEvent.click(within(modal).getByRole('button', { name: 'Discard' }));
  expect(screen.queryByRole('dialog', { name: 'Add a note · Zz Acme Health' })).toBeNull();
  expect(win()).not.toBeNull();
  expect(props.onClose).not.toHaveBeenCalled();
  // the drawer row's "Add ▸" opens the SAME modal
  fireEvent.click(document.querySelector('[data-drawer="notes"] [data-row-link]'));
  const again = screen.getByRole('dialog', { name: 'Add a note · Zz Acme Health' });
  fireEvent.change(within(again).getByRole('textbox', { name: 'Note' }), { target: { value: 'Talked to the benefits coordinator' } });
  fireEvent.click(within(again).getByRole('button', { name: 'Save note' }));
  await waitFor(() => expect(goalsApi.addCompanyNote).toHaveBeenCalledWith('b1', 'employer', 'o1', 'Talked to the benefits coordinator'));
  await waitFor(() => expect(say).toHaveBeenCalled());
  expect(say.mock.calls[0][0].text).toBe('Note saved on Zz Acme Health.');
  await say.mock.calls[0][0].undo();
  expect(goalsApi.unappendCompanyLine).toHaveBeenCalledWith('b1', 'employer', 'o1', 'note', '(11/05) Talked to the benefits coordinator');
  expect(screen.queryByRole('dialog', { name: 'Add a note · Zz Acme Health' })).toBeNull();
});

test('A19: Edit details opens from More as one Modal with the opportunity panel\'s fields and no Stage; it saves only what changed; the Not-set line\'s Champion lands on that field', async () => {
  updateOpportunity.mockResolvedValue({});
  await open(EMP);
  fireEvent.click(act('more'));
  fireEvent.click(document.querySelector('[data-more="edit"]'));
  const modal = await screen.findByRole('dialog', { name: 'Edit details · Zz Acme Health' });
  await within(modal).findByRole('textbox', { name: 'Champion' });
  const fields = [...modal.querySelectorAll('[data-field]')].map(f => f.dataset.field);
  expect(fields).toEqual(['organization', 'cohort', 'owner', 'next_action', 'champion', 'org_type', 'channel', 'covered_lives', 'probability', 'est_value', 'next_action_date', 'expected_close', 'expected_launch', 'decision_makers', 'objections', 'competitors', 'needed_to_advance', 'notes']);
  expect(fields).not.toContain('stage');
  expect(within(modal).getByRole('button', { name: 'Save details' })).toBeDisabled();
  fireEvent.change(within(modal).getByRole('textbox', { name: 'Champion' }), { target: { value: 'Pat Zz' } });
  fireEvent.click(within(modal).getByRole('button', { name: 'Save details' }));
  await waitFor(() => expect(updateOpportunity).toHaveBeenCalledWith('b1', 'o1', { champion: 'Pat Zz' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit details · Zz Acme Health' })).toBeNull());
  fireEvent.click(document.querySelector('[data-not-set-link="Champion"]'));
  const second = await screen.findByRole('dialog', { name: 'Edit details · Zz Acme Health' });
  await waitFor(() => expect(within(second).getByRole('textbox', { name: 'Champion' })).toHaveFocus());
});

test('A20: Make client is a Modal that closes alone - Esc closes the modal, the window stays; the Client row\'s link opens the same modal', async () => {
  const { props } = await open(EMP);
  fireEvent.click(act('client'));
  const modal = screen.getByRole('dialog', { name: 'Make Zz Acme Health a client' });
  expect(modal).toHaveAttribute('data-ui-modal');
  expect(within(modal).getByTestId('make-client-form')).toBeInTheDocument();
  esc();
  expect(screen.queryByRole('dialog', { name: 'Make Zz Acme Health a client' })).toBeNull();
  expect(win()).not.toBeNull();
  expect(props.onClose).not.toHaveBeenCalled();
  fireEvent.click(document.querySelector('[data-drawer="client"] [data-row-link]'));
  const again = screen.getByRole('dialog', { name: 'Make Zz Acme Health a client' });
  fireEvent.change(within(again).getByRole('textbox', { name: 'Eligible now' }), { target: { value: '400' } });
  esc();
  expect(within(again).getByRole('alertdialog')).toBeInTheDocument();
  expect(props.onClose).not.toHaveBeenCalled();
});

test('A21: + Decision maker (from the Not-set line too) saves through the contact route and its Undo takes the line back', async () => {
  goalsApi.addCompanyContact.mockResolvedValue({ person: { id: null, name: 'Pat Zz' }, line: 'Pat Zz · VP Total Rewards' });
  goalsApi.unappendCompanyLine.mockResolvedValue({});
  await open(EMP);
  expect(act('contact').textContent).toMatch(/^\+ Decision maker/);
  fireEvent.click(document.querySelector('[data-not-set-link="Decision maker"]'));
  const modal = screen.getByRole('dialog', { name: 'Add a decision maker · Zz Acme Health' });
  fireEvent.change(within(modal).getByRole('textbox', { name: 'Name' }), { target: { value: 'Pat Zz' } });
  fireEvent.change(within(modal).getByRole('textbox', { name: 'Title' }), { target: { value: 'VP Total Rewards' } });
  fireEvent.click(within(modal).getByRole('button', { name: 'Save decision maker' }));
  await waitFor(() => expect(goalsApi.addCompanyContact).toHaveBeenCalledWith('b1', 'employer', 'o1', { name: 'Pat Zz', title: 'VP Total Rewards', linkedin_url: null }));
  await waitFor(() => expect(say).toHaveBeenCalled());
  expect(say.mock.calls[0][0].text).toBe('Pat Zz added to Zz Acme Health.');
  await say.mock.calls[0][0].undo();
  expect(goalsApi.unappendCompanyLine).toHaveBeenCalledWith('b1', 'employer', 'o1', 'contact', 'Pat Zz · VP Total Rewards');
});

test('A22 / A23: a live partner uses the same skeleton - + Contact, Category and Reach in the strip, Next step a fact, the Journey on its steps, Network above Activity, no Client or Files row, no live-partner layout', async () => {
  goalsApi.companyDetail.mockResolvedValue(detail({ record: { stage: 'live', category: '4. Brokers & PEOs', next_step: 'Submit joint proposal', org_type: undefined, sheet: { angle: 'Lead with retention', do_not_say: 'Never say discount', sequence_to_use: null } } }));
  await open(HUB);
  expect(document.querySelector('[data-company-panel]').dataset.companyPanel).toBe('partner');
  expect(document.querySelector('[data-layout="live-partner"]')).toBeNull();
  expect(document.querySelector('[data-type-tag]').textContent).toBe('Partner');
  expect([...document.querySelectorAll('[data-actions-row] > button')].map(b => b.dataset.action)).toEqual(['note', 'todo', 'contact', 'draft', 'research', 'more']);
  expect(act('contact').textContent).toMatch(/^\+ Contact/);
  expect(facts().slice(0, 3)).toEqual(['Owner', 'Team', 'Category']);
  expect(facts()).toContain('Next step');
  expect(within(document.querySelector('[data-fact="Owner"]')).getByRole('button')).toBeInTheDocument();
  expect(document.querySelector('[data-journey]').dataset.journey).toBe('partner');
  expect(document.querySelector('[data-node="live"]').dataset.state).toBe('now');
  const body = document.querySelector('[data-window-body]');
  const network = body.querySelector('[data-section="network"]'), activity = body.querySelector('[data-company-drawers]');
  expect(network).not.toBeNull();
  expect(network.compareDocumentPosition(activity) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(drawers()).toEqual(['signals:open', 'people:contact', 'todos:todo', 'waiting:waiting', 'notes:note']);
  expect(win().textContent).not.toMatch(/Live since|Pause…|Owner ▾|Log referral/);
  // Dec 10 rulings, choice 4: the sheet's Intel as read-only lines, Domains as a fact, Log touch in More (the partner signal)
  expect(document.querySelector('[data-sheet-intel]').textContent).toBe('AngleLead with retentionDo not sayNever say discount');
  expect(document.querySelector('[data-sheet-intel] button, [data-sheet-intel] input')).toBeNull();
  expect(facts()).toContain('Domains');
  fireEvent.click(act('more'));
  fireEvent.click(document.querySelector('[data-more="touch"]'));
  const form = within(screen.getByRole('dialog', { name: 'Log touch · Zz HUB' }));
  goalsApi.partnerSignal.mockResolvedValue({ goal: {}, event: { id: 'ev9' } });
  fireEvent.click(form.getByRole('button', { name: 'Log touch' }));
  await waitFor(() => expect(goalsApi.partnerSignal).toHaveBeenCalledWith('b1', 'p1', expect.objectContaining({ type: 'touch', touch_type: 'email', expect: 'live' })));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Log touch · Zz HUB' })).toBeNull());
  expect(say).toHaveBeenCalledWith(expect.objectContaining({ text: 'Zz HUB: touch logged.' }));
});

test('A24: a target - Note · To-do | Draft email · Research | Add as employer + mark contacted · More; no Pin, no Priority, no Make client; the Journey\'s next node opens Add to pipeline as a Modal (Partner · Employer)', async () => {
  goalsApi.companyDetail.mockResolvedValue(detail({ record: { stage: 'researching', kind: 'employer', next_step: null } }));
  goalsApi.scoreOf.mockResolvedValue(null);
  await open(TGT);
  expect([...document.querySelectorAll('[data-actions-row] > button')].map(b => b.dataset.action)).toEqual(['note', 'todo', 'draft', 'research', 'contacted', 'more']);
  expect(document.querySelector('[data-window-pin]')).toBeNull();
  expect(facts()).toEqual(['Owner', 'Team', 'Employees', 'Type', 'Source', 'Touches', 'Page views']);
  expect(document.querySelector('[data-not-set]')).toBeNull();
  expect(drawers()).toEqual(['signals:open', 'people:-', 'todos:todo', 'waiting:waiting', 'notes:note']);
  fireEvent.click(within(document.querySelector('[data-journey]')).getByRole('button'));
  const modal = screen.getByRole('dialog', { name: 'Add Zz Fortem to the pipeline' });
  expect([...modal.querySelectorAll('[data-add-as]')].map(b => b.dataset.addAs)).toEqual(['partner', 'employer']);
});

test('A29: a Viewer - one read-only line instead of the actions row, no "▾" on facts, no "Add ▸" links, Journey nodes inert, no Not-set line', async () => {
  await open(EMP, { canEdit: false });
  expect(document.querySelector('[data-actions-row]')).toBeNull();
  expect(document.querySelector('[data-read-only]').textContent).toBe('You have view access, so this is read-only.');
  expect(document.querySelectorAll('[data-fact-button]')).toHaveLength(0);
  expect(within(document.querySelector('[data-journey]')).queryAllByRole('button')).toHaveLength(0);
  expect(drawers()).toEqual(['signals:open', 'people:-', 'todos:-', 'waiting:-', 'notes:-', 'client:-', 'files:open']);
  expect(document.querySelector('[data-not-set]')).toBeNull();
  expect(document.querySelector('[data-window-pin]')).toBeNull();
});

test('A23: embedded (Partner workflow\'s expanded row) the same card renders without the window - no dialog, no ✕, the same actions, facts, Journey and Activity', async () => {
  goalsApi.companyDetail.mockResolvedValue(detail({ record: { stage: 'replied', category: '4. Brokers & PEOs', next_step: null, org_type: undefined } }));
  const props = mk();
  render(<CompanyPanel embedded row={{ ...HUB, stage: 'replied', next_step: null }} {...props} onStar={undefined} />);
  await waitFor(() => expect(document.querySelector('[data-company-drawers]')).not.toBeNull());
  expect(document.querySelector('[data-company-card="embedded"]')).not.toBeNull();
  expect(win()).toBeNull();
  expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  expect(document.querySelector('[data-actions-row]')).not.toBeNull();
  expect(document.querySelector('[data-journey]')).not.toBeNull();
  expect([...document.querySelectorAll('[data-not-set-link]')].map(b => b.dataset.notSetLink)).toEqual(['Next step']);
  fireEvent.click(document.querySelector('[data-not-set-link="Next step"]'));
  expect(screen.getByRole('dialog', { name: 'Next step' })).toHaveAttribute('data-ui-popover');
});

// facade-v1 Stage 3 colour (Board 3 REV 3, A32-A37, K23/K24)
const rgb = hex => `rgb(${hex.slice(1).match(/../g).map(h => parseInt(h, 16)).join(', ')})`;
test('colour: a square bar per Activity row in its section colour, the count coloured only when the row holds something; the rainbow edge on Draft email and Research with the paid dot inside, Intel under the rainbow line, Make client green', async () => {
  goalsApi.companyDetail.mockResolvedValue(detail({ todos: [{ id: 't1', text: 'Find the benefits lead', due_date: null, owner: 'Jack Zz' }] }));
  await open(EMP);
  const rowOf = id => document.querySelector(`[data-drawer="${id}"]`);
  const seen = ['signals', 'people', 'todos', 'waiting', 'notes', 'client', 'files'].map(id => [id, rowOf(id).querySelector('[data-bar]').style.background, rowOf(id).querySelector('[data-count]').style.color]);
  expect(seen).toEqual([
    ['signals', rgb('#B692F6'), rgb('#B692F6')], ['people', rgb('#5AA9FF'), rgb('#8A93A0')], ['todos', rgb('#2FD3E0'), rgb('#2FD3E0')], ['waiting', rgb('#F08BD0'), rgb('#8A93A0')],
    ['notes', rgb('#B8D94A'), rgb('#8A93A0')], ['client', rgb('#3DD68C'), rgb('#8A93A0')], ['files', rgb('#A8B2C0'), rgb('#8A93A0')],
  ]);
  expect([...document.querySelectorAll('[data-actions-row] [data-ai]')].map(b => [b.dataset.action, b.classList.contains('k2-ai'), !!b.querySelector('[data-paid]')])).toEqual([['draft', true, true], ['research', true, true]]);
  expect(act('client').className).toContain('k2-btn--good');
  expect([...document.querySelectorAll('.k2-btn--good')]).toHaveLength(1);
  expect(document.querySelector('[data-section="research"] hr').className).toBe('k2-fade k2-fade--ai');
  expect(document.querySelectorAll('hr.k2-fade--ai')).toHaveLength(1);
});
test('colour: a company with no record copies a prompt - no AI runs, so no rainbow edge', async () => {
  render(<CompanyPanel row={{ type: 'visitor', id: 'v9', name: 'Zz Nowhere', stage: null }} {...mk()} />);
  await waitFor(() => expect(act('draft')).not.toBeNull());
  expect(act('draft').textContent).toContain('Copy email prompt');
  expect(act('draft').classList.contains('k2-ai')).toBe(false);
});

test('FIX scout-bar-v1: opened over a scanned list (onOpenFull) the head carries "Open full ▸" beside the one ✕; the Pipeline window has none', async () => {
  const onOpenFull = jest.fn();
  await open(EMP, { onOpenFull });
  const link = document.querySelector('[data-window-head] [data-open-full]');
  expect([link.tagName, link.textContent]).toEqual(['BUTTON', 'Open full ▸']);
  fireEvent.click(link);
  expect(onOpenFull).toHaveBeenCalledTimes(1);
  expect(within(win()).getAllByRole('button', { name: /^Close/ })).toHaveLength(1);
});
