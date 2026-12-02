// company-plan-v1 (rulings 3, 5) + campaign-tracking-v1 Stage 2b K1 - the ONE code table for a company's kind and
// vertical, read by the Funnel, the Plan and the campaigns:
//   KIND      employer | partner | other   - from the record type alone
//   VERTICAL  one row of VERTICAL_ROWS, or none - a typed override first; a partner from its category, then its
//             industry; an employer from its Apollo industry, then its typed cohort text (hospitality is the only
//             vertical the cohort text names)
// The same industry string lands on the employer's row or the partner's by the record's KIND: a bank we sell to as an
// employer is Financial services, a bank that is a channel is Wealth · banks · credit unions.
// Nothing here is stored: the derivation is read-time, and a record with no rule that fits stays visible as a count
// ("Employer · unclassified", "Partner · other", "Other · no record"). Every list is REVISABLE.
//
// A row: id · word · industries (Apollo's LinkedIn industry strings, matched whole, any case, "&" = "and") for any
// kind / an employer / a partner · naics (code prefixes, the longest that fits wins) the same three ways · name (the
// words a sequence's name carries) the same three ways. "general" is an employer segment the plan does not name (car
// rental, wireless, education, mid-market): it is filed, never a bucket of its own on the Plan unless a line is typed.
export const VERTICAL_ROWS = [
  { id: 'hospitality', word: 'Hospitality', industries: { any: ['Hospitality', 'Hotels', 'Leisure, Travel & Tourism', 'Restaurants', 'Gambling & Casinos'] }, naics: { any: ['72'] }, name: { any: /hospitality|hotel|motel/i } },
  { id: 'real_estate', word: 'Real estate', industries: { any: ['Real Estate', 'Commercial Real Estate'] }, naics: { partner: ['53'] }, name: { any: /\brealtors?\b|real estate/i } },
  { id: 'wealth_banks_credit_unions', word: 'Wealth · banks · credit unions', industries: { any: ['Investment Management', 'Capital Markets'], partner: ['Banking', 'Financial Services'] }, naics: { partner: ['52'] }, name: { any: /credit unions?|\bwealth\b/i, partner: /\bbanks?\b|financial/i } },
  { id: 'government', word: 'Government', industries: { any: ['Government Administration', 'Public Policy', 'Military', 'Public Safety'] }, naics: { any: ['92'] }, name: { any: /\bgovernment\b/i } },
  { id: 'brokers_consultants', word: 'Brokers · consultants', industries: { any: ['Management Consulting', 'Human Resources'], partner: ['Insurance'] }, naics: { partner: ['54'] }, name: { any: /\bbrokers?\b/i } },
  { id: 'peo_platforms', word: 'PEO · platforms', industries: { any: ['Staffing & Recruiting'] }, naics: {}, name: { any: /\bpeos?\b/i } },
  { id: 'membership', word: 'Membership', industries: { any: ['Nonprofit Organization Management', 'Non-profit', 'Civic & Social Organization', 'Civic & Social', 'Religious Institutions', 'Philanthropy'] }, naics: {}, name: { any: /\bunions?\b|\bmembership\b/i } },
  { id: 'fitness', word: 'Fitness', industries: { employer: ['Health, Wellness & Fitness', 'Sports'] }, naics: {}, name: { any: /fitness|\bgyms?\b/i } },
  { id: 'retail', word: 'Retail', industries: { employer: ['Retail', 'Supermarkets', 'Apparel & Fashion', 'Consumer Goods'] }, naics: { employer: ['44', '45'] }, name: { any: /retail/i } },
  { id: 'healthcare', word: 'Healthcare', industries: { employer: ['Hospital & Health Care', 'Medical Practice', 'Mental Health Care', 'Individual & Family Services'] }, naics: { employer: ['62'] }, name: { any: /\bhospitals?\b|health|disability|human services/i } },
  { id: 'financial_services', word: 'Financial services', industries: { employer: ['Financial Services', 'Banking', 'Insurance'] }, naics: { employer: ['52'] }, name: { any: /fintech/i, employer: /\bbanks?\b|financial/i } },
  { id: 'tech', word: 'Tech', industries: { employer: ['Computer Software', 'Information Technology & Services', 'Internet', 'Telecommunications'] }, naics: { employer: ['51', '5415'] }, name: { any: /saas|\btech\b|software/i } },
  { id: 'manufacturing', word: 'Manufacturing', industries: { employer: ['Aviation & Aerospace', 'Defense & Space', 'Industrial Automation', 'Machinery', 'Mechanical or Industrial Engineering', 'Automotive', 'Chemicals', 'Oil & Energy'] }, naics: { employer: ['31', '32', '33'] }, name: { any: /aerospace|manufactur/i } },
  { id: 'general', word: 'General', industries: {}, naics: { employer: ['54', '61', '71', '81', '22', '23', '42', '48', '49', '56'] }, name: { any: /car rental|wireless|cell phone/i } },
];
export const VERTICALS = VERTICAL_ROWS.map(r => r.id);
export const VERTICAL_WORD = Object.fromEntries(VERTICAL_ROWS.map(r => [r.id, r.word]));
// The rows the Plan lists without being asked: every vertical but "general" (shown there only once a line is typed to it).
export const PLAN_VERTICALS = VERTICALS.filter(v => v !== 'general');
export const KINDS = ['employer', 'partner', 'other'];
export const KIND_WORD = { employer: 'Employer', partner: 'Partner', other: 'Other' };
export const UNCLASSIFIED_WORD = { employer: 'Employer · unclassified', partner: 'Partner · other', other: 'Other · no record' };
export const VIA_WORD = { typed: 'typed', category: 'partner category', industry: 'Apollo industry', cohort: 'cohort text', naics: 'NAICS sector', sic: 'SIC code', campaign: 'campaign name' };
// K7: the sources a FILL may write beside a record's vertical (vertical_via). A stored vertical with no via is typed.
export const FILL_VIAS = ['industry', 'naics', 'sic', 'cohort', 'campaign'];
// The headcount bands (the plan's own cut-offs). "Mid-market" is a band, never a vertical.
export const HEADCOUNT_BANDS = [{ id: 'under_100', word: 'Under 100', min: 0 }, { id: '100_499', word: '100–499', min: 100 }, { id: '500_4999', word: '500–4,999', min: 500 }, { id: '5000_plus', word: '5,000+', min: 5000 }];
export const headcountBand = employees => (Number(employees) > 0 ? [...HEADCOUNT_BANDS].reverse().find(b => Number(employees) >= b.min).id : null);

// The sequence-name rule cohort.js has always used for Hospitality; the same words read an employer's cohort text.
export const HOSPITALITY_WORDS = VERTICAL_ROWS[0].name.any;
export const HOSPITALITY_INDUSTRIES = VERTICAL_ROWS[0].industries.any;

const sideOf = kind => (kind === 'employer' || kind === 'partner' ? kind : null);
const industryKey = s => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const industryMap = side => new Map(VERTICAL_ROWS.flatMap(r => (r.industries[side] || []).map(i => [industryKey(i), r.id])));
const BY_INDUSTRY = { any: industryMap('any'), employer: industryMap('employer'), partner: industryMap('partner') };
// An Apollo industry -> the vertical, for a record of that kind: the kind's own rule first, then the rule both share.
export const industryVertical = (industry, kind = null) => { const key = industryKey(industry), side = sideOf(kind); return (side && BY_INDUSTRY[side].get(key)) || BY_INDUSTRY.any.get(key) || null; };
// A NAICS code -> the vertical, for a record of that kind: the longest prefix a row lists wins (5415 before 54).
const NAICS = ['any', 'employer', 'partner'].flatMap(side => VERTICAL_ROWS.flatMap(r => (r.naics[side] || []).map(prefix => ({ prefix, side, vertical: r.id })))).sort((a, b) => b.prefix.length - a.prefix.length);
export const naicsVertical = (code, kind = null) => { const c = String(code ?? '').replace(/\D/g, ''), side = sideOf(kind); return (c && NAICS.find(n => c.startsWith(n.prefix) && (n.side === 'any' || n.side === side))?.vertical) || null; };
// A sequence's own name -> the vertical its words say, for a campaign of that kind (the table's order decides a tie:
// "credit union" is read before "union", "fintech" before "tech").
export const nameVertical = (name, kind = null) => { const n = String(name || ''), side = sideOf(kind); return VERTICAL_ROWS.find(r => (side && r.name[side]?.test(n)) || r.name.any?.test(n))?.id || null; };

// A partner's stored category, in order: the named ones first, then any finance category.
export const CATEGORY_VERTICAL = [
  ['brokers_consultants', /benefits consultants|benefits brokers|\bcpas?\b|tax & law/i],
  ['peo_platforms', /\bpeos?\b|perk marketplaces?|\bhr\s*\/\s*payroll|benefits admin|financial wellness|rental rewards/i],
  ['membership', /membership orgs?|co-?opetition|housing counsel/i],
  ['government', /public sector|\bhfas?\b/i],
  ['wealth_banks_credit_unions', /\bbank|credit unions?|wealth|financ/i],
];
// qualification-score-v1 rulings 1245 #4: a mortgage or lending company is partner track, never a qualified employer.
// Banks and credit unions are not on it - they are an employer vertical.
export const LENDING_WORDS = ['mortgage', 'lending', 'lender'];
export const LENDING_NAME = new RegExp(`\\b(${LENDING_WORDS.join('|')})s?\\b`, 'i');

// "Current Partners (active)" says where a partner stands, not what it sells into: it never names a vertical, and a
// company that also carries a real category is read by that one.
export const STATUS_CATEGORY = /current partners/i;
export const categoryOf = list => list.filter(Boolean).find(c => !STATUS_CATEGORY.test(c)) || list.find(Boolean) || null;

const words = s => String(s || '').replace(/^\s*\d+\.\s*/, '').trim();

// K7: an employer's typed cohort text -> the vertical, read in this order (REVISABLE). Text that fits no row names none.
export const COHORT_VERTICAL = [
  ['hospitality', /restaurant|\bqsr\b|coffee|hospitality|hotel|motel|airline|cruise|\btravel\b/i],
  ['government', /government/i],
  ['membership', /associations? & groups?/i],
  ['healthcare', /health ?care|life sciences|biotechnology/i],
  ['manufacturing', /manufactur|aerospace|\benergy\b|automotive/i],
  ['financial_services', /financ|banking|insurance/i],
  ['tech', /\btechnology|software/i],
  ['fitness', /fitness/i],
  ['general', /education & nonprofit|business & consumer services/i],
];
export const cohortVertical = text => (words(text) ? COHORT_VERTICAL.find(([, re]) => re.test(words(text)))?.[0] || null : null);

// A target is a partner when its kind says so or it carries a partner category; otherwise it is an employer.
export const kindOf = ({ type, targetKind = null, category = null } = {}) => (type === 'employer' ? 'employer' : type === 'partner' ? 'partner' : type === 'target' ? (targetKind === 'partner' || words(category) ? 'partner' : 'employer') : 'other');

// { kind, override?, category?, industry?, cohortText?, filled? } -> { vertical: id | null, via: 'typed' | 'category' | 'industry' | 'cohort' | 'naics' | 'sic' | 'campaign' | null }
// filled = { vertical, via }: what a K7 fill stored on the record. It is read last - a typed value and every rule over
// the record's own fields come first.
export function verticalOf({ kind, override = null, category = null, industry = null, cohortText = null, filled = null } = {}) {
  const stored = filled && VERTICALS.includes(filled.vertical) && FILL_VIAS.includes(filled.via) ? { vertical: filled.vertical, via: filled.via } : { vertical: null, via: null };
  if (VERTICALS.includes(override)) return { vertical: override, via: 'typed' };
  if (kind === 'partner') {
    const hit = words(category) && !STATUS_CATEGORY.test(category) && CATEGORY_VERTICAL.find(([, re]) => re.test(words(category)));
    if (hit) return { vertical: hit[0], via: 'category' };
    const named = industryVertical(industry, 'partner');
    return named ? { vertical: named, via: 'industry' } : stored;
  }
  if (kind === 'employer') {
    const named = industryVertical(industry, 'employer');
    if (named) return { vertical: named, via: 'industry' };
    if (words(cohortText) && HOSPITALITY_WORDS.test(cohortText)) return { vertical: 'hospitality', via: 'cohort' };
  }
  return stored;
}

// The tiers a vertical can come from, strongest first (rulings 1440 #1): a campaign's name is the weakest, and a record
// filled from it is filed again the moment a stronger source says something.
export const TIER_WORD = { typed: 'typed by a member', category: 'from the partner category', industry: 'from the Apollo industry', naics: 'from NAICS', sic: 'from SIC', cohort: 'from the cohort text', campaign: 'derived from the campaign name' };
export const tierWords = (via, why = null) => (via ? `vertical · ${via === 'naics' && why ? `from NAICS ${String(why).slice(0, 2)}` : TIER_WORD[via] || via}` : null);

// What a record's two stored columns say: a vertical with no via is the member's typed one; with one, a fill's.
export const storedVertical = r => (r?.vertical && r.vertical_via ? { override: null, filled: { vertical: r.vertical, via: r.vertical_via } } : { override: r?.vertical || null, filled: null });

// The chip a company stands under: its vertical's words, else what its kind is called when nothing classifies it.
export const verticalLabel = ({ kind, vertical }) => (vertical ? VERTICAL_WORD[vertical] : UNCLASSIFIED_WORD[kind] || UNCLASSIFIED_WORD.other);
export const VERTICAL_ORDER = [...VERTICALS.map(v => VERTICAL_WORD[v]), ...KINDS.map(k => UNCLASSIFIED_WORD[k])];
