import { useState, useEffect, useCallback } from 'react';
import { KIT2 } from '../../../../ui/tokens';
import { goalsApi } from '../goalsApi';
import { ErrorNote } from '../goalsUi';
import useMediaQuery from '../../../../utils/useMediaQuery';
import FunnelInOut from './FunnelInOut';
import FunnelGaps from './FunnelGaps';
import FunnelAccounts from './FunnelAccounts';

// funnel-in-out-v1 - Home › Funnel: the in → out view (one read, GET goals/funnel-in-out), the Funnel gaps under it
// from that same read, and the account funnel as it was built, closed until asked for (it makes its own read when
// opened; the Plan's "Open the Funnel" opens it on the plan year).
export default function FunnelView({ businessId, canEdit, isAdmin, isOwner, meId, window: range = '7w', who = null, initialYear = null, onLeave = null }) {
  const narrow = useMediaQuery('(max-width: 720px)');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(!!initialYear);
  const load = useCallback(() => goalsApi.funnelInOut(businessId, { window: range, who }).then(d => { setData(d); setError(''); }).catch(e => setError(e.message)), [businessId, range, who]);
  useEffect(() => { load(); }, [load]);

  return (
    <div data-funnel-view style={{ display: 'flex', flexDirection: 'column', gap: 24, minWidth: 0 }}>
      {error && <ErrorNote message={error} />}
      {!data && !error && <span style={{ fontSize: 13, color: KIT2.muted }}>Loading…</span>}
      {data && <FunnelInOut data={data} />}
      {data && <FunnelGaps businessId={businessId} data={data} canEdit={canEdit} isAdmin={isAdmin || isOwner} meId={meId} narrow={narrow} onChanged={load} />}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
        <button type="button" className="ui-link" data-funnel-accounts-toggle aria-expanded={open} onClick={() => setOpen(o => !o)} style={{ alignSelf: 'flex-start', fontSize: 13 }}>
          {open ? 'Hide' : 'Show'} the approached companies, step by step
        </button>
        {open && <FunnelAccounts businessId={businessId} canEdit={canEdit} initialYear={initialYear} onLeave={onLeave} />}
      </div>
    </div>
  );
}
