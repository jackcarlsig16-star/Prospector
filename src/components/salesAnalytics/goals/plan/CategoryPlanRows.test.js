import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CategoryPlanRows from './CategoryPlanRows';
import { goalsApi } from '../goalsApi';
import { ToastHost } from '../../../../ui/overlay/Toast';

jest.mock('../goalsApi', () => ({ goalsApi: { categoryStart: jest.fn(), saveCategoryStart: jest.fn(), undoCategoryStart: jest.fn(), planCategoryTargets: jest.fn(), actCategoryTargets: jest.fn(), undoCategoryImport: jest.fn() } }));

// category-scorecard-v1 Stage 3 - Settings › Plan's two category rows over invented replies. 0 network.
const PLAN = { counts: { file_rows: 3, rows: 3, new: 3, changed: 0, unchanged: 0, kept_typed: 0, unmapped: 1, lives: 0 }, line: '3 rows · 3 new · 0 changed · 0 unchanged · 1 unmapped', writes: 3, unmapped: ['Carriers'], lives: [], from_month: 0, applied: false };
beforeEach(() => {
  goalsApi.categoryStart.mockResolvedValue({ value: null, plan_week: '2027-01-04', last: null });
  goalsApi.saveCategoryStart.mockResolvedValue({ saved: { category_scorecard_start: '2026-12-14' }, event_id: 'e1' });
  goalsApi.undoCategoryStart.mockResolvedValue({ undone: 'e1' });
  goalsApi.planCategoryTargets.mockResolvedValue(PLAN);
  goalsApi.actCategoryTargets.mockResolvedValue({ ...PLAN, applied: true, written: 3, event: { id: 'e2' } });
  goalsApi.undoCategoryImport.mockResolvedValue({ undone: 'e2' });
});
afterEach(() => jest.clearAllMocks());
const mount = (isOwner = true) => render(<><CategoryPlanRows businessId="b1" isOwner={isOwner} /><ToastHost /></>);

test('Start: empty reads the first plan week; a day that is not a Monday is refused before any save; a Monday saves with Undo', async () => {
  mount();
  const input = await screen.findByLabelText('Start');
  expect(document.querySelector('[data-row="category_scorecard_start"] [data-row-changed]')).toHaveTextContent('first plan week Jan 4, 2027 · never changed');
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  fireEvent.change(input, { target: { value: '2026-12-15' } });
  expect(screen.getByRole('alert')).toHaveTextContent('Pick a Monday');
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  fireEvent.change(input, { target: { value: '2026-12-14' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(goalsApi.saveCategoryStart).toHaveBeenCalledWith('b1', '2026-12-14'));
  expect(await screen.findByText('Goals count from Dec 14, 2026.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Undo/ }));
  await waitFor(() => expect(goalsApi.undoCategoryStart).toHaveBeenCalledWith('b1', 'e1'));
});

test('Import category targets: the file is read into a card first (nothing written), unmapped categories are listed, Import sends the count the card showed and its toast carries Undo', async () => {
  mount();
  await screen.findByLabelText('Start');
  const file = new File(['category,week_start,measure,target\nPEOs,2027-01-04,signed,1\n'], 'targets.csv', { type: 'text/csv' });
  file.text = async () => 'category,week_start,measure,target\nPEOs,2027-01-04,signed,1\n';
  fireEvent.change(screen.getByLabelText('Category targets file'), { target: { files: [file] } });
  await waitFor(() => expect(goalsApi.planCategoryTargets).toHaveBeenCalledWith('b1', { csv: expect.stringContaining('PEOs'), filename: 'targets.csv' }));
  expect(await screen.findByText('New targets')).toBeInTheDocument();
  expect(document.querySelector('[data-category-unmapped]')).toHaveTextContent('Unmapped, not written: Carriers');
  expect(goalsApi.actCategoryTargets).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Import 3 targets' }));
  await waitFor(() => expect(goalsApi.actCategoryTargets).toHaveBeenCalledWith('b1', { csv: expect.any(String), filename: 'targets.csv', expect: 3 }));
  expect(await screen.findByText('Category targets imported: 3 rows · 3 new · 0 changed · 0 unchanged · 1 unmapped.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Undo/ }));
  await waitFor(() => expect(goalsApi.undoCategoryImport).toHaveBeenCalledWith('b1', 'e2'));
});

test('a reader sees the date in force and no control', async () => {
  mount(false);
  await waitFor(() => expect(document.querySelector('[data-row-value]')).toHaveTextContent('Jan 4, 2027'));
  expect(screen.queryByRole('button', { name: 'Import…' })).toBeNull();
});
