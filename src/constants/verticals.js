// company-plan-v1 (rulings 3, 5) + campaign-tracking-v1 Stage 2b K1 + owners-and-verticals-v1 V1 - a company's kind
// and vertical, read by the Funnel, the Plan and the campaigns:
//   KIND      employer | partner | other   - from the record type alone
//   VERTICAL  one row of the workspace's vertical table, or none - a typed override first; a partner from its
//             category, then its industry; an employer from its Apollo industry, then its typed cohort text
//             (hospitality is the only vertical the cohort text names)
// A VERTICAL IS A ROW the owner defines (sales_verticals). DEFAULT_VERTICALS is the default set a workspace's first
// read copies in (api/sales/verticals.js - the one loader); verticalTable(rows) turns any row set into the rules every
// reader uses. A server read passes its workspace's table; the names exported at the foot are the default set's own
// (the tests, and a read with no workspace).
// The same industry string lands on the employer's row or the partner's by the record's KIND: a bank we sell to as an
// employer is Financial services, a bank that is a channel is Wealth · banks · credit unions.
// The derivation is read-time, and a record with no rule that fits stays visible as a count ("Employer ·
// unclassified", "Partner · other", "Other · no record").
//
// A row: key (never changes) · label · short_code (the sequence-name code; code_source 'prospector' = not in the Apollo
// standard) · kind (what a campaign coded with it is) · rules: industries (Apollo's LinkedIn industry strings, matched
// whole, any case, "&" = "and") for any kind / an employer / a partner · naics (code prefixes, the longest that fits
// wins) the same three ways · name (the words a sequence's name carries, each a pattern) the same three ways.
// "general" is an employer segment the plan does not name: filed, never a bucket of its own on the Plan unless a line
// is typed. Education and Rental rewards are rows the Apollo standard names; they hold no rule until the owner types
// one, so nothing is filed to them by derivation.
export const PLAYS = ['lead_now', 'fix_and_push', 'harvest_inbound', 'later', 'partner'];
export const PLAY_WORD = { lead_now: 'Lead now', fix_and_push: 'Fix and push', harvest_inbound: 'Harvest inbound', later: 'Later', partner: 'Partner' };
export const VERTICAL_KINDS = ['employer', 'partner'];
export const DEFAULT_VERTICALS = [
  { key: 'hospitality', label: 'Hospitality', short_code: 'HOS', kind: 'employer', rules: { industries: { any: ['Hospitality', 'Hotels', 'Leisure, Travel & Tourism', 'Restaurants', 'Gambling & Casinos'] }, naics: { any: ['72'] }, name: { any: ['hospitality', 'hotel', 'motel'] } } },
  { key: 'real_estate', label: 'Real estate', short_code: 'REA', kind: 'partner', rules: { industries: { any: ['Real Estate', 'Commercial Real Estate'] }, naics: { partner: ['53'] }, name: { any: ['\\brealtors?\\b', 'real estate'] } } },
  { key: 'wealth_banks_credit_unions', label: 'Wealth · banks · credit unions', short_code: 'CU', kind: 'partner', rules: { industries: { any: ['Investment Management', 'Capital Markets'], partner: ['Banking', 'Financial Services'] }, naics: { partner: ['52'] }, name: { any: ['credit unions?', '\\bwealth\\b'], partner: ['\\bbanks?\\b', 'financial'] } } },
  { key: 'government', label: 'Government', short_code: 'GOV', kind: 'employer', rules: { industries: { any: ['Government Administration', 'Public Policy', 'Military', 'Public Safety'] }, naics: { any: ['92'] }, name: { any: ['\\bgovernment\\b'] } } },
  { key: 'brokers_consultants', label: 'Brokers · consultants', short_code: 'BRK', kind: 'partner', rules: { industries: { any: ['Management Consulting', 'Human Resources'], partner: ['Insurance'] }, naics: { partner: ['54'] }, name: { any: ['\\bbrokers?\\b'] } } },
  { key: 'peo_platforms', label: 'PEO · platforms', short_code: 'MKP', kind: 'partner', rules: { industries: { any: ['Staffing & Recruiting'] }, naics: {}, name: { any: ['\\bpeos?\\b'] } } },
  { key: 'membership', label: 'Membership', short_code: 'MEM', code_source: 'prospector', kind: 'partner', rules: { industries: { any: ['Nonprofit Organization Management', 'Non-profit', 'Civic & Social Organization', 'Civic & Social', 'Religious Institutions', 'Philanthropy'] }, naics: {}, name: { any: ['\\bunions?\\b', '\\bmembership\\b'] } } },
  { key: 'fitness', label: 'Fitness', short_code: 'FIT', kind: 'employer', rules: { industries: { employer: ['Health, Wellness & Fitness', 'Sports'] }, naics: {}, name: { any: ['fitness', '\\bgyms?\\b'] } } },
  { key: 'retail', label: 'Retail', short_code: 'RET', kind: 'employer', rules: { industries: { employer: ['Retail', 'Supermarkets', 'Apparel & Fashion', 'Consumer Goods'] }, naics: { employer: ['44', '45'] }, name: { any: ['retail'] } } },
  { key: 'healthcare', label: 'Healthcare', short_code: 'HLT', kind: 'employer', rules: { industries: { employer: ['Hospital & Health Care', 'Medical Practice', 'Mental Health Care', 'Individual & Family Services'] }, naics: { employer: ['62'] }, name: { any: ['\\bhospitals?\\b', 'health', 'disability', 'human services'] } } },
  { key: 'financial_services', label: 'Financial services', short_code: 'FIN', kind: 'employer', rules: { industries: { employer: ['Financial Services', 'Banking', 'Insurance'] }, naics: { employer: ['52'] }, name: { any: ['fintech'], employer: ['\\bbanks?\\b', 'financial'] } } },
  { key: 'tech', label: 'Tech', short_code: 'TEC', kind: 'employer', rules: { industries: { employer: ['Computer Software', 'Information Technology & Services', 'Internet', 'Telecommunications'] }, naics: { employer: ['51', '5415'] }, name: { any: ['saas', '\\btech\\b', 'software'] } } },
  { key: 'manufacturing', label: 'Manufacturing', short_code: 'AER', kind: 'employer', rules: { industries: { employer: ['Aviation & Aerospace', 'Defense & Space', 'Industrial Automation', 'Machinery', 'Mechanical or Industrial Engineering', 'Automotive', 'Chemicals', 'Oil & Energy'] }, naics: { employer: ['31', '32', '33'] }, name: { any: ['aerospace', 'manufactur'] } } },
  { key: 'general', label: 'General', short_code: 'GEN', code_source: 'prospector', kind: 'employer', rules: { industries: {}, naics: { employer: ['54', '61', '71', '81', '22', '23', '42', '48', '49', '56'] }, name: { any: ['car rental', 'wireless', 'cell phone'] } } },
  { key: 'education', label: 'Education', short_code: 'EDU', kind: 'employer', rules: { industries: {}, naics: {}, name: {} } },
  { key: 'rental_rewards', label: 'Rental rewards', short_code: 'RRW', kind: 'partner', rules: { industries: {}, naics: {}, name: {} } },
];
export const KINDS = ['employer', 'partner', 'other'];
export const KIND_WORD = { employer: 'Employer', partner: 'Partner', other: 'Other' };
export const UNCLASSIFIED_WORD = { employer: 'Employer · unclassified', partner: 'Partner · other', other: 'Other · no record' };
export const VIA_WORD = { typed: 'typed', category: 'partner category', industry: 'Apollo industry', cohort: 'cohort text', naics: 'NAICS sector', sic: 'SIC code', campaign: 'campaign name', apollo_list: 'Apollo list' };
// K7: the sources a FILL may write beside a record's vertical (vertical_via). A stored vertical with no via is typed.
export const FILL_VIAS = ['industry', 'naics', 'sic', 'cohort', 'campaign'];
// The via the daily Apollo list read writes (api/sales/apolloLists.js). Not a fill: no refill ever replaces it.
export const LIST_VIA = 'apollo_list';
// The headcount bands (the plan's own cut-offs). "Mid-market" is a band, never a vertical.
export const HEADCOUNT_BANDS = [{ id: 'under_100', word: 'Under 100', min: 0 }, { id: '100_499', word: '100–499', min: 100 }, { id: '500_4999', word: '500–4,999', min: 500 }, { id: '5000_plus', word: '5,000+', min: 5000 }];
export const headcountBand = employees => (Number(employees) > 0 ? [...HEADCOUNT_BANDS].reverse().find(b => Number(employees) >= b.min).id : null);

const SIDES = ['any', 'employer', 'partner'];
const sideOf = kind => (kind === 'employer' || kind === 'partner' ? kind : null);
const industryKey = s => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const usable = f => { try { return !!String(f || '').trim() && !!new RegExp(f); } catch { return false; } };
const pattern = list => { const ok = (Array.isArray(list) ? list : []).filter(usable); return ok.length ? new RegExp(ok.join('|'), 'i') : null; };
const listed = v => (Array.isArray(v) ? v : []);
const words = s => String(s || '').replace(/^\s*\d+\.\s*/, '').trim();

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

// A target is a partner when its kind says so or it carries a partner category; otherwise it is an employer.
export const kindOf = ({ type, targetKind = null, category = null } = {}) => (type === 'employer' ? 'employer' : type === 'partner' ? 'partner' : type === 'target' ? (targetKind === 'partner' || words(category) ? 'partner' : 'employer') : 'other');

// The tiers a vertical can come from, strongest first (rulings 1440 #1): a campaign's name is the weakest, and a record
// filled from it is filed again the moment a stronger source says something.
export const TIER_WORD = { typed: 'typed by a member', category: 'from the partner category', industry: 'from the Apollo industry', naics: 'from NAICS', sic: 'from SIC', cohort: 'from the cohort text', campaign: 'derived from the campaign name', apollo_list: 'from its Apollo list' };
export const tierWords = (via, why = null) => (via ? `vertical · ${via === 'naics' && why ? `from NAICS ${String(why).slice(0, 2)}` : TIER_WORD[via] || via}` : null);

// What a record's two stored columns say: a vertical with no via is the member's typed one; with one, a fill's.
export const storedVertical = r => (r?.vertical && r.vertical_via ? { override: null, filled: { vertical: r.vertical, via: r.vertical_via } } : { override: r?.vertical || null, filled: null });

// rows: [{ key, label, short_code, code_source, kind, play, promise, fit, rules, sort, archived }] -> the table every
// reader uses. An archived vertical keeps its key and its records (said as "archived: <label>") and stops classifying:
// no rule of it is read and no select offers it. The rows' order decides a tie between two name rules ("credit union"
// is read before "union", "fintech" before "tech").
export function verticalTable(list = []) {
  const rows = list.map((r, i) => ({ code_source: 'standard', play: null, promise: null, fit: null, archived: false, ...r, sort: r.sort ?? i, rules: { industries: r.rules?.industries || {}, naics: r.rules?.naics || {}, name: r.rules?.name || {} } }))
    .sort((a, b) => a.sort - b.sort || a.key.localeCompare(b.key));
  const live = rows.filter(r => !r.archived);
  const KEYS = rows.map(r => r.key), VERTICALS = live.map(r => r.key);
  const VERTICAL_WORD = Object.fromEntries(rows.map(r => [r.key, r.archived ? `archived: ${r.label}` : r.label]));
  const byKey = new Map(rows.map(r => [r.key, r])), byCode = new Map(rows.filter(r => r.short_code).map(r => [r.short_code, r]));
  const BY_INDUSTRY = Object.fromEntries(SIDES.map(side => [side, new Map(live.flatMap(r => listed(r.rules.industries[side]).map(i => [industryKey(i), r.key])))]));
  const NAICS = SIDES.flatMap(side => live.flatMap(r => listed(r.rules.naics[side]).map(prefix => ({ prefix: String(prefix), side, vertical: r.key })))).sort((a, b) => b.prefix.length - a.prefix.length);
  const NAMES = live.map(r => ({ key: r.key, ...Object.fromEntries(SIDES.map(side => [side, pattern(r.rules.name[side])])) }));
  const hospitalityWords = NAMES.find(x => x.key === 'hospitality')?.any || null;
  // An Apollo industry -> the vertical, for a record of that kind: the kind's own rule first, then the rule both share.
  const industryVertical = (industry, kind = null) => { const key = industryKey(industry), side = sideOf(kind); return (side && BY_INDUSTRY[side].get(key)) || BY_INDUSTRY.any.get(key) || null; };
  // A NAICS code -> the vertical, for a record of that kind: the longest prefix a row lists wins (5415 before 54).
  const naicsVertical = (code, kind = null) => { const c = String(code ?? '').replace(/\D/g, ''), side = sideOf(kind); return (c && NAICS.find(x => c.startsWith(x.prefix) && (x.side === 'any' || x.side === side))?.vertical) || null; };
  // A sequence's own name -> the vertical its words say, for a campaign of that kind.
  const nameVertical = (name, kind = null) => { const t = String(name || ''), side = sideOf(kind); return NAMES.find(r => (side && r[side]?.test(t)) || r.any?.test(t))?.key || null; };
  // { kind, override?, category?, industry?, cohortText?, filled? } -> { vertical: key | null, via: 'typed' | 'category' | 'industry' | 'cohort' | 'naics' | 'sic' | 'campaign' | null }
  // filled = { vertical, via }: what a K7 fill stored on the record. It is read last - a typed value and every rule over
  // the record's own fields come first.
  function verticalOf({ kind, override = null, category = null, industry = null, cohortText = null, filled = null } = {}) {
    const stored = filled && KEYS.includes(filled.vertical) && FILL_VIAS.includes(filled.via) ? { vertical: filled.vertical, via: filled.via } : { vertical: null, via: null };
    if (KEYS.includes(override)) return { vertical: override, via: 'typed' };
    // category-scorecard-v1 (Stage 0 ruling 3): the Apollo list a company sits in is a deliberate category, so it is
    // read ahead of every rule that infers one; only a typed value stands above it.
    if (filled?.via === LIST_VIA && KEYS.includes(filled.vertical)) return { vertical: filled.vertical, via: LIST_VIA };
    if (kind === 'partner') {
      const hit = words(category) && !STATUS_CATEGORY.test(category) && CATEGORY_VERTICAL.find(([key, re]) => VERTICALS.includes(key) && re.test(words(category)));
      if (hit) return { vertical: hit[0], via: 'category' };
      const named = industryVertical(industry, 'partner');
      return named ? { vertical: named, via: 'industry' } : stored;
    }
    if (kind === 'employer') {
      const named = industryVertical(industry, 'employer');
      if (named) return { vertical: named, via: 'industry' };
      if (words(cohortText) && hospitalityWords?.test(cohortText)) return { vertical: 'hospitality', via: 'cohort' };
    }
    return stored;
  }
  const cohortVertical = text => (words(text) ? COHORT_VERTICAL.find(([key, re]) => VERTICALS.includes(key) && re.test(words(text)))?.[0] || null : null);
  // The chip a company stands under: its vertical's words, else what its kind is called when nothing classifies it.
  const verticalLabel = ({ kind, vertical }) => (vertical ? VERTICAL_WORD[vertical] || vertical : UNCLASSIFIED_WORD[kind] || UNCLASSIFIED_WORD.other);
  return { rows, live, byKey, byCode, KEYS, VERTICALS, VERTICAL_WORD, hospitalityWords,
    // The rows the Plan lists without being asked: every vertical but "general" (shown there only once a line is typed to it).
    PLAN_VERTICALS: VERTICALS.filter(v => v !== 'general'),
    VERTICAL_ORDER: [...rows.map(r => VERTICAL_WORD[r.key]), ...KINDS.map(k => UNCLASSIFIED_WORD[k])],
    industryVertical, naicsVertical, nameVertical, cohortVertical, verticalOf, verticalLabel };
}

export const CODE_VERTICALS = verticalTable(DEFAULT_VERTICALS);
export const { VERTICALS, VERTICAL_WORD, PLAN_VERTICALS, VERTICAL_ORDER, industryVertical, naicsVertical, nameVertical, cohortVertical, verticalOf, verticalLabel } = CODE_VERTICALS;
// The sequence-name rule cohort.js has always used for Hospitality; the same words read an employer's cohort text.
export const HOSPITALITY_WORDS = CODE_VERTICALS.hospitalityWords;
export const HOSPITALITY_INDUSTRIES = DEFAULT_VERTICALS[0].rules.industries.any;
