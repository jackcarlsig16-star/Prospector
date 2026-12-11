// campaign-tracking-v1 Stage 2b K2 / K3 - the plan's two code tables beside the verticals:
//   ENGINE   how a company, a campaign or a meeting came to be: visitor · outbound · partner are derived from stored
//            rows; friends_family · network · referral are typed only (nothing in the data tells them apart).
//   BUCKET   the plan's 16 codes. A code names a kind, an engine and - for most - a vertical; INB-VIS and INT-NEW
//            name none, so those campaigns take the vertical of their accounts. A sequence whose NAME starts with a
//            code ("[EMP-FIT] ..." or "EMP-FIT ...") is filed by it before any other rule.
// The codes are rows here and nowhere else. PRT-RR is Rental Rewards by its own label: it files to the Rental rewards
// row (its own vertical since owners-and-verticals-v1), not to Membership.
export const ENGINES = ['visitor', 'outbound', 'partner', 'friends_family', 'network', 'referral'];
export const DERIVED_ENGINES = ['visitor', 'outbound', 'partner'];
export const ENGINE_WORD = { visitor: 'Visitor', outbound: 'Outbound', partner: 'Partner', friends_family: 'Friends & family', network: 'Network', referral: 'Referral' };

export const BUCKETS = [
  { code: 'EMP-FIT', kind: 'employer', vertical: 'fitness', engine: 'outbound' },
  { code: 'EMP-HOS', kind: 'employer', vertical: 'hospitality', engine: 'outbound' },
  { code: 'EMP-RET', kind: 'employer', vertical: 'retail', engine: 'outbound' },
  { code: 'EMP-HC', kind: 'employer', vertical: 'healthcare', engine: 'outbound' },
  { code: 'EMP-TECH', kind: 'employer', vertical: 'tech', engine: 'outbound' },
  { code: 'EMP-FIN', kind: 'employer', vertical: 'financial_services', engine: 'outbound' },
  { code: 'EMP-MFG', kind: 'employer', vertical: 'manufacturing', engine: 'outbound' },
  { code: 'EMP-MID', kind: 'employer', vertical: 'general', engine: 'outbound' },
  { code: 'INB-VIS', kind: 'employer', vertical: null, engine: 'visitor' },
  { code: 'INT-NEW', kind: 'employer', vertical: null, engine: 'outbound', signal: true },
  { code: 'PRT-BRK', kind: 'partner', vertical: 'brokers_consultants', engine: 'partner' },
  { code: 'PRT-MKT', kind: 'partner', vertical: 'peo_platforms', engine: 'partner' },
  { code: 'PRT-RR', kind: 'partner', vertical: 'rental_rewards', engine: 'partner' },
  { code: 'FS-BANK', kind: 'partner', vertical: 'wealth_banks_credit_unions', engine: 'partner' },
  { code: 'RE', kind: 'partner', vertical: 'real_estate', engine: 'partner' },
  { code: 'GOV', kind: 'employer', vertical: 'government', engine: 'outbound' },
];
export const BUCKET_BY_CODE = new Map(BUCKETS.map(b => [b.code, b]));

// The code a sequence name starts with, or null: "[CODE]" in any case, or the bare code followed by a space, a dash or
// a colon. A bare code with no hyphen (RE, GOV) must be typed in capitals - "Re-engage" is a word, not a bucket.
const PREFIX = /^\s*(\[)?\s*([A-Za-z]{2,4}(?:-[A-Za-z]{2,4})?)\s*(\])?(?=[\s:–—-]|$)/;
export function bucketForName(name) {
  const m = PREFIX.exec(String(name || ''));
  if (!m || !!m[1] !== !!m[3]) return null;
  const bucket = BUCKET_BY_CODE.get(m[2].toUpperCase()) || null;
  return bucket && (m[1] || bucket.code.includes('-') || m[2] === bucket.code) ? bucket : null;
}

// owners-and-verticals-v1 V4 - the Apollo Coder Standard, read before the legacy code:
//   name = "CODE | OWNER | plain name",  CODE = VERT-BUCKET-TYPE-vN
//   VERT    a vertical row's short_code, or ALL (no vertical: the campaign takes its companies')
//   BUCKET  the play (LEAD · PUSH · HARVEST · LATER · PARTNER) - stored on the campaign, never written to the vertical
//   TYPE    how it reaches people; it names the engine
//   OWNER   a member's initials (Settings › Owners maps them); initials that match nobody read "owner unknown"
// A campaign FAMILY is the code without its version: v1 and v2 of one family stand side by side.
// 'event' is a campaign's engine only - a record's typed engine and a meeting's source keep the six above.
export const CAMPAIGN_ENGINES = [...ENGINES, 'event'];
export const CAMPAIGN_ENGINE_WORD = { ...ENGINE_WORD, event: 'Event' };
export const CODE_PLAY = { LEAD: 'lead_now', PUSH: 'fix_and_push', HARVEST: 'harvest_inbound', LATER: 'later', PARTNER: 'partner' };
export const CODE_ENGINE = { COLD: 'outbound', SIGNAL: 'outbound', VISIT: 'visitor', PARTNER: 'partner', REFERRAL: 'referral', EVENT: 'event', WARM: 'network' };
export const ALL_VERTICALS = 'ALL';
const CODED = /^\s*([A-Za-z0-9-]+?)\s*\|\s*([A-Za-z]{2,4})\s*\|\s*(.*)$/;
const STANDARD = /^([A-Z]{2,4})-([A-Z]+)-([A-Z]+)-V(\d{1,3})$/;
// name, the workspace's vertical table -> null when the name is not written "CODE | OWNER | name", else
//   { ok: true, code, family, version, vert, vertical, kind, play, type, engine, signal, owner_initials, plain }
//   { ok: false, code, owner_initials, why }   the shape is there and a part of the code is not in the standard
export function standardCode(name, { byCode = new Map() } = {}) {
  const m = CODED.exec(String(name || ''));
  if (!m) return null;
  const code = m[1].toUpperCase(), owner_initials = m[2].toUpperCase(), plain = m[3].trim(), miss = why => ({ ok: false, code, owner_initials, why });
  const p = STANDARD.exec(code);
  if (!p) return miss(`${code} is not VERT-BUCKET-TYPE-vN`);
  const [, vert, bucket, type, v] = p, row = vert === ALL_VERTICALS ? null : byCode.get(vert) || null;
  if (vert !== ALL_VERTICALS && !row) return miss(`${vert} is no vertical's code`);
  if (!CODE_PLAY[bucket]) return miss(`${bucket} is not a play (${Object.keys(CODE_PLAY).join(' · ')})`);
  if (!CODE_ENGINE[type]) return miss(`${type} is not a type (${Object.keys(CODE_ENGINE).join(' · ')})`);
  const family = `${vert}-${bucket}-${type}`;
  return { ok: true, code: `${family}-v${Number(v)}`, family, version: Number(v), vert, vertical: row?.key || null, kind: row?.kind || null, play: CODE_PLAY[bucket], type, engine: CODE_ENGINE[type], signal: type === 'SIGNAL', owner_initials, plain };
}
// A stored bucket_code -> its family and version (null for a legacy code: it has no versions).
export function familyOf(code) {
  const p = /^(.+)-v(\d{1,3})$/.exec(String(code || ''));
  return p ? { family: p[1], version: Number(p[2]) } : null;
}
