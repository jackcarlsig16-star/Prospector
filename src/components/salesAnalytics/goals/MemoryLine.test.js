import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import MemoryLine, { memoryWords } from './MemoryLine';
import { goalsApi } from './goalsApi';

jest.mock('./goalsApi', () => ({ goalsApi: { memory: jest.fn(), saveMemoryLimit: jest.fn() } }));

// sync-memory-v1 D1 - the Diagnostics memory line over invented figures. heap_limit = the whole limit V8 reports.
const RUN = { at: new Date(Date.now() - 3 * 3600e3).toISOString(), trigger: 'cron', peak_rss: 412, peak_heap_used: 113, largest: { step: 'email_counts', delta: 140 }, near_limit: null };
const SET = { can_edit: true, run: RUN, render_memory_mb: 512, heap_limit: 304, old_space: 256, old_space_asked: 256 };
const BARE = { ...SET, render_memory_mb: null, heap_limit: 2240, old_space: null, old_space_asked: null };

test('the words: peak against the typed limit, the largest step, the whole heap limit V8 reports', () => {
  expect(memoryWords(SET)).toBe('Last sync (3 h ago) peaked at 412 MB of 512 MB (80 %) · largest step email counts +140 MB · heap limit 304 MB');
  expect(memoryWords(BARE)).toBe('Last sync (3 h ago) peaked at 412 MB · largest step email counts +140 MB · heap limit 2,240 MB (not capped)');
  expect(memoryWords({ ...BARE, run: null, render_memory_mb: 512, old_space_asked: 256 })).toBe('No sync has recorded its memory yet · heap limit 2,240 MB (not capped) · capped from 512 MB at the next restart');
  expect(memoryWords({ ...SET, render_memory_mb: null, old_space_asked: null })).toMatch(/heap limit 304 MB · not capped at the next restart$/);
});

test('a run that said "heap near limit" reads so, right after its peak', () => {
  const near = 'heap near limit: live heap peaked at 190 MB of 256 MB old space';
  expect(memoryWords({ ...SET, run: { ...RUN, near_limit: near } })).toBe(`Last sync (3 h ago) peaked at 412 MB of 512 MB (80 %) · ${near} · largest step email counts +140 MB · heap limit 304 MB`);
});

test('a member who is not the owner reads the line and has no field', async () => {
  goalsApi.memory.mockResolvedValue({ ...SET, can_edit: false });
  render(<MemoryLine businessId="b1" />);
  expect(await screen.findByText(/peaked at 412 MB of 512 MB/)).toBeInTheDocument();
  expect(screen.queryByRole('textbox')).toBeNull();
});

test('the owner types the plan limit: saved on Enter as a number, cleared as null, a refusal is said', async () => {
  goalsApi.memory.mockResolvedValue(BARE);
  goalsApi.saveMemoryLimit.mockResolvedValueOnce({ ...BARE, render_memory_mb: 512, old_space_asked: 256 });
  render(<MemoryLine businessId="b1" />);
  const field = await screen.findByLabelText('Plan limit, MB');
  expect(field).toHaveValue('');
  fireEvent.change(field, { target: { value: '512' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  await waitFor(() => expect(goalsApi.saveMemoryLimit).toHaveBeenCalledWith('b1', 512));
  expect(await screen.findByText(/capped from 512 MB at the next restart/)).toBeInTheDocument();
  goalsApi.saveMemoryLimit.mockRejectedValueOnce(new Error('The plan limit is a whole number of MB, 128 to 65,536'));
  fireEvent.change(field, { target: { value: '5' } });
  fireEvent.blur(field);
  expect(await screen.findByRole('alert')).toHaveTextContent('128 to 65,536');
  goalsApi.saveMemoryLimit.mockResolvedValueOnce(BARE);
  fireEvent.change(field, { target: { value: '' } });
  fireEvent.blur(field);
  await waitFor(() => expect(goalsApi.saveMemoryLimit).toHaveBeenLastCalledWith('b1', null));
});
