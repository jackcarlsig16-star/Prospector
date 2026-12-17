import { KIT2 } from '../../../ui/tokens';
import { K2Pill } from '../../../ui/kit2';
import { TRACK_SHORT, TRACK_WORD } from '../../../utils/visitorTracks';

// qualification-score-v2 Stage 3 - the review / partner flag beside a tier, as the round pill (K6). The tier chip keeps
// its letter; this says which of the two tracks the stored flag puts the company on. count = a tally instead of a row.
const TONE = { review: KIT2.gap, partner: KIT2.muted };
export default function TrackPill({ flag, count = null }) {
  if (!TONE[flag]) return null;
  return <K2Pill color={TONE[flag]} title={TRACK_WORD[flag]} data-track-flag={flag}>{TRACK_SHORT[flag]}{count != null ? ` ${Number(count).toLocaleString('en-US')}` : ''}</K2Pill>;
}
