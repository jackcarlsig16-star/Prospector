import { EMPTY_FILTERS, readAttentionParam, matchesCompanyFilters, companiesView, activeFilters, activeFilterCount } from './companiesModel';

// campaign-tracking-v1 Stage 2b.2 K9: the Companies list on the records a Needs-attention row names.
const ROWS = [
  { type: 'target', id: 't1', name: 'New visitor', channels: ['website'] },
  { type: 'employer', id: 'e1', name: 'Came back', channels: ['apollo'] },
  { type: 'visitor', id: 'acme', name: 'Unmatched', channels: ['website'] },
];
const ATT = { kind: 'visited_never', title: 'Visited, never approached · 1 in 7 days', record_keys: ['target:t1'] };

test('?attention= is read only for the two kinds', () => {
  expect([readAttentionParam('?attention=visited_never'), readAttentionParam('?attention=visited_since'), readAttentionParam('?attention=everything'), readAttentionParam('')]).toEqual(['visited_never', 'visited_since', null, null]);
});

test('the attention filter keeps the named records whatever the channel, shows as a chip and counts as one filter', () => {
  const f = { ...EMPTY_FILTERS, attention: ATT };
  expect(ROWS.filter(r => matchesCompanyFilters(r, f)).map(r => r.name)).toEqual(['New visitor']);
  expect(companiesView(ROWS, 'apollo', f).rows.map(r => r.name)).toEqual(['New visitor']);
  expect(companiesView(ROWS, 'apollo', EMPTY_FILTERS).rows.map(r => r.name)).toEqual(['Came back']);
  expect(activeFilters(f).map(c => [c.key, c.text])).toEqual([['attention', 'Visited, never approached · 1 in 7 days']]);
  expect(activeFilterCount(f)).toBe(1);
});
