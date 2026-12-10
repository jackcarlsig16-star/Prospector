import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import JourneyStrip, { journeyModel, nextNode, useStageMove, UNDO_STAGE_MS } from './JourneyStrip';
import { goalsApi } from './goalsApi';

jest.mock('./goalsApi', () => ({ goalsApi: { partnerUndo: jest.fn(), advanceStage: jest.fn(), companyDetail: jest.fn() } }));

// facade-v1 A12-A14 - the Journey band over invented companies: done / now / next in each node's name (never color
// alone); ONLY the next node is a control; a click asks once with the confirm card and writes through the one stage
// route with expect; a stale screen swaps the card for the one-button stale card; Undo for 2 minutes.
const EMP = { type: 'employer', id: 'o1', name: 'Zz Elm', stage: 'contacted' };
const PARTNER = { type: 'partner', id: 'p1', name: 'Zz Harbor', stage: 'replied', category: '2. Brokers & PEOs' };
const TARGET = { type: 'target', id: 't1', name: 'Zz Quarry', stage: 'researching' };
const detail = (stage, history = []) => ({ record: { stage }, stage_history: history });
const strip = (row, d, props = {}) => {
  const p = { onMove: jest.fn(), onAddToPipeline: jest.fn(), ...props };
  const view = render(<JourneyStrip row={row} detail={d} canEdit {...p} />);
  return { ...p, ...view };
};
// the strip wired to the one stage write, as the window wires it
function Wired({ row, stage, p }) {
  const mover = useStageMove({ businessId: 'b1', row, stage, onPatch: p.onPatch, onChanged: p.onChanged, onToast: p.onToast });
  return <><JourneyStrip row={row} detail={detail(stage)} canEdit onMove={mover.request} onAddToPipeline={p.onAddToPipeline} />{mover.card}<button type="button" onClick={() => mover.request(p.jump)}>jump</button></>;
}
const wired = (row, stage = row.stage, over = {}) => {
  const p = { onPatch: jest.fn(), onChanged: jest.fn(), onToast: jest.fn(), onAddToPipeline: jest.fn(), jump: 'target', ...over };
  render(<Wired row={row} stage={stage} p={p} />);
  return p;
};
const states = () => [...document.querySelectorAll('[data-node]')].map(li => `${li.dataset.node}:${li.dataset.state}`);
afterEach(() => jest.clearAllMocks());

test('journeyModel + nextNode: the eight employer nodes (Researched from the research run, Client from the client status, Contract on Verbal); the next node skips Researched, is never Client, and is nothing from a side lane', () => {
  const m = journeyModel('employer', 'contacted', [{ stage: 'target', at: '2026-10-21T19:00:00Z' }, { stage: 'contacted', at: '2026-10-24T19:00:00Z' }], { research: null, client: null });
  expect(m.nodes.map(n => `${n.label}:${n.state}`)).toEqual(['Target:done', 'Researched:later', 'Contacted:now', 'Replied:later', 'Meeting:later', 'Pilot:later', 'Verbal:later', 'Client:later']);
  expect(m.nodes[0].at).toBe('Oct 21');
  expect(nextNode(m, 'employer').node.id).toBe('responded');
  const contract = journeyModel('employer', 'contract', [], null);
  expect(contract.nodes.find(n => n.id === 'verbal')).toMatchObject({ state: 'now', sub: 'contract' });
  expect(nextNode(journeyModel('employer', 'verbal', [], null), 'employer')).toBeNull();
  expect(nextNode(journeyModel('employer', 'lost', [], null), 'employer')).toBeNull();
  expect(nextNode(journeyModel('target', 'researching', [], null), 'target')).toMatchObject({ opens: 'add', node: { id: 'researched' } });
  const p = journeyModel('partner', 'replied', [], null);
  expect(p.nodes.some(n => n.id === 'researched')).toBe(false);
  expect(nextNode(p, 'partner').node.id).toBe('meeting_set');
  expect(nextNode(journeyModel('partner', 'paused', [], null), 'partner')).toBeNull();
});

test('A12: only the next node is a control (dashed, "click to move"); done and now read in their names; Researched and Client are never triggers', () => {
  const p = strip(EMP, detail('contacted', [{ stage: 'target', at: '2026-10-21T19:00:00Z' }, { stage: 'contacted', at: '2026-10-24T19:00:00Z' }]), { flow: { research: { created_at: '2026-10-22T19:00:00Z' }, client: null } });
  expect(states()).toEqual(['target:done', 'researched:done', 'contacted:now', 'responded:later', 'meeting:later', 'proposal_pilot:later', 'verbal:later', 'launched:later']);
  const buttons = within(screen.getByRole('group', { name: 'Journey' })).getAllByRole('button');
  expect(buttons).toHaveLength(1);
  expect(buttons[0]).toHaveAccessibleName('Move Zz Elm to Replied');
  expect(buttons[0].textContent).toMatch(/click to move/);
  expect(buttons[0].closest('[data-node]').dataset.next).toBe('true');
  expect(screen.getByRole('img', { name: 'Target, done Oct 21' })).toBeInTheDocument();
  expect(screen.getByRole('img', { name: 'Contacted, now' })).toBeInTheDocument();
  expect(document.querySelector('[data-node="contacted"]')).toHaveAttribute('aria-current', 'step');
  fireEvent.click(buttons[0]);
  expect(p.onMove).toHaveBeenCalledWith('responded');
});

test('a target\'s next node opens Add to pipeline; a side lane and a Viewer get no control; a phone shows the current step, one "Move to" button and "Step n of 8"', () => {
  const t = strip(TARGET, detail('researching'));
  fireEvent.click(screen.getByRole('button', { name: /add Zz Quarry to the pipeline/ }));
  expect(t.onAddToPipeline).toHaveBeenCalledTimes(1);
  expect(t.onMove).not.toHaveBeenCalled();
  t.unmount();
  const lost = strip(EMP, detail('lost'));
  expect(screen.queryAllByRole('button')).toHaveLength(0);
  expect(document.querySelector('[data-journey-hint]').textContent).toBe('Lost · More › Jump to stage brings it back');
  lost.unmount();
  const viewer = render(<JourneyStrip row={EMP} detail={detail('contacted')} canEdit={false} onMove={jest.fn()} />);
  expect(screen.queryAllByRole('button')).toHaveLength(0);
  expect(document.querySelector('[data-journey-hint]')).toBeNull();
  viewer.unmount();
  const ph = strip(EMP, detail('contacted', [{ stage: 'contacted', at: '2026-10-24T19:00:00Z' }]), { phone: true });
  expect(document.querySelector('[data-journey-track]')).toBeNull();
  expect(screen.getByText('✓ Contacted · Oct 24')).toBeInTheDocument();
  expect(screen.getByText(/Step 3 of 8/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Move to Replied' }));
  expect(ph.onMove).toHaveBeenCalledWith('responded');
});

test('A13: a Journey click asks once with the confirm card; Cancel writes nothing; Move writes through the one stage route with expect = the stage shown, patches the row, and the Toast offers Undo for 2 minutes on the same route', async () => {
  goalsApi.advanceStage.mockResolvedValue({ before: 'contacted', after: 'responded' });
  const p = wired(EMP);
  fireEvent.click(screen.getByRole('button', { name: 'Move Zz Elm to Replied' }));
  const card = screen.getByRole('dialog', { name: 'Move Zz Elm to Replied?' });
  expect(card.dataset.stageCard).toBe('confirm');
  expect(card.textContent).toMatch(/Contacted → Replied.*dated today.*You can undo it for 2 minutes\./);
  expect(within(card).getAllByRole('button').map(b => b.textContent)).toEqual(['Confirm ↵', 'Cancel esc']);
  expect(goalsApi.advanceStage).not.toHaveBeenCalled();
  fireEvent.click(within(card).getByRole('button', { name: /^Cancel/ }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(goalsApi.advanceStage).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Move Zz Elm to Replied' }));
  fireEvent.click(screen.getByRole('button', { name: /^Confirm/ }));
  await waitFor(() => expect(goalsApi.advanceStage).toHaveBeenCalledWith('b1', 'employer', 'o1', 'contacted', 'responded', false));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(p.onPatch).toHaveBeenCalledWith(expect.objectContaining({ stage: 'responded' }));
  expect(p.onChanged).toHaveBeenCalledTimes(1);
  const said = p.onToast.mock.calls[0][0];
  expect([said.text, said.ms, UNDO_STAGE_MS]).toEqual(['Zz Elm: Replied.', 120000, 120000]);
  await said.undo();
  expect(goalsApi.advanceStage).toHaveBeenLastCalledWith('b1', 'employer', 'o1', 'responded', 'contacted', true);
  expect(p.onPatch).toHaveBeenLastCalledWith(expect.objectContaining({ stage: 'contacted' }));
});

test('A14: a stale screen (409) swaps the card for the stale one - who moved it where, "Nothing was written.", one button that reloads the card; no row patch, no Toast', async () => {
  goalsApi.advanceStage.mockRejectedValue(Object.assign(new Error('This changed elsewhere - refresh'), { status: 409 }));
  goalsApi.companyDetail.mockResolvedValue({ record: { stage: 'meeting' }, stage_history: [{ stage: 'contacted', at: '2026-10-24T19:00:00Z' }, { stage: 'meeting', at: '2026-11-03T19:00:00Z', by: 'Cyrus Test' }] });
  const p = wired(EMP);
  fireEvent.click(screen.getByRole('button', { name: 'Move Zz Elm to Replied' }));
  fireEvent.click(screen.getByRole('button', { name: /^Confirm/ }));
  const card = await screen.findByRole('dialog', { name: 'Zz Elm changed while this was open' });
  expect(card.dataset.stageCard).toBe('stale');
  expect(card.textContent).toMatch(/Cyrus moved it to Meeting on Nov 3\. Nothing was written\./);
  expect(within(card).getAllByRole('button').map(b => b.textContent)).toEqual(['Reload the card ↵']);
  expect(p.onPatch).not.toHaveBeenCalled();
  expect(p.onToast).not.toHaveBeenCalled();
  fireEvent.click(within(card).getByRole('button', { name: /^Reload the card/ }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(p.onChanged).toHaveBeenCalledTimes(1);
});

test('More › Jump to stage uses the same card and route: a stage behind says "back" and sends allow_backward; another error stays on the card', async () => {
  goalsApi.advanceStage.mockRejectedValueOnce(Object.assign(new Error('target is not ahead of contacted'), { status: 409 })).mockResolvedValue({ before: 'contacted', after: 'target' });
  const p = wired(EMP, 'contacted', { jump: 'target' });
  fireEvent.click(screen.getByRole('button', { name: 'jump' }));
  const card = screen.getByRole('dialog', { name: 'Move Zz Elm back to Target?' });
  fireEvent.click(within(card).getByRole('button', { name: /^Confirm/ }));
  expect(await within(card).findByRole('alert')).toHaveTextContent('target is not ahead of contacted');
  expect(goalsApi.advanceStage).toHaveBeenCalledWith('b1', 'employer', 'o1', 'contacted', 'target', true);
  fireEvent.click(within(card).getByRole('button', { name: /^Confirm/ }));
  await waitFor(() => expect(p.onToast).toHaveBeenCalledWith(expect.objectContaining({ text: 'Zz Elm: Target.' })));
});

test('a partner moves on the same route (its own steps, no Researched node) and its Undo is the partner undo of the event', async () => {
  goalsApi.advanceStage.mockResolvedValue({ before: 'replied', after: 'meeting_set', event: { id: 'ev1' } });
  goalsApi.partnerUndo.mockResolvedValue({});
  const p = wired(PARTNER);
  expect(document.querySelector('[data-node="researched"]')).toBeNull();
  fireEvent.click(within(screen.getByRole('group', { name: 'Journey' })).getByRole('button'));
  fireEvent.click(screen.getByRole('button', { name: /^Confirm/ }));
  await waitFor(() => expect(goalsApi.advanceStage).toHaveBeenCalledWith('b1', 'partner', 'p1', 'replied', 'meeting_set', false));
  await waitFor(() => expect(p.onToast).toHaveBeenCalled());
  await p.onToast.mock.calls[0][0].undo();
  expect(goalsApi.partnerUndo).toHaveBeenCalledWith('b1', 'p1', 'ev1');
});
