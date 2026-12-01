import { ENGINES } from '../../src/constants/buckets.js';

// campaign-tracking-v1 Stage 2b K3a - a company's ENGINE, derived from rows already stored, in this order:
//   typed      a member's value on the record (engine_typed) - wins over everything, never overwritten
//   partner    a record of it came through a partner (source_kind = partner_referral)
//   visitor    it was on the site before our first touch
//   outbound   our first touch was an email
//   none       anything else (a first call or meeting says nothing about the engine)
// REVISABLE (K3a): an email that is not an Apollo sequence step counts as outbound today; the funnel also says which
// kind the first email was (first_touch_sequence) so the two can be told apart.
export function engineOf({ typed = null, sourceKinds = [], inboundBefore = false, firstKind = null } = {}) {
  if (ENGINES.includes(typed)) return { engine: typed, via: 'typed' };
  if (sourceKinds.includes('partner_referral')) return { engine: 'partner', via: 'source' };
  if (inboundBefore) return { engine: 'visitor', via: 'visit' };
  if (firstKind === 'email') return { engine: 'outbound', via: 'email' };
  return { engine: null, via: null };
}
