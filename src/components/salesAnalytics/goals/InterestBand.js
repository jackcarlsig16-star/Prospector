import { useState } from 'react';
import { SA } from '../theme';
import { goalsApi } from './goalsApi';
import { updateProspect } from '../huddleApi';
import { md, showsNotNow, glossaryText } from './companyPanelFacts';
import { needsRecord } from './companyPanelModel';
import { IconPause } from '../../../ui/icons';
import { K2Button } from '../../../ui/kit2';

// company-panel-v2 L3 / v3 I - the Interest band: shown only while GET goals/company says interest.show (a signal in
// the last 14 days nobody parked). Strongest signal first in bold, dated, then the rest. facade-v1 A31: the window's
// one filled card (the green tint is the window's wrapper), above the actions. Members get Not now, with Undo where a
// person was snoozed; the follow-up is the actions row's Draft email (Follow up 3 → 1). Viewers see the text alone.
// Not now is hidden on visitor / Apollo-only rows (the route refuses them - no record to park).

export default function InterestBand({ businessId, row, interest, canEdit, onChanged, onToast }) {
  const [busy, setBusy] = useState('');
  const strongest = interest.strongest;
  const person = strongest?.person || null;
  const act = async (what, fn) => {
    setBusy(what);
    try { await fn(); } catch (e) { onToast({ text: e.message }); } finally { setBusy(''); }
  };
  const notNow = () => act('notnow', async () => {
    const r = await goalsApi.notNow(businessId, row.type, row.id, person ? { contact_id: person.contact_id } : {});
    onChanged();
    if (r.person) onToast({ text: `${person.name}: not now until ${md(r.person.snooze_until)}`, undo: async () => { await updateProspect(businessId, r.person.contact_id, { status: r.person.before.status, snooze_until: r.person.before.snooze_until }); onChanged(); } });
    else onToast({ text: `${row.name}: interest parked until something new happens` });
  });
  const b = what => busy === what;
  return (
    <div role="region" aria-label="Interest" data-interest-band style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
      <span className="k2-eb" style={{ color: '#3DD68C', flex: 'none' }}>Interest</span>
      <span style={{ fontSize: 13, color: SA.text, flex: '1 1 240px', minWidth: 0 }}>
        <b style={{ fontWeight: 600 }}>{glossaryText(strongest.text)}</b> <span style={{ color: SA.muted }}>{md(strongest.at)}</span>
        {interest.items.slice(1).map(i => <span key={i.id || i.text}> · <b style={{ fontWeight: 600 }}>{glossaryText(i.text)}</b> <span style={{ color: SA.muted }}>{md(i.at)}</span></span>)}
      </span>
      {canEdit && !needsRecord(row.type) && showsNotNow(row) && (
        <K2Button disabled={b('notnow')} onClick={notNow} title={person ? 'Snoozes this person a week' : 'Hides the band until a newer signal arrives'}><IconPause size={13} />{b('notnow') ? 'Saving…' : 'Not now'}</K2Button>
      )}
    </div>
  );
}
