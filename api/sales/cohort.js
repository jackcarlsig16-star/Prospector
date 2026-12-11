// Cohort = a keyword map over sequence names (audit A6j; SPEC design
// decision - not a separate Apollo field). This is the real implementation,
// needed here in Stage 2 because the sequences adapter must tag each
// sequence with a cohort before per-cohort metrics can be computed. The
// SPEC's Stage 3 says metrics.registry.js (a client-side file) "holds" this
// map - that file can't import server-side api/sales/* code across the
// CRA build boundary, so Stage 3 will need its own copy of this list kept
// in sync by hand, or a shared plain-data module under src/. Flagged in the
// Stage 2 report rather than silently resolved.

import { HOSPITALITY_WORDS, CODE_VERTICALS } from '../../src/constants/verticals.js';

const COHORT_KEYWORDS = [
  ['Retail', /retail/i],
  ['Hospitality', HOSPITALITY_WORDS],
  ['SaaS', /saas/i],
  ['Car Rental', /car rental/i],
  ['Fitness', /fitness|gym/i],
  ['Wireless', /wireless|cell phone/i],
];

// campaign-tracking-v1 K2: the vertical a sequence's name says for a campaign of that kind, or null - the fallback
// under the bucket code and the companies' majority. The words are the vertical table's own (src/constants/verticals.js).
export const verticalForSequenceName = (name, kind = null, verticals = CODE_VERTICALS) => verticals.nameVertical(name, kind);

export function cohortForSequenceName(name) {
  const n = name || '';
  for (const [cohort, pattern] of COHORT_KEYWORDS) {
    if (pattern.test(n)) return cohort;
  }
  return 'Other';
}
