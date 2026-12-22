import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import MemoryLine, { memoryWords } from './MemoryLine';
import { goalsApi } from './goalsApi';

jest.mock('./goalsApi', () => ({ goalsApi: { memory: jest.fn(), saveMemoryLimit: jest.fn() } }));

// sync-memory-v1 D1 - the Diagnostics memory line over invented figures.
const RUN = { at: new Date(Date.now() - 3 * 3600e3).toISOString(), trigger: 'cron', peak_rss: 412, peak_heap_used: 113, largest: { step: 'email_counts', delta: 140 } };
const SET = { can_edit: true, run: RUN, render_memory_mb: 512, heap_limit: 307, heap_limit_asked: 307 };

test('the words: peak against the typed limit, the largest step, the heap limit in force', () => {
  expect(memoryWords(SET)).toBe('Last sync (3 h ago) peaked at 412 MB of 512 MB (80 %) · largest step email counts +140 MB · heap limit 307 MB');
  expect(memoryWords({ ...SET, render_memory_mb: null, heap_limit: null, heap_limit_asked: null })).toBe('Last sync (3 h ago) peaked at 412 MB · largest step email counts +140 MB · no heap limit');
  expect(memoryWords({ ...SET, run: null, heap_limit: null })).toBe('No sync has recorded its memory yet · no heap limit · 307 MB at the next restart');
  expect(memoryWords({ ...SET, render_memory_mb: null, heap_limit_asked: null })).toMatch(/heap limit 307 MB · none at the next restart$/);
});

test('a member who is not the owner reads the line and has no field', async () => {
  goalsApi.memory.mockResolvedValue({ ...SET, can_edit: false });
  render(<MemoryLine businessId="b1" />);
  expect(await screen.findByText(/peaked at 412 MB of 512 MB/)).toBeInTheDocument();
  expect(screen.queryByRole('textbox')).toBeNull();
});

test('the owner types the plan limit: saved on Enter as a number, cleared as null, a refusal is said', async () => {
  goalsApi.memory.mockResolvedValue({ ...SET, render_memory_mb: null, heap_limit: null, heap_limit_asked: null });
  goalsApi.saveMemoryLimit.mockResolvedValueOnce({ ...SET, heap_limit: null });
  render(<MemoryLine businessId="b1" />);
  const field = await screen.findByLabelText('Plan limit, MB');
  expect(field).toHaveValue('');
  fireEvent.change(field, { target: { value: '512' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  await waitFor(() => expect(goalsApi.saveMemoryLimit).toHaveBeenCalledWith('b1', 512));
  expect(await screen.findByText(/307 MB at the next restart/)).toBeInTheDocument();
  goalsApi.saveMemoryLimit.mockRejectedValueOnce(new Error('The plan limit is a whole number of MB, 128 to 65,536'));
  fireEvent.change(field, { target: { value: '5' } });
  fireEvent.blur(field);
  expect(await screen.findByRole('alert')).toHaveTextContent('128 to 65,536');
  goalsApi.saveMemoryLimit.mockResolvedValueOnce({ ...SET, render_memory_mb: null, heap_limit_asked: null });
  fireEvent.change(field, { target: { value: '' } });
  fireEvent.blur(field);
  await waitFor(() => expect(goalsApi.saveMemoryLimit).toHaveBeenLastCalledWith('b1', null));
});
