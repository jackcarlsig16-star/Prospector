import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import WriteEmail from './WriteEmail';
import { goalsApi } from '../goalsApi';

// facade-v1 Stage 2 (T1, T2, T3, T10) - THE Write email modal. Made-up drafts; names and companies only.
jest.mock('../goalsApi', () => ({ goalsApi: { todayWork: jest.fn(), compose: jest.fn(), composeLint: jest.fn() } }));

const DRAFT = (over = {}) => ({ key: 'todo:t4', verb: 'draft_email', row: { text: 'Email the People team', company: { type: 'employer', id: 'c1', name: 'Cloudflare' }, person: null },
  draft: { to: { name: 'Dana Mayer', title: 'VP People', company: 'Cloudflare' }, tone: null, subject: 'A home benefit', body: 'Hi Dana,\n\nOne line.\n\nJack', lint: { ok: true, issues: 0 }, voice: 'voice profile of Jack', footer: 'our lines: about us 6 of 6', ...over.draft },
  usage: { calls: 1, cost_usd: 0.02, cap: { used: 4, max: 30 } }, steps: [], grounds: [], ...over });
const TODAY = (extra = {}) => ({ kind: 'today', key: 'todo:t4', verb: 'draft_email', title: 'Email the People team', company: 'Cloudflare', ...extra });
const modal = () => screen.queryByRole('dialog', { name: 'Write email' });
const body = () => document.querySelector('[data-write-body]');
let clip;
beforeEach(() => { jest.clearAllMocks(); clip = jest.fn().mockResolvedValue(); Object.assign(navigator, { clipboard: { writeText: clip } }); });

test('opens on Drafting… at once (Esc and the backdrop hold while the call lands), lands editable; the paid dot on Shorter · Warmer · Try again; F-5 line; Open in mail app carries no address', async () => {
  let release; goalsApi.todayWork.mockReturnValue(new Promise(r => { release = r; }));
  const onClose = jest.fn();
  render(<WriteEmail businessId="b1" target={TODAY()} onClose={onClose} />);
  expect(goalsApi.todayWork).toHaveBeenCalledWith('b1', 'todo:t4', { verb: 'draft_email' });
  expect(document.querySelector('[data-write-drafting]')).toHaveTextContent('Drafting…');
  fireEvent.keyDown(document.body, { key: 'Escape' });
  fireEvent.mouseDown(document.querySelector('[data-ui-modal-scrim]'));
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => { release(DRAFT()); });
  expect(modal()).toHaveAttribute('data-write-email', 'ready');
  expect(body()).toHaveValue('Hi Dana,\n\nOne line.\n\nJack');
  expect(document.querySelector('[data-write-to]')).toHaveTextContent('Dana Mayer · the address stays in your mail app');
  expect(document.querySelector('[data-write-wrote]')).toHaveTextContent('voice profile of Jack · our lines: about us 6 of 6');
  expect(document.querySelector('[data-write-spent]')).toHaveTextContent('One Claude call spent on this draft');
  for (const name of ['Shorter', 'Warmer', 'Try again']) expect(screen.getByRole('button', { name: `${name}, uses a Claude call` }).querySelector('[data-paid]')).not.toBeNull();
  const mail = screen.getByRole('link', { name: 'Open in mail app' });
  expect(mail.getAttribute('href')).toMatch(/^mailto:\?subject=/);
  expect(screen.queryByRole('button', { name: 'Copy + mark done' })).toBeNull();
  expect(modal().textContent).not.toMatch(/\$/);
});

test('T2: Esc / ✕ on an EDITED draft shows the one guard with Copy where Save sits; Copy closes nothing, Keep editing returns to the body, Discard closes; unedited, ✕ just closes', async () => {
  goalsApi.todayWork.mockResolvedValue(DRAFT());
  const onClose = jest.fn();
  render(<WriteEmail businessId="b1" target={TODAY()} onClose={onClose} />);
  await waitFor(() => expect(body()).not.toBeNull());
  fireEvent.change(body(), { target: { value: 'Hi Dana,\n\nEdited.\n\nJack' } });
  fireEvent.keyDown(document.body, { key: 'Escape' });
  const guard = screen.getByRole('alertdialog', { name: 'Draft not kept' });
  expect(guard).toHaveTextContent("This draft isn't kept anywhere. Copy it, or Discard.");
  fireEvent.click(within(guard).getByRole('button', { name: 'Copy' }));
  await waitFor(() => expect(clip).toHaveBeenCalledWith('Subject: A home benefit\n\nHi Dana,\n\nEdited.\n\nJack\n'));
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(within(guard).getByRole('button', { name: 'Keep editing' }));
  expect(body()).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: 'Close Write email' }));
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Discard' }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('T2: a rewrite over an edited body asks the guard first; Discard runs it with the tone; unedited, it runs at once; the calls are counted', async () => {
  goalsApi.todayWork.mockResolvedValue(DRAFT());
  render(<WriteEmail businessId="b1" target={TODAY({ person: { key: 'prospect:p1' } })} onClose={jest.fn()} />);
  await waitFor(() => expect(body()).not.toBeNull());
  fireEvent.change(body(), { target: { value: 'Edited' } });
  fireEvent.click(screen.getByRole('button', { name: 'Shorter, uses a Claude call' }));
  expect(goalsApi.todayWork).toHaveBeenCalledTimes(1);
  fireEvent.click(within(screen.getByRole('alertdialog', { name: 'Draft not kept' })).getByRole('button', { name: 'Discard' }));
  expect(goalsApi.todayWork).toHaveBeenLastCalledWith('b1', 'todo:t4', { verb: 'draft_email', tone: 'shorter', person: { key: 'prospect:p1' } });
  await waitFor(() => expect(body()).toHaveValue('Hi Dana,\n\nOne line.\n\nJack'));
  fireEvent.click(screen.getByRole('button', { name: 'Warmer, uses a Claude call' }));
  expect(goalsApi.todayWork).toHaveBeenLastCalledWith('b1', 'todo:t4', { verb: 'draft_email', tone: 'warmer', person: { key: 'prospect:p1' } });
  await waitFor(() => expect(document.querySelector('[data-write-spent]')).toHaveTextContent('3 Claude calls spent on this draft'));
});

test('T10: Copy + mark done (a to-do only) copies, closes and marks done; Copy alone closes nothing', async () => {
  goalsApi.todayWork.mockResolvedValue(DRAFT());
  const onDone = jest.fn(), onClose = jest.fn();
  render(<WriteEmail businessId="b1" target={TODAY({ onDone })} onClose={onClose} />);
  await waitFor(() => expect(body()).not.toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
  await waitFor(() => expect(clip).toHaveBeenCalledTimes(1));
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Copy + mark done' }));
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('compose source (Map, Funnel gaps, Scout): one call to the compose route, Try again only (that route takes no tone), Lint again sends the edited text; Scout\'s prefill opens with no call', async () => {
  goalsApi.compose.mockResolvedValue({ draft: { subject: 'Hello', body: 'Hi team,\n\nJack', why: 'x' }, lint: { ok: false, issues: [{ rule: 'length', detail: 'too long' }], words: 120 }, claims: [{ claim: 'c', brief_ref: 'B1' }], person: null });
  goalsApi.composeLint.mockResolvedValue({ lint: { ok: true, issues: [], words: 40 } });
  const first = render(<WriteEmail businessId="b1" target={{ kind: 'compose', type: 'employer', id: 'e1', name: 'Qubika' }} onClose={jest.fn()} />);
  await waitFor(() => expect(body()).not.toBeNull());
  expect(goalsApi.compose).toHaveBeenCalledWith('b1', 'employer', 'e1', null);
  expect(document.querySelector('[data-ui-modal-sub]')).toHaveTextContent('Draft email · Qubika');
  expect(document.querySelector('[data-write-issues]')).toHaveTextContent('Too long: too long');
  expect(screen.queryByRole('button', { name: /^Shorter/ })).toBeNull();
  expect(screen.getByRole('button', { name: 'Try again, uses a Claude call' })).toBeInTheDocument();
  fireEvent.change(body(), { target: { value: 'Shorter now' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lint again' }));
  await waitFor(() => expect(goalsApi.composeLint).toHaveBeenCalledWith('b1', { type: 'employer', id: 'e1', subject: 'Hello', body: 'Shorter now', claims: [{ claim: 'c', brief_ref: 'B1' }] }));
  await waitFor(() => expect(document.querySelector('[data-write-lint]')).toHaveTextContent('Lint: 0 issues'));
  first.unmount();
  goalsApi.compose.mockClear();
  render(<WriteEmail businessId="b1" target={{ kind: 'compose', type: 'employer', id: 'e1', name: 'Qubika', to: 'Dana Mayer', prefill: { subject: 'From Scout', body: 'Hi Dana' } }} onClose={jest.fn()} />);
  expect(goalsApi.compose).not.toHaveBeenCalled();
  expect(body()).toHaveValue('Hi Dana');
  expect(document.querySelector('[data-write-to]')).toHaveTextContent('Dana Mayer');
});

test('a failed draft says why and offers Try again (paid); a withheld draft says why', async () => {
  goalsApi.todayWork.mockResolvedValueOnce({ failed: { status: 502, error: 'The draft failed: timeout' } })
    .mockResolvedValueOnce(DRAFT({ draft: { withheld: true, reason: 'Draft withheld: it held an address or phone shape. Try again.' } }));
  render(<WriteEmail businessId="b1" target={TODAY()} onClose={jest.fn()} />);
  await waitFor(() => expect(document.querySelector('[data-write-failed]')).toHaveTextContent('The draft failed: timeout'));
  fireEvent.click(within(document.querySelector('[data-write-failed]')).getByRole('button', { name: 'Try again, uses a Claude call' }));
  await waitFor(() => expect(document.querySelector('[data-write-failed]')).toHaveTextContent('Draft withheld'));
  expect(screen.queryByRole('button', { name: 'Copy' })).toBeDisabled();
});

test('T2: a backdrop click on an EDITED draft raises the guard and never reaches the page behind (a filter stays as it was)', async () => {
  goalsApi.todayWork.mockResolvedValue(DRAFT());
  const onClose = jest.fn(), onFilter = jest.fn();
  render(<><button type="button" aria-pressed="false" onClick={onFilter} onMouseDown={onFilter}>Overdue</button><WriteEmail businessId="b1" target={TODAY()} onClose={onClose} /></>);
  await waitFor(() => expect(body()).not.toBeNull());
  fireEvent.change(body(), { target: { value: 'Hi Dana,\n\nEdited.\n\nJack' } });
  const scrim = document.querySelector('[data-ui-modal-scrim]');
  fireEvent.mouseDown(scrim); fireEvent.click(scrim);
  expect(screen.getByRole('alertdialog', { name: 'Draft not kept' })).toBeInTheDocument();
  expect(onClose).not.toHaveBeenCalled();
  expect(onFilter).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Overdue', hidden: true })).toHaveAttribute('aria-pressed', 'false');
  expect(body()).toHaveValue('Hi Dana,\n\nEdited.\n\nJack');
});
