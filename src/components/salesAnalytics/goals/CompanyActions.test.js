import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CompanyActions from './CompanyActions';
import { goalsApi } from './goalsApi';
import { SCOUT_CAPTURE } from '../../scout/scoutActions';

jest.mock('./goalsApi', () => ({ goalsApi: { runCompanyResearch: jest.fn(), checkCompanyApollo: jest.fn(), recomputeScores: jest.fn(), rejectTarget: jest.fn(), bringBack: jest.fn(), undoFlow: jest.fn(), addToPipeline: jest.fn(), copyBundle: jest.fn(), bookMeeting: jest.fn(), markContacted: jest.fn() } }));
jest.mock('../pipelineApi', () => ({ updateOpportunity: jest.fn() }));
jest.mock('../huddleApi', () => ({ updateProspect: jest.fn() }));

// facade-v1 A3-A8 - the ONE actions row over invented companies: no groups, no ⋯ menu, each action one trigger; More ▾
// is one Popover by record with the destructive items under a hairline; Jump to stage swaps More's rows in place and
// every stage pick goes to the window's one stage write; N / T / C / E are the buttons' shortcuts and there is no R.
const EMPLOYER = { type: 'employer', id: 'e1', name: 'Zz Elm', stage: 'contacted', domain: 'zzelm.example' };
const PARTNER = { type: 'partner', id: 'p1', name: 'Zz Harbor', stage: 'replied', category: '2. Brokers & PEOs' };
const TARGET = { type: 'target', id: 't1', name: 'Zz Quarry', stage: 'proposed' };
const VISITOR = { type: 'visitor', id: 'v1', name: 'Zz Visit' };
const setup = (row, over = {}) => {
  const p = { onModal: jest.fn(), onStage: jest.fn(), onChanged: jest.fn(), onToast: jest.fn(), onConvert: jest.fn(), onClose: jest.fn(), edits: { busy: '', saveDomain: jest.fn(() => Promise.resolve(true)) }, ...over };
  const view = render(
    <aside data-center-window="window" tabIndex={-1} data-testid="win">
      <input aria-label="Some other field" />
      <CompanyActions businessId="b1" row={row} stage={row.stage} {...p} />
    </aside>,
  );
  return { ...p, ...view };
};
const row = () => [...document.querySelectorAll('[data-actions-row] > button')].map(b => b.dataset.action);
const more = () => [...document.querySelectorAll('[data-more]')].map(b => b.dataset.more);
const openMore = () => fireEvent.click(document.querySelector('[data-action="more"]'));
afterEach(() => jest.clearAllMocks());

test('A3: one row, no groups and no ⋯ menu - employer Note · To-do · + Decision maker | Draft email ● · Research ● | Make client · More ▾; the paid dot on the two paid buttons only', () => {
  setup(EMPLOYER);
  expect(row()).toEqual(['note', 'todo', 'contact', 'draft', 'research', 'client', 'more']);
  expect(document.querySelector('[data-action-group]')).toBeNull();
  expect(screen.queryAllByRole('group')).toHaveLength(0);
  expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  expect(document.querySelector('[data-action="contact"]').textContent).toMatch(/^\+ Decision maker/);
  expect([...document.querySelectorAll('[data-paid]')].map(d => d.closest('button').dataset.action)).toEqual(['draft', 'research']);
  expect(screen.queryByText(/Log call|Book meeting|They replied|Mark contacted|generated/)).toBeNull();
});

test('A22 / A24 / A6: a partner says + Contact and has no Make client; a target promotes with the honest label; a row with no record copies a prompt (no dot) and adds to the pipeline; a client has no Make client', () => {
  const p = setup(PARTNER);
  expect(row()).toEqual(['note', 'todo', 'contact', 'draft', 'research', 'more']);
  expect(document.querySelector('[data-action="contact"]').textContent).toMatch(/^\+ Contact/);
  p.unmount();
  const t = setup(TARGET);
  expect(row()).toEqual(['note', 'todo', 'draft', 'research', 'contacted', 'more']);
  expect(document.querySelector('[data-action="contacted"]').textContent).toBe('Add as employer + mark contacted');
  t.unmount();
  const v = setup(VISITOR);
  expect(row()).toEqual(['note', 'todo', 'draft', 'research', 'add', 'more']);
  expect(document.querySelector('[data-action="draft"]').textContent).toMatch(/^Copy email prompt/);
  expect(document.querySelector('[data-action="draft"] [data-paid]')).toBeNull();
  v.unmount();
  setup(EMPLOYER, { isClient: true });
  expect(row()).not.toContain('client');
});

test('A7: More ▾ by record - the free items, a hairline, the destructive ones; Edit details and Source open their modal; a deprioritized record reads Bring back', () => {
  const e = setup(EMPLOYER, { source: { source_kind: 'partner_referral', partner_name: 'Zz Hub' } });
  openMore();
  expect(screen.getByRole('menu', { name: 'More' })).toBeInTheDocument();
  expect(more()).toEqual(['call', 'source', 'website', 'jump', 'edit', 'recompute', 'apollo', 'deprioritize', 'lost']);
  expect(document.querySelector('[data-more-menu] hr')).not.toBeNull();
  expect(document.querySelector('[data-more="lost"]').dataset.danger).toBe('true');
  fireEvent.click(document.querySelector('[data-more="edit"]'));
  expect(e.onModal).toHaveBeenCalledWith('edit');
  expect(screen.queryByRole('menu')).toBeNull();
  openMore();
  fireEvent.click(document.querySelector('[data-more="source"]'));
  expect(e.onModal).toHaveBeenCalledWith('source');
  e.unmount();
  const p = setup(PARTNER);
  openMore();
  expect(more()).toEqual(['touch', 'referral', 'referred-client', 'book', 'source', 'jump', 'recompute', 'apollo', 'deprioritize']);
  expect(document.querySelector('[data-more="call"]')).toBeNull();
  expect(document.querySelector('[data-more="referral"]').textContent).toMatch(/^Add referred company/);
  expect(document.querySelector('[data-more="book"]').textContent).toBe('Book check-innext step + to-do');
  fireEvent.click(document.querySelector('[data-more="referred-client"]'));
  expect(p.onModal).toHaveBeenCalledWith('client', { preset: { source_kind: 'partner_referral', source_partner_id: 'p1' } });
  p.unmount();
  const t = setup(TARGET);
  openMore();
  expect(more()).toEqual(['source', 'website', 'recompute', 'apollo', 'reject']);
  t.unmount();
  setup(EMPLOYER, { fit: { level: 'deprioritized' } });
  openMore();
  expect(more()).toEqual(['call', 'source', 'website', 'jump', 'edit', 'recompute', 'apollo', 'bring_back', 'lost']);
});

test('A8 + the one stage control: Jump to stage swaps More\'s rows in place (a back row, the path, a hairline, the side lanes; now is marked and inert); a pick and Mark lost both go to onStage', () => {
  const e = setup(EMPLOYER);
  openMore();
  fireEvent.click(document.querySelector('[data-more="jump"]'));
  expect(screen.getByRole('menu', { name: 'Jump to stage' })).toBeInTheDocument();
  expect(document.querySelectorAll('[data-ui-popover]')).toHaveLength(1);
  const stages = [...document.querySelectorAll('[data-jump]')];
  expect(stages.map(s => s.dataset.jump)).toEqual(['target', 'contacted', 'responded', 'meeting', 'proposal_pilot', 'verbal', 'contract', 'launched', 'lost', 'nurture', 'on_hold']);
  expect(document.querySelector('[data-jump="contacted"]')).toBeDisabled();
  expect(document.querySelector('[data-jump="contacted"]').textContent).toMatch(/✓ now/);
  expect(document.querySelector('[data-jump="nurture"]').textContent).toMatch(/side lane/);
  fireEvent.click(screen.getByRole('menuitem', { name: /Jump to stage/ }));
  expect(more()).toContain('jump');
  fireEvent.click(document.querySelector('[data-more="jump"]'));
  fireEvent.click(document.querySelector('[data-jump="meeting"]'));
  expect(e.onStage).toHaveBeenCalledWith('meeting');
  expect(screen.queryByRole('menu')).toBeNull();
  openMore();
  fireEvent.click(document.querySelector('[data-more="lost"]'));
  expect(e.onStage).toHaveBeenLastCalledWith('lost');
});

test('shortcuts: N / C / E press the row\'s buttons, T opens Quick capture with the company filled in; there is no R; never from a field, with a modifier or while a popover is open', async () => {
  const e = setup(EMPLOYER);
  const win = screen.getByTestId('win');
  const got = [];
  const onCapture = ev => got.push(ev.detail);
  window.addEventListener(SCOUT_CAPTURE, onCapture);
  fireEvent.keyDown(win, { key: 'n' });
  expect(e.onModal).toHaveBeenLastCalledWith('note');
  fireEvent.keyDown(win, { key: 'C' });
  expect(e.onModal).toHaveBeenLastCalledWith('contact');
  fireEvent.keyDown(win, { key: 'e' });
  expect(e.onModal).toHaveBeenLastCalledWith('write');
  fireEvent.keyDown(win, { key: 't' });
  await waitFor(() => expect(got).toEqual([{ businessId: 'b1', origin: 'card', link: { type: 'employer', id: 'e1' } }]));
  window.removeEventListener(SCOUT_CAPTURE, onCapture);
  const calls = e.onModal.mock.calls.length;
  fireEvent.keyDown(win, { key: 'r' });
  expect(goalsApi.runCompanyResearch).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByLabelText('Some other field'), { key: 'n' });
  fireEvent.keyDown(win, { key: 'n', metaKey: true });
  openMore();
  fireEvent.keyDown(win, { key: 'n' });
  expect(e.onModal).toHaveBeenCalledTimes(calls);
});

test('Research spends on its click only and says where it lands (no Undo); Recompute score is in More; Website is a one-line Popover that saves through the edits', async () => {
  goalsApi.runCompanyResearch.mockResolvedValue({});
  goalsApi.recomputeScores.mockResolvedValue({});
  const e = setup(EMPLOYER);
  expect(goalsApi.runCompanyResearch).not.toHaveBeenCalled();
  fireEvent.click(document.querySelector('[data-action="research"]'));
  await waitFor(() => expect(e.onToast).toHaveBeenCalledWith({ text: 'Research started on Zz Elm. It lands in Intel.' }));
  expect(goalsApi.runCompanyResearch).toHaveBeenCalledWith('b1', 'employer', 'e1');
  openMore();
  fireEvent.click(document.querySelector('[data-more="recompute"]'));
  await waitFor(() => expect(goalsApi.recomputeScores).toHaveBeenCalledWith('b1', { type: 'employer', id: 'e1' }));
  openMore();
  fireEvent.click(document.querySelector('[data-more="website"]'));
  const input = screen.getByRole('textbox', { name: 'Website' });
  expect(input.value).toBe('zzelm.example');
  fireEvent.change(input, { target: { value: 'elm.example' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save website' }));
  await waitFor(() => expect(e.edits.saveDomain).toHaveBeenCalledWith('elm.example'));
  await waitFor(() => expect(document.querySelector('[data-ui-popover]')).toBeNull());
});

test('A30: on a phone the third set moves into More; axe: the row and its open menu have 0 violations', async () => {
  const axe = require('axe-core');
  const { container } = setup(EMPLOYER, { phone: true });
  expect(row()).toEqual(['note', 'todo', 'draft', 'research', 'more']);
  openMore();
  expect(more()).toEqual(['call', 'contact', 'client', 'source', 'website', 'jump', 'edit', 'recompute', 'apollo', 'deprioritize', 'lost']);
  const r = await axe.run(container.ownerDocument.body, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } }, resultTypes: ['violations'] });
  expect(r.violations.map(v => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
});

test('Dec 10 rulings, choice 2: an employer\'s More leads with Log call - a call touch through the mark-contacted write, with Undo', async () => {
  goalsApi.markContacted.mockResolvedValue({ stage: { before: 'contacted', after: 'contacted' }, todo: { event_id: 'te1' } });
  const e = setup(EMPLOYER);
  openMore();
  expect(document.querySelector('[data-more="call"]').textContent).toBe('Log calla call touch');
  fireEvent.click(document.querySelector('[data-more="call"]'));
  await waitFor(() => expect(goalsApi.markContacted).toHaveBeenCalledWith('b1', 'employer', EMPLOYER.id, { touch_type: 'call' }));
  await waitFor(() => expect(e.onToast).toHaveBeenCalledWith(expect.objectContaining({ text: `${EMPLOYER.name} call logged`, undo: expect.any(Function) })));
});
