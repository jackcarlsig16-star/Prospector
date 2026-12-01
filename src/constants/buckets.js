// campaign-tracking-v1 Stage 2b K2 / K3 - the plan's two code tables beside the verticals:
//   ENGINE   how a company, a campaign or a meeting came to be: visitor · outbound · partner are derived from stored
//            rows; friends_family · network · referral are typed only (nothing in the data tells them apart).
//   BUCKET   the plan's 16 codes. A code names a kind, an engine and - for most - a vertical; INB-VIS and INT-NEW
//            name none, so those campaigns take the vertical of their accounts. A sequence whose NAME starts with a
//            code ("[EMP-FIT] ..." or "EMP-FIT ...") is filed by it before any other rule.
// The codes are rows here and nowhere else. REVISABLE: PRT-RR (Rental Rewards) stands on the membership row.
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
  { code: 'PRT-RR', kind: 'partner', vertical: 'membership', engine: 'partner' },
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
