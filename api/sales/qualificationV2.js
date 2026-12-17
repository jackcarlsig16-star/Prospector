import { createHash } from 'node:crypto';
import { DEFAULT_RULES, mergeRules, isPartnerTrack, isUS } from './qualification.js';
import { cleanText } from './scrubText.js';
import { activeWeeksWord, identifiedPeople } from '../../src/utils/visitorMetrics.js';

// qualification-score-v2 - config v2, the ONE place every list and number of the v2 score lives. A code default merged
// under sales_settings.qualification_rules.v2 (the row's top-level keys are v1's). The title decides the track; size
// and active weeks only rank inside it.
// Role-class lists are the reference file's, verbatim. Every entry is matched as a WHOLE WORD; a trailing * admits a
// suffix ("recruit*" = recruiter, recruiting; "benefit*" = benefits).
export const CONFIG_V2 = {
  version: 'v2',
  window_days: 90,
  // Order: country, partner, size. The partner rules are v1's gate lists (partner_rules, filled by mergeConfigV2 from
  // the row's top level) plus partner_domains, matched on a domain's first label or the company's own key.
  fit_gate: {
    hq_country: 'United States',
    min_employees: 20,
    partner_domains: ['metlife', 'aflac', 'ajg', 'gallagher', 'wtw', 'lockton', 'mercer', 'aon', 'marshmma', 'hubinternational', 'usi', 'nfp', 'cbiz'],
    employer_overrides: ['affirm', 'covergenius'],
    review_notes: ['ey', 'accenture'],
  },
  partner_rules: DEFAULT_RULES.gate,
  // At large_from staff and over the buyer is HR alone and an executive is an influencer; under it an executive buys.
  large_from: 500,
  intent: { repeat_weeks: 3, repeat_people: 2, came_back_weeks: 2 },
  tracks: { a_influencer_weeks: 2, review_weeks: 6 },
  score: {
    fit: [{ from: 5000, points: 3 }, { from: 1000, points: 2 }, { from: 500, points: 1 }],
    weeks: [{ from: 3, points: 2 }, { from: 2, points: 1 }],
    people: { min: 2, points: 1 },
    buyer: 3,
    influencer: 1,
  },
  role_classes: {
    not_intent: ['recruit*', 'talent acquisition', 'sourcer', 'sourcing', 'professor', 'faculty', 'lecturer', 'teacher', 'student', 'instructor'],
    partner_signal: ['loan officer', 'mortgage', 'realtor', 'real estate', 'principal broker', 'operating partner', 'portfolio talent', 'portfolio operations', 'value creation'],
    buyer_chief: ['chro', 'chief human', 'chief people', 'chief talent', 'chief culture', 'chief hr'],
    hr_words: ['human resource*', 'hr', 'people', 'culture', 'human capital', 'benefit*', 'total reward*', 'compensation', 'wellbeing', 'wellness'],
    senior_words: ['chief', 'vp', 'vice president', 'svp', 'head', 'director', 'manager', 'leader', 'lead', 'officer'],
    buyer_exclude: ['business partner', 'hrbp', 'hris', 'analytics', 'coordinator', 'assistant'],
    exec: ['ceo', 'chief executive', 'president', 'owner', 'founder', 'managing partner', 'coo', 'chief operating', 'cfo', 'chief financial', 'controller', 'treasur*', 'finance', 'financial planning', 'general manager', 'executive director'],
    exec_exclude: ['assistant', 'ea', 'coordinator', 'secretary'],
    // Read out of the title before the exec list is tried: "president" never matches inside "vice president".
    exec_not_inside: ['vice president'],
    influencer_exclude: ['assistant', 'coordinator', 'specialist', 'consultant', 'generalist'],
    other_words: ['chief of staff', 'strategy', 'corporate development', 'transformation', 'general counsel', 'compliance'],
    other_exclude: ['sales'],
  },
};
export const ROLE_CLASSES = ['NOT_INTENT', 'PARTNER_SIGNAL', 'BUYER_HR', 'EXEC', 'INFLUENCER_OTHER', 'EMPLOYEE'];
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);

export function mergeConfigV2(rulesRow) {
  const row = isObj(rulesRow?.v2) ? rulesRow.v2 : null;
  if (!row && !isObj(rulesRow)) return CONFIG_V2;
  const part = k => ({ ...CONFIG_V2[k], ...(isObj(row?.[k]) ? row[k] : {}) });
  return { ...CONFIG_V2, ...(row || {}), version: CONFIG_V2.version, role_classes: part('role_classes'), fit_gate: part('fit_gate'), intent: part('intent'), tracks: part('tracks'), score: part('score'), partner_rules: mergeRules(rulesRow).gate };
}

const wordsRe = (words, flags = 'i') => {
  const parts = (Array.isArray(words) ? words : []).filter(w => typeof w === 'string' && w.trim()).map(w => {
    const open = w.trim().endsWith('*');
    return w.trim().replace(/\*$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s-]+') + (open ? '\\w*' : '');
  });
  return parts.length ? new RegExp(`\\b(?:${parts.join('|')})\\b`, flags) : null;
};

// The stamp a history row carries: it moves when any role list does, and the next write re-computes the row's class.
export const roleClassStamp = (config = CONFIG_V2) => `${config.version}:${createHash('sha256').update(JSON.stringify(Object.entries(config.role_classes).sort(([a], [b]) => a.localeCompare(b)))).digest('hex').slice(0, 10)}`;

// -> title => one of ROLE_CLASSES, first match wins. partnerCompany = the person's company is a partner type.
export function roleClassifier(config = CONFIG_V2) {
  const c = config.role_classes;
  const re = Object.fromEntries(Object.keys(CONFIG_V2.role_classes).map(k => [k, wordsRe(c[k])]));
  const inside = wordsRe(c.exec_not_inside, 'ig');
  const has = (k, t) => !!re[k]?.test(t);
  return (title, { partnerCompany = false } = {}) => {
    const t = String(title || '');
    if (has('not_intent', t)) return 'NOT_INTENT';
    if (has('partner_signal', t) || partnerCompany) return 'PARTNER_SIGNAL';
    const hr = has('hr_words', t), senior = has('senior_words', t);
    if (has('buyer_chief', t) || (hr && senior && !has('buyer_exclude', t))) return 'BUYER_HR';
    if (has('exec', inside ? t.replace(inside, ' ') : t) && !has('exec_exclude', t)) return 'EXEC';
    if ((hr && !senior && !has('influencer_exclude', t)) || (has('other_words', t) && senior && !has('other_exclude', t))) return 'INFLUENCER_OTHER';
    return 'EMPLOYEE';
  };
}

export const INTENT_LEVELS = ['BUYER_SEEN', 'INFLUENCER_SEEN', 'REPEAT', 'CAME_BACK', 'ONE_WEEK'];
export const TRACK_WORD = { A: 'Sales-ready', B: 'Employee-led interest', C: 'Watch' };
export const GATE_WORD = { non_us: 'Non-US', partner_kind: 'Partner track', upside: 'Upside-owned or joint', under_20: 'Under 20 staff' };
const DAY = 864e5;
const stepPoints = (steps, n) => (steps || []).find(s => n >= s.from)?.points || 0;

// The v2 grade of ONE company - pure: no clock, no database, no Apollo.
// company: { name, company_key, domain, kind, vertical, industry, naics, employees, size_band ('500_10k' | '10k_plus' |
//   null), hq_country, place_known, active_weeks (R12's, already counted), as_of ('YYYY-MM-DD', the day the window ends) }
// peopleHistory: the company's sales_visitor_people_history rows { title, last_seen, archived_at }. A person counts
//   when not archived and last seen inside window_days of as_of; every source counts the same.
// The tier is one of v1's four so no reader changes its join: A sales-ready · B employee-led · C watch · NQ. review
// (always-on) and partner_track are flags beside it. A company with no headcount and no 500+ band cannot be placed
// against "20+ staff": it is NQ with cannot_place, never "under 20".
export function grade(company, peopleHistory = [], config = CONFIG_V2) {
  const g = config.fit_gate, sc = config.score;
  const employees = Number.isFinite(company.employees) ? company.employees : null;
  const band = company.size_band === '500_10k' || company.size_band === '10k_plus' ? company.size_band : null;
  const country = company.hq_country ? (isUS(company.hq_country, g.hq_country) ? 'us' : 'other') : band ? 'us' : null;
  const weeks = Number(company.active_weeks) || 0;
  const labels = [String(company.domain || '').toLowerCase().split('.')[0], String(company.company_key || '').toLowerCase()].filter(Boolean);
  const listed = list => (list || []).find(x => labels.includes(x)) || null;
  const employerBy = listed(g.employer_overrides), noteBy = listed(g.review_notes);
  const partner = !employerBy && (isPartnerTrack(company, config.partner_rules) || !!listed(g.partner_domains));
  const cutoff = company.as_of ? new Date(Date.parse(`${company.as_of}T00:00:00Z`) - config.window_days * DAY).toISOString().slice(0, 10) : null;
  const people = (peopleHistory || []).filter(p => !p.archived_at && (!cutoff || !p.last_seen || p.last_seen >= cutoff));
  const classOf = roleClassifier(config);
  const large = employees != null ? employees >= config.large_from : !!band;
  const titlesOf = classes => people.filter(p => classes.includes(classOf(p.title, { partnerCompany: partner }))).map(p => cleanText(String(p.title || ''), 160));
  const buyer_titles = titlesOf(large ? ['BUYER_HR'] : ['BUYER_HR', 'EXEC']);
  const influencer_titles = titlesOf(large ? ['EXEC', 'INFLUENCER_OTHER'] : ['INFLUENCER_OTHER']);
  const intent_level = buyer_titles.length ? 'BUYER_SEEN' : influencer_titles.length ? 'INFLUENCER_SEEN'
    : weeks >= config.intent.repeat_weeks || people.length >= config.intent.repeat_people ? 'REPEAT'
    : weeks >= config.intent.came_back_weeks ? 'CAME_BACK' : 'ONE_WEEK';
  // A band alone gives its floor: 500-10k is at least 500 (1 point), 10k+ is 5,000+ (3).
  const points = {
    fit: employees != null ? stepPoints(sc.fit, employees) : band === '10k_plus' ? stepPoints(sc.fit, 10000) : band === '500_10k' ? stepPoints(sc.fit, 500) : 0,
    weeks: stepPoints(sc.weeks, weeks),
    people: people.length >= sc.people.min ? sc.people.points : 0,
    role: buyer_titles.length ? sc.buyer : influencer_titles.length ? sc.influencer : 0,
  };
  const fit_pts = points.fit, intent_pts = points.weeks + points.people + points.role;
  const unknown = [!country && 'HQ country', employees == null && !band && 'headcount'].filter(Boolean);
  const gate_reason = country === 'other' ? 'non_us' : partner ? 'partner_kind' : (config.partner_rules.upside_teams || []).includes(company.owner_team) ? 'upside'
    : employees != null && employees < g.min_employees ? 'under_20'
    : !country ? 'country_unknown' : employees == null && !band ? 'size_unknown' : null;
  const cannot_place = gate_reason === 'country_unknown' || gate_reason === 'size_unknown';
  const seen = buyer_titles.length || influencer_titles.length;
  const review = !gate_reason && weeks >= config.tracks.review_weeks && !seen;
  const tier = gate_reason ? 'NQ' : intent_level === 'BUYER_SEEN' || (intent_level === 'INFLUENCER_SEEN' && weeks >= config.tracks.a_influencer_weeks) ? 'A'
    : review ? 'C' : intent_level === 'INFLUENCER_SEEN' || intent_level === 'REPEAT' ? 'B' : 'C';
  const facts = [activeWeeksWord(weeks), identifiedPeople(people.length)].join(' · ');
  const words = cannot_place ? `Cannot place: ${unknown.join(' and ')} unknown`
    : gate_reason ? GATE_WORD[gate_reason]
    : review ? `Always-on review: ${facts} · no buyer or influencer seen`
    : intent_level === 'BUYER_SEEN' ? `${TRACK_WORD.A}: buyer seen (${buyer_titles.join('; ')}) · ${facts}`
    : intent_level === 'INFLUENCER_SEEN' ? `${TRACK_WORD[tier]}: influencer seen (${influencer_titles.join('; ')}) · ${facts}`
    : tier === 'B' ? `${TRACK_WORD.B}: ${facts} · no buyer seen`
    : `${TRACK_WORD.C}: ${intent_level === 'CAME_BACK' ? 'came back' : 'one week'} · ${facts}`;
  // The stored column takes at most 200 characters and no '@' (a title can carry one).
  const safe = words.replace(/\s*@\s*/g, ' at ');
  const track_reason = safe.length > 200 ? `${safe.slice(0, 199)}…` : safe;
  const override_note = employerBy ? `Employer by override (${employerBy}): the partner rules are not applied` : noteBy ? `Review before outreach (${noteBy})` : null;
  return {
    version: config.version, tier, flags: { review, partner_track: gate_reason === 'partner_kind' }, track_reason, intent_level, buyer_titles, influencer_titles,
    fit_pts, intent_pts, score_v2: fit_pts + intent_pts, override_note,
    gate_reason, cannot_place, points, active_weeks: weeks, people: people.length, employees, size_band: band,
  };
}
