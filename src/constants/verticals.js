// company-plan-v1 (rulings 3, 5) - the ONE code table for a company's two axes, read by the Funnel and the Plan:
//   KIND      employer | partner | other   - from the record type alone
//   VERTICAL  one of the seven, or none    - a typed override first; a partner from its category; an employer from its
//                                            Apollo industry text or its typed cohort text (hospitality is the only
//                                            vertical either names today)
// Nothing here is stored: the derivation is read-time, and a record with no rule that fits stays visible as a count
// ("Employer · unclassified", "Partner · other", "Other · no record"). The lists are REVISABLE.
export const VERTICALS = ['hospitality', 'real_estate', 'wealth_banks_credit_unions', 'government', 'brokers_consultants', 'peo_platforms', 'membership'];
export const VERTICAL_WORD = {
  hospitality: 'Hospitality', real_estate: 'Real estate', wealth_banks_credit_unions: 'Wealth · banks · credit unions', government: 'Government',
  brokers_consultants: 'Brokers · consultants', peo_platforms: 'PEO · platforms', membership: 'Membership',
};
export const KINDS = ['employer', 'partner', 'other'];
export const KIND_WORD = { employer: 'Employer', partner: 'Partner', other: 'Other' };
export const UNCLASSIFIED_WORD = { employer: 'Employer · unclassified', partner: 'Partner · other', other: 'Other · no record' };
export const VIA_WORD = { typed: 'typed', category: 'partner category', industry: 'Apollo industry', cohort: 'cohort text' };

// The sequence-name rule cohort.js has always used for Hospitality; the same words read an employer's cohort text.
export const HOSPITALITY_WORDS = /hospitality|hotel|motel/i;
export const HOSPITALITY_INDUSTRIES = ['Hospitality', 'Hotels', 'Leisure, Travel & Tourism', 'Restaurants', 'Gambling & Casinos'];
// A partner's stored category, in order: the named ones first, then any finance category.
export const CATEGORY_VERTICAL = [
  ['brokers_consultants', /benefits consultants|benefits brokers|\bcpas?\b|tax & law/i],
  ['peo_platforms', /\bpeos?\b|perk marketplaces?|\bhr\s*\/\s*payroll|benefits admin|financial wellness|rental rewards/i],
  ['membership', /membership orgs?|co-?opetition|housing counsel/i],
  ['government', /public sector|\bhfas?\b/i],
  ['wealth_banks_credit_unions', /\bbank|credit unions?|wealth|financ/i],
];
// "Current Partners (active)" says where a partner stands, not what it sells into: it never names a vertical, and a
// company that also carries a real category is read by that one.
export const STATUS_CATEGORY = /current partners/i;
export const categoryOf = list => list.filter(Boolean).find(c => !STATUS_CATEGORY.test(c)) || list.find(Boolean) || null;

const words = s => String(s || '').replace(/^\s*\d+\.\s*/, '').trim();
const same = (a, b) => words(a).toLowerCase() === b.toLowerCase();

// A target is a partner when its kind says so or it carries a partner category; otherwise it is an employer.
export const kindOf = ({ type, targetKind = null, category = null } = {}) => (type === 'employer' ? 'employer' : type === 'partner' ? 'partner' : type === 'target' ? (targetKind === 'partner' || words(category) ? 'partner' : 'employer') : 'other');

// { kind, override?, category?, industry?, cohortText? } -> { vertical: id | null, via: 'typed' | 'category' | 'industry' | 'cohort' | null }
export function verticalOf({ kind, override = null, category = null, industry = null, cohortText = null } = {}) {
  if (VERTICALS.includes(override)) return { vertical: override, via: 'typed' };
  if (kind === 'partner') {
    const hit = words(category) && !STATUS_CATEGORY.test(category) && CATEGORY_VERTICAL.find(([, re]) => re.test(words(category)));
    return hit ? { vertical: hit[0], via: 'category' } : { vertical: null, via: null };
  }
  if (kind === 'employer') {
    if (HOSPITALITY_INDUSTRIES.some(i => same(industry, i))) return { vertical: 'hospitality', via: 'industry' };
    if (words(cohortText) && HOSPITALITY_WORDS.test(cohortText)) return { vertical: 'hospitality', via: 'cohort' };
  }
  return { vertical: null, via: null };
}

// The chip a company stands under: its vertical's words, else what its kind is called when nothing classifies it.
export const verticalLabel = ({ kind, vertical }) => (vertical ? VERTICAL_WORD[vertical] : UNCLASSIFIED_WORD[kind] || UNCLASSIFIED_WORD.other);
export const VERTICAL_ORDER = [...VERTICALS.map(v => VERTICAL_WORD[v]), ...KINDS.map(k => UNCLASSIFIED_WORD[k])];
