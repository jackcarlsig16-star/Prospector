// qualification-score-v2 Stage 3 - the TRACK a stored tier reads as, the one definition every surface shares (the Web
// visitors groups, the review / partner pill on Top visiting and the funnel, the daily email, the Monday report).
// The stored tier stays one of A / B / C / NQ (no reader changes its join); the two flags split out two tracks:
//   review  = the always-on flag on tier C (rulings 1615, 2: never counted in A + B)
//   partner = NQ by the partner rules
// "cannot place" (no headcount or no HQ country on file) is a line INSIDE NQ: its lives are unknown, never zero.
export const TRACKS = ['A', 'review', 'B', 'C', 'partner', 'NQ'];
export const TRACK_WORD = { A: 'A · Sales-ready', review: 'Review · always-on', B: 'B · Employee-led interest', C: 'C · Watch', partner: 'Partner track', NQ: 'Not qualified' };
export const TRACK_SHORT = { A: 'A', review: 'Review', B: 'B', C: 'C', partner: 'Partner', NQ: 'NQ' };
export const CANNOT_PLACE_WORD = 'Cannot place';
export const LIVES_UNKNOWN = 'lives unknown';
export const CANNOT_PLACE_REASONS = ['size_unknown', 'country_unknown'];

// q = { tier, review, partner } -> one of TRACKS (null when the company has no tier yet).
export const trackOf = q => (!q?.tier ? null : q.partner ? 'partner' : q.tier === 'NQ' ? 'NQ' : q.tier === 'A' ? 'A' : q.review && q.tier === 'C' ? 'review' : q.tier);
// A stored qualification item (loadQualItems) and a sales_qualification_runs row, as q.
export const ofItem = i => (i ? { tier: i.tier, review: !!i.always_on, partner: i.reason === 'partner_kind' } : null);
export const ofRun = r => (r ? { tier: r.tier, review: !!r.flags?.review, partner: !!r.flags?.partner_track } : null);
export const itemTrack = i => trackOf(ofItem(i));
// The pill beside a tier: 'review' | 'partner' | null.
export const trackFlag = i => { const t = itemTrack(i); return t === 'review' || t === 'partner' ? t : null; };
export const cannotPlace = i => i?.tier === 'NQ' && CANNOT_PLACE_REASONS.includes(i.reason);

// Inside a track: score, then employees, then the name.
export const byScore = (a, b) => (b.score ?? -1) - (a.score ?? -1) || (b.employees ?? -1) - (a.employees ?? -1) || String(a.name).localeCompare(String(b.name));

// The size band a row prints: the score's own band when the headcount is on file, else Apollo's band, else unknown.
export function sizeBandWord(size) {
  const n = Number.isFinite(size?.employees) ? size.employees : null;
  if (n != null) return n >= 5000 ? '5,000+' : n >= 1000 ? '1,000–4,999' : n >= 500 ? '500–999' : n >= 20 ? '20–499' : 'Under 20';
  return size?.band === '10k_plus' ? '10,000+' : size?.band === '500_10k' ? '500–10,000' : 'unknown';
}

// 956,000 -> "956K", 3,400,000 -> "3.4M".
export const livesWord = n => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n || 0));

// items = [{ tier, reason, always_on, employees }] -> companies and real lives per track (a band is never lives;
// known = the companies whose headcount is on file), and the cannot-place line.
export function trackSummary(items) {
  const tracks = Object.fromEntries(TRACKS.map(t => [t, { track: t, word: TRACK_WORD[t], companies: 0, lives: 0, known: 0 }]));
  let cannot = 0;
  for (const it of items) {
    const t = tracks[itemTrack(it)]; if (!t) continue;
    t.companies++;
    if (cannotPlace(it)) cannot++;
    else if (Number.isFinite(it.employees)) { t.lives += it.employees; t.known++; }
  }
  return { rows: TRACKS.map(t => tracks[t]), cannot_place: cannot, companies: items.length };
}
// "A · Sales-ready: 4 companies · 12K lives (3 of 4 with headcount)".
export const trackLine = r => `${r.word}: ${r.companies.toLocaleString('en-US')} ${r.companies === 1 ? 'company' : 'companies'} · ${r.known ? `${livesWord(r.lives)} lives${r.known < r.companies ? ` (${r.known} of ${r.companies} with headcount)` : ''}` : r.companies ? LIVES_UNKNOWN : '0 lives'}`;

export const ROLE_CLASS_WORD = { BUYER_HR: 'Buyer · HR', EXEC: 'Executive', INFLUENCER_OTHER: 'Influencer', PARTNER_SIGNAL: 'Partner signal', NOT_INTENT: 'Not intent', EMPLOYEE: 'Employee' };
export const INTENT_LEVEL_WORD = { BUYER_SEEN: 'Buyer seen', INFLUENCER_SEEN: 'Influencer seen', REPEAT: 'Repeat visits', CAME_BACK: 'Came back', ONE_WEEK: 'One week' };
export const PERSON_SOURCE_WORD = { apollo: 'Apollo', hand_list: 'hand list', typed: 'typed' };
