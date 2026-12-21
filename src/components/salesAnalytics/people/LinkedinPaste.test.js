import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import LinkedinPaste, { LinkedinReplies } from './LinkedinPaste';
import { ToastHost } from '../../../ui/overlay/Toast';
import { goalsApi } from '../goals/goalsApi';

jest.mock('../goals/goalsApi', () => ({ goalsApi: { linkedinPlan: jest.fn(), linkedinFile: jest.fn(), linkedinUndo: jest.fn(), linkedinReplies: jest.fn(), linkedinReplyClass: jest.fn() } }));

const PERSON = { key: 'person:p1', name: 'Morgan Ellis' };
const PLAN = {
  ok: true, person: PERSON, company: { key: 'employer:e1', name: 'Northwind Media' }, thread_name: 'Morgan Ellis', name_differs: false,
  turns: [{ who: 'us', direction: 'out', when: '2026-12-15T18:42:00.000Z', day: '2026-12-15', already: false },
    { who: 'them', direction: 'in', when: '2026-12-17T21:05:00.000Z', day: '2026-12-17', already: false, class: 'positive', note: 'Can you send a few dates?', asks_for_time: true, reply_filed: false }],
  counts: { touches: 2, replies: 1, skipped: 0 }, todo: { text: 'Reply with dates — Morgan Ellis, Northwind Media', due: '2026-12-18' }, profile: false,
  title: 'File 2 LinkedIn touches and 1 reply on Morgan Ellis at Northwind Media? Undo for 15 s',
};
afterEach(() => jest.clearAllMocks());
const paste = text => fireEvent.change(screen.getByLabelText('LinkedIn thread'), { target: { value: text } });

test('paste → the one confirm card → File → the Toast with Undo; nothing is filed before Confirm', async () => {
  goalsApi.linkedinPlan.mockResolvedValue(PLAN);
  goalsApi.linkedinFile.mockResolvedValue({ batch_id: 'b-1', text: 'Filed 2 LinkedIn touches and 1 reply on Morgan Ellis · 1 to-do added' });
  goalsApi.linkedinUndo.mockResolvedValue({});
  const onClose = jest.fn(), onChanged = jest.fn();
  render(<><ToastHost /><LinkedinPaste businessId="b1" person={PERSON} onClose={onClose} onChanged={onChanged} /></>);
  paste('Tuesday\nJordan Rivers sent the following message at 10:42 AM\nHi');
  fireEvent.click(screen.getByRole('button', { name: 'Review' }));
  expect(await screen.findByText('File 2 LinkedIn touches and 1 reply on Morgan Ellis at Northwind Media? Undo for 15 s')).toBeInTheDocument();
  expect(goalsApi.linkedinPlan).toHaveBeenCalledWith('b1', 'person:p1', { text: 'Tuesday\nJordan Rivers sent the following message at 10:42 AM\nHi' });
  expect(screen.getByText('LinkedIn message')).toBeInTheDocument();
  expect(screen.getByText('touch + reply · Positive')).toBeInTheDocument();
  expect(screen.getByText('Reply with dates — Morgan Ellis, Northwind Media')).toBeInTheDocument();
  expect(goalsApi.linkedinFile).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /^File/ }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(goalsApi.linkedinFile).toHaveBeenCalledWith('b1', 'person:p1', expect.objectContaining({ origin: 'manual' }));
  expect(await screen.findByText('Filed 2 LinkedIn touches and 1 reply on Morgan Ellis · 1 to-do added')).toBeInTheDocument();
  expect(screen.getByText('15 s')).toBeInTheDocument();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Undo' })); });
  expect(goalsApi.linkedinUndo).toHaveBeenCalledWith('b1', 'b-1');
  expect(onChanged).toHaveBeenCalledTimes(2);
});

test('the fields come first and work alone: They replied · date · note; a reply needs its note; a thread already filed cannot be filed again', async () => {
  render(<LinkedinPaste businessId="b1" person={PERSON} onClose={jest.fn()} />);
  const form = screen.getByRole('dialog');
  expect(form.querySelector('[role="group"]').compareDocumentPosition(screen.getByLabelText('LinkedIn thread')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Review' })).toBeEnabled();
  expect(screen.getByLabelText('Note')).toBeDisabled();
  fireEvent.click(screen.getByLabelText('They replied'));
  expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Asked for dates' } });
  goalsApi.linkedinPlan.mockResolvedValueOnce({ ...PLAN, counts: { touches: 0, replies: 0, skipped: 1 }, todo: null, title: 'Nothing new to file on Morgan Ellis at Northwind Media — this thread is already here', turns: [{ ...PLAN.turns[1], already: true, reply_filed: true }] });
  fireEvent.click(screen.getByRole('button', { name: 'Review' }));
  expect(await screen.findByText(/Nothing new to file/)).toBeInTheDocument();
  expect(goalsApi.linkedinPlan.mock.calls[0][2]).toEqual({ manual: [expect.objectContaining({ who: 'them', note: 'Asked for dates' })] });
  expect(screen.getByText('already filed · skipped')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^File/ })).toBeDisabled();
});

test('a paste that is not a thread says so; the fields are still there once the box is cleared', async () => {
  goalsApi.linkedinPlan.mockResolvedValueOnce({ ok: false, reason: "That doesn't read as a copied LinkedIn thread — fill in the fields instead." });
  render(<LinkedinPaste businessId="b1" person={PERSON} onClose={jest.fn()} />);
  paste('she said yes');
  expect(screen.getByLabelText('They replied')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Review' }));
  expect(await screen.findByRole('alert')).toHaveTextContent("That doesn't read as a copied LinkedIn thread");
  paste('');
  expect(screen.getByLabelText('They replied')).toBeEnabled();
});

test('the reply class is a pill with its word; a Member changes it, a Viewer reads it', async () => {
  const reply = { id: 'r1', replied_at: '2026-12-17T21:05:00.000Z', class: 'positive', note: 'Can you send a few dates?' };
  goalsApi.linkedinReplies.mockResolvedValue({ replies: [reply] });
  goalsApi.linkedinReplyClass.mockResolvedValue({ reply: { ...reply, class: 'neutral' } });
  const { unmount } = render(<LinkedinReplies businessId="b1" personKey="person:p1" canEdit />);
  const pill = await screen.findByLabelText('Reply class');
  expect(pill).toHaveValue('positive');
  fireEvent.change(pill, { target: { value: 'neutral' } });
  await waitFor(() => expect(screen.getByLabelText('Reply class')).toHaveValue('neutral'));
  expect(goalsApi.linkedinReplyClass).toHaveBeenCalledWith('b1', 'r1', 'neutral');
  unmount();
  render(<LinkedinReplies businessId="b1" personKey="person:p1" canEdit={false} />);
  expect(await screen.findByText('Positive')).toBeInTheDocument();
  expect(screen.queryByLabelText('Reply class')).not.toBeInTheDocument();
});
