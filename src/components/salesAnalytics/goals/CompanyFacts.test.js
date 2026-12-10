import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import CompanyFacts, { editableFacts } from './CompanyFacts';
import { factsFor } from './companyPanelFacts';
import { goalsApi } from './goalsApi';
import { updateOpportunity } from '../pipelineApi';
import { VERTICALS, VERTICAL_WORD } from '../../../constants/verticals';

jest.mock('./goalsApi', () => ({ goalsApi: { partnerDomains: jest.fn(), addPartnerDomain: jest.fn(), visitorMetrics: jest.fn(), partnerSignal: jest.fn(), partnerUndo: jest.fn(), editCompanyFields: jest.fn(), updateTarget: jest.fn(), updatePartner: jest.fn(), setVertical: jest.fn(), undoFlow: jest.fn() } }));
jest.mock('../pipelineApi', () => ({ updateOpportunity: jest.fn() }));

// facade-v1 A9 (+ rulings 2115 Q3 / Q6) - the facts as one hairline strip over invented companies (names only): a
// one-pick fact (Owner · Team · Type · Vertical) is a listbox in THE Popover and saves on the pick with Undo; a
// one-line fact (Employees · Reach · Next step) is a small form in the Popover whose typed text outlives a press
// outside; Priority, Source, Touches, Page views and Category are read. No Modal, no <select>, no Source editor here.
const MEMBERS = [{ user_id: 'u1', name: 'Jack Carlson', role: 'owner', color: '#6F8CF0' }, { user_id: 'u2', name: 'Cyrus Test', role: 'member', color: '#C97626' }, { user_id: 'u3', name: 'Vera Viewer', role: 'viewer' }];
const PARTNER = { type: 'partner', id: 'p1', name: 'Zz Harbor', stage: 'replied', category: '3. Brokers & PEOs', owner: 'Jack', owner_user_id: 'u1', owner_team: 'homelover', priority: null, next_step: 'Send the deck', channel: 'manual' };
const EMPLOYER = { type: 'employer', id: 'e1', name: 'Zz Elm', stage: 'contacted', owner: null, owner_user_id: null, owner_team: null, priority: 2, next_step: null, channel: 'import', org_type: 'employer' };
const TARGET = { type: 'target', id: 't1', name: 'Zz Quarry', stage: 'proposed', owner_team: null, kind: 'employer' };
const VERTICAL = { value: VERTICALS[0], word: VERTICAL_WORD[VERTICALS[0]], typed: null, derived: VERTICALS[0], derived_via: 'industry', tier: null };
const WEB = { this_week: 6, active_weeks: 5, weeks_total: 8 };
const step = (id, label, status, extra = {}) => ({ id, label, status, ...extra });
const OPEN_STEPS = { next: 'size', ready: false, steps: [step('research', 'Research', 'done'), step('size', 'Size & type', 'next', { reach: false }), step('owner', 'Owner', 'todo'), step('touch', 'First touch', 'todo')] };
const setup = (row, props = {}) => {
  const onToast = jest.fn(), onChanged = jest.fn(), onPatch = jest.fn();
  const record = { next_step: row.next_step ?? null, org_type: row.org_type, kind: row.kind, category: row.category, employees: row.employees ?? null, ...props.record };
  const view = render(<CompanyFacts businessId="b1" row={row} record={record} detail={props.detail || null} steps={props.steps || null} facts={factsFor(row, record, undefined, { score: props.score ?? null, web: WEB })} canEdit={props.canEdit ?? true} members={MEMBERS} onPatch={onPatch} onChanged={onChanged} onToast={onToast} />);
  return { onToast, onChanged, onPatch, ...view };
};
const labels = () => [...document.querySelectorAll('[data-facts-row] [data-fact]')].map(f => f.dataset.fact);
const fact = label => document.querySelector(`[data-fact="${label}"]`);
const open = label => fireEvent.click(within(fact(label)).getByRole('button'));
beforeEach(() => {
  goalsApi.partnerDomains.mockResolvedValue({ domains: [{ id: 'd1', domain: 'zzharbor.example', confirmed: true, is_primary: true, source: 'manual' }, { id: 'd2', domain: 'harbor-benefits.example', confirmed: true, is_primary: false, source: 'manual' }], suggestions: [{ domain: 'zzh.example', source: 'sheet' }], apollo_account: null });
  goalsApi.visitorMetrics.mockResolvedValue({ start: '2026-10-16', footnote: 'Page views, not people. Tracking started Oct 16.' });
});
afterEach(() => jest.clearAllMocks());

test('A9 / A22 / A24: one strip per record - employer eight + Vertical as the ninth; partner Owner · Team · Category · Reach · Source · Touches · Next step; target without Priority; the "▾" facts follow the ruling', () => {
  const e = setup(EMPLOYER, { record: { vertical: VERTICAL }, score: 78 });
  expect(labels()).toEqual(['Owner', 'Team', 'Priority', 'Employees', 'Type', 'Source', 'Touches', 'Page views', 'Vertical']);
  expect(fact('Priority').textContent).toMatch(/P2 · 78/);
  expect(fact('Page views').textContent).toMatch(/6 this week.*active 5 of 8 weeks/);
  expect(document.querySelector('[data-facts-row]').textContent).not.toMatch(/visit/i);
  expect([...document.querySelectorAll('[data-fact-button]')].map(b => b.closest('[data-fact]').dataset.fact)).toEqual(['Owner', 'Team', 'Employees', 'Type', 'Vertical']);
  expect(editableFacts(EMPLOYER, { vertical: VERTICAL })).toEqual(['Owner', 'Team', 'Employees', 'Type', 'Vertical', 'Next step']);
  expect(document.querySelector('select')).toBeNull();
  e.unmount();
  const p = setup(PARTNER);
  expect(labels()).toEqual(['Owner', 'Team', 'Category', 'Reach', 'Source', 'Touches', 'Next step', 'Domains']);
  expect(within(fact('Category')).queryByRole('button')).toBeNull();
  expect(within(fact('Source')).queryByRole('button')).toBeNull();
  p.unmount();
  setup(TARGET);
  expect(labels()).toEqual(['Owner', 'Team', 'Employees', 'Type', 'Source', 'Touches', 'Page views']);
  expect(within(fact('Type')).queryByRole('button')).toBeNull();
});

test('Dec 10 rulings: the page-views footnote is the Page views fact\'s ⓘ; a partner\'s Domains is a fact whose Popover is the domains editor', async () => {
  const e = setup(EMPLOYER);
  const note = await waitFor(() => { const n = fact('Page views').querySelector('[data-visitor-footnote="icon"]'); expect(n).not.toBeNull(); return n; });
  expect([note.textContent, note.getAttribute('aria-label')]).toEqual(['ⓘ', 'Page views, not people. Tracking started Oct 16.']);
  expect(document.querySelectorAll('[data-visitor-footnote]')).toHaveLength(1);
  e.unmount();
  const p = setup(PARTNER);
  expect(document.querySelector('[data-visitor-footnote]')).toBeNull();
  await waitFor(() => expect(fact('Domains').textContent).toMatch(/zzharbor\.example \+1.*1 suggested/));
  expect(goalsApi.partnerDomains).toHaveBeenCalledWith('b1', 'p1');
  goalsApi.addPartnerDomain.mockResolvedValue({ domains: [{ id: 'd3', domain: 'zzh.example', confirmed: true, is_primary: true, source: 'sheet' }], suggestions: [], apollo_account: null });
  open('Domains');
  const pop = screen.getByRole('dialog', { name: 'Domains' });
  fireEvent.click(within(pop).getByRole('button', { name: 'Confirm zzh.example' }));
  await waitFor(() => expect(goalsApi.addPartnerDomain).toHaveBeenCalledWith('b1', 'p1', { domain: 'zzh.example' }));
  await waitFor(() => expect(p.onChanged).toHaveBeenCalled());
  p.unmount();
  setup(PARTNER, { canEdit: false });
  await waitFor(() => expect(fact('Domains').textContent).toMatch(/zzharbor\.example/));
  expect(within(fact('Domains')).queryByRole('button')).toBeNull();
});

test('Owner: one click = the listbox in the Popover (members with their dot + Unassigned, no Viewer); a pick saves at once, closes and offers Undo', async () => {
  goalsApi.editCompanyFields.mockResolvedValue({});
  const { onToast } = setup(EMPLOYER);
  open('Owner');
  const list = screen.getByRole('listbox', { name: 'Owner' });
  expect(list).toHaveAttribute('data-ui-popover');
  expect(within(list).getAllByRole('option').map(o => o.textContent)).toEqual(['Jack Carlson', 'Cyrus Test', 'Unassigned✓ now']);
  fireEvent.click(within(list).getByRole('option', { name: 'Cyrus Test' }));
  await waitFor(() => expect(goalsApi.editCompanyFields).toHaveBeenCalledWith('b1', 'employer', 'e1', { owner_user_id: 'u2' }));
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
  expect(onToast.mock.calls[0][0].text).toBe('Zz Elm: owner Cyrus');
  await onToast.mock.calls[0][0].undo();
  expect(goalsApi.editCompanyFields).toHaveBeenLastCalledWith('b1', 'employer', 'e1', { owner_user_id: null });
});

test('Vertical (the ninth fact): a Popover listbox - the derived row first, then the table; a pick writes with expect = the typed value on screen, one event, and the Toast\'s Undo takes that event back', async () => {
  goalsApi.setVertical.mockResolvedValue({ event: { id: 'ev9' } });
  goalsApi.undoFlow.mockResolvedValue({});
  const { onToast, onChanged } = setup(EMPLOYER, { record: { vertical: VERTICAL } });
  expect(fact('Vertical').textContent).toMatch(new RegExp(`${VERTICAL.word}.*derived · its Apollo industry`));
  open('Vertical');
  const list = screen.getByRole('listbox', { name: 'Vertical' });
  const options = within(list).getAllByRole('option');
  expect(options[0].textContent).toBe(`${VERTICAL.word} (derived)✓ now`);
  expect(options).toHaveLength(VERTICALS.length + 1);
  fireEvent.click(within(list).getByRole('option', { name: VERTICAL_WORD[VERTICALS[1]] }));
  await waitFor(() => expect(goalsApi.setVertical).toHaveBeenCalledWith('b1', { type: 'employer', id: 'e1', vertical: VERTICALS[1], expect: null }));
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
  expect(onChanged).toHaveBeenCalledTimes(1);
  expect(onToast.mock.calls[0][0].text).toBe(`Zz Elm: vertical ${VERTICAL_WORD[VERTICALS[1]]}.`);
  await onToast.mock.calls[0][0].undo();
  expect(goalsApi.undoFlow).toHaveBeenCalledWith('b1', 'ev9');
  expect(onChanged).toHaveBeenCalledTimes(2);
});

test('Team · Type: the same listboxes and writes with Undo (an employer\'s team and org type through updateOpportunity)', async () => {
  updateOpportunity.mockResolvedValue({});
  const { onToast } = setup(EMPLOYER);
  open('Team');
  fireEvent.click(within(screen.getByRole('listbox', { name: 'Team' })).getAllByRole('option')[0]);
  await waitFor(() => expect(updateOpportunity).toHaveBeenCalledWith('b1', 'e1', expect.objectContaining({ owner_team: expect.any(String) })));
  open('Type');
  fireEvent.click(within(screen.getByRole('listbox', { name: 'Type' })).getByRole('option', { name: 'Membership org' }));
  await waitFor(() => expect(updateOpportunity).toHaveBeenLastCalledWith('b1', 'e1', { org_type: 'membership' }));
  expect(typeof onToast.mock.calls[1][0].undo).toBe('function');
});

test('one-line forms: Next step (a partner) saves through PATCH /land with Undo, and its typed text outlives a press outside until it is opened again; Employees offers the research number; Reach has its two numbers', async () => {
  goalsApi.updatePartner.mockResolvedValue({});
  goalsApi.editCompanyFields.mockResolvedValue({});
  const p = setup(PARTNER, { detail: { research: { runs: [{ status: 'done', result: { reach_employees: 40000, reach_clients: 120 } }] } } });
  open('Next step');
  expect(screen.getByRole('dialog', { name: 'Next step' })).toHaveAttribute('data-ui-popover');
  const input = screen.getByRole('textbox', { name: 'Next step' });
  expect(input.value).toBe('Send the deck');
  fireEvent.change(input, { target: { value: 'Book the intro call' } });
  fireEvent.mouseDown(document.body);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(goalsApi.updatePartner).not.toHaveBeenCalled();
  open('Next step');
  expect(screen.getByRole('textbox', { name: 'Next step' }).value).toBe('Book the intro call');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(goalsApi.updatePartner).toHaveBeenCalledWith('b1', 'p1', { next_step: 'Book the intro call' }));
  await p.onToast.mock.calls[0][0].undo();
  expect(goalsApi.updatePartner).toHaveBeenLastCalledWith('b1', 'p1', { next_step: 'Send the deck' });
  open('Reach');
  expect(screen.getAllByRole('textbox').map(i => i.getAttribute('aria-label'))).toEqual(['Covers (employees)', 'Clients']);
  fireEvent.click(screen.getAllByRole('button', { name: 'Use' })[0]);
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(goalsApi.editCompanyFields).toHaveBeenCalledWith('b1', 'partner', 'p1', { reach_employees: 40000 }));
});

test('readiness rides on the fact (no owner, no size = the word and the "Needed before" title); a Viewer gets the strip with no "▾" and no buttons', () => {
  const e = setup(EMPLOYER, { steps: OPEN_STEPS });
  expect(fact('Owner').dataset.need).toBe('true');
  expect(fact('Owner').textContent).toMatch(/unassigned/);
  expect(fact('Owner').title).toBe('Needed before First touch');
  expect(fact('Employees').textContent).toMatch(/unknown/);
  expect(fact('Employees').title).toBe('Needed before First touch · Research fills it');
  e.unmount();
  setup(EMPLOYER, { canEdit: false, record: { vertical: VERTICAL } });
  expect(labels()).toHaveLength(9);
  expect(screen.queryAllByRole('button')).toHaveLength(0);
  expect(document.querySelector('[data-facts-row]').textContent).not.toMatch(/▾/);
});
