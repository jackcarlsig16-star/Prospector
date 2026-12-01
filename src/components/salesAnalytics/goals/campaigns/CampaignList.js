import { useState, useEffect, useCallback, useMemo } from 'react';
import { SA } from '../../theme';
import { goalsApi } from '../goalsApi';
import { numStyle, ErrorNote } from '../goalsUi';
import useMediaQuery from '../../../../utils/useMediaQuery';
import Button from '../../../../ui/Button';
import FilterSelect from '../../../../ui/FilterSelect';
import { MeasureTag, lbl, note, rule } from '../plan/PlanParts';
import { num, md } from '../plan/planText';
import { StatusPill, KIND_WORD, peopleWord } from './campaignParts';
import CampaignDrawer from './CampaignDrawer';
import CampaignRecs from './CampaignRecs';

// campaign-tracking-v1 K4a - Pipeline › Campaigns: every Apollo sequence a workspace mailbox sent, as GET goals/campaigns
// reads it. One row per campaign - name, vertical, kind, owner, status, size, delivered, opens, replies, visited,
// meetings, audience, started - narrowed by four selects; a row opens its drawer. A count stands beside its base; a
// campaign with partial history prints the server's words in place of a rate (Stage 1 ruling 3) and its audience is
// employees and reach as two numbers (ruling 5). "Sync campaigns" files the sequences seen in the data (0 Apollo
// calls). The suggestions card sits above the list. Nothing here computes a number.
const ALL = '';
const RATES = [['human_opens', 'Opens'], ['replies', 'Replies'], ['visited', 'Visited'], ['meetings', 'Meetings']];
const COLS = [['Campaign', null], ['Owner', 76], ['Status', 84], ['Size', 92], ['Delivered', 74], ...RATES.map(([, word]) => [word, 76]), ['Audience', 150], ['Started', 62]];
const card = { background: SA.surface, border: `1px solid ${SA.border}`, borderRadius: 14 };
const th = { ...lbl, textAlign: 'left', fontWeight: 500, height: 34, padding: '0 8px', borderBottom: `1px solid ${SA.border}`, whiteSpace: 'nowrap' };
const td = { padding: '8px', borderBottom: rule, color: SA.soft, fontSize: 12.5, verticalAlign: 'top' };
const small = { fontSize: 11.5, color: SA.muted, lineHeight: 1.3 };
const nameBtn = { background: 'none', border: 0, padding: 0, color: SA.link, cursor: 'pointer', font: 'inherit', fontSize: 13, fontWeight: 500, textAlign: 'left', overflowWrap: 'anywhere' };

const Rate = ({ w }) => <><div style={{ ...numStyle, color: SA.text, fontSize: 13 }}>{num(w.n)}</div><div style={{ ...small, ...numStyle }}>{w.base ? w.base.replace(/ [a-z]+$/, '') : '—'}</div></>;
const Tags = ({ c }) => (
  <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 4 }}>
    <MeasureTag>{c.vertical_word || 'Unclassified'}</MeasureTag>
    {c.kind && <span style={small}>{KIND_WORD[c.kind]}</span>}
  </span>
);
const Partial = ({ c }) => (c.partial ? <div data-campaign-partial style={{ fontSize: 11.5, lineHeight: 1.35, color: SA.warn, marginTop: 4 }}>{c.words.replies.note} · {c.words.partial_base}</div> : null);

export default function CampaignList({ businessId, canEdit, members }) {
  const narrow = useMediaQuery('(max-width: 900px)');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(null);
  const [f, setF] = useState({ vertical: ALL, status: ALL, owner: ALL, kind: ALL });
  const load = useCallback(() => goalsApi.campaigns(businessId).then(d => { setData(d); setError(''); }).catch(e => setError(e.message)), [businessId]);
  useEffect(() => { load(); }, [load]);

  const rows = useMemo(() => (data?.campaigns || []).filter(c => (f.vertical === ALL || (f.vertical === 'none' ? !c.vertical : c.vertical === f.vertical)) && (f.status === ALL || c.status === f.status) && (f.owner === ALL || (f.owner === 'none' ? !c.owner : c.owner?.id === f.owner)) && (f.kind === ALL || c.kind === f.kind)), [data, f]);
  const sync = async () => {
    setBusy(true); setError(''); setSaid('');
    try { const r = await goalsApi.syncCampaigns(businessId); await load(); setSaid(`Synced from the stored emails: ${num(r.created.length)} new, ${num(r.updated.length)} refreshed, ${num(r.unchanged)} unchanged. No Apollo call was made.`); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  if (error && !data) return <ErrorNote message={error} />;
  if (!data) return <span style={{ fontSize: 13, color: SA.muted }}>Loading the campaigns…</span>;
  const all = data.campaigns, has = key => [...new Set(all.map(key))];
  const owners = [...new Map(all.filter(c => c.owner).map(c => [c.owner.id, c.owner.name]))];
  const pick = key => v => setF(prev => ({ ...prev, [key]: v }));
  const filters = [
    ['Vertical', 'vertical', [{ value: ALL, label: 'All' }, ...has(c => c.vertical).filter(Boolean).map(v => ({ value: v, label: data.vertical_words[v] })), ...(all.some(c => !c.vertical) ? [{ value: 'none', label: 'Unclassified' }] : [])]],
    ['Status', 'status', [{ value: ALL, label: 'All' }, ...data.statuses.filter(s => all.some(c => c.status === s)).map(s => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }))]],
    ['Owner', 'owner', [{ value: ALL, label: 'All' }, ...owners.map(([value, label]) => ({ value, label })), ...(all.some(c => !c.owner) ? [{ value: 'none', label: 'No owner' }] : [])]],
    ['Kind', 'kind', [{ value: ALL, label: 'All' }, ...data.kinds.filter(k => all.some(c => c.kind === k)).map(k => ({ value: k, label: KIND_WORD[k] }))]],
  ];
  const size = c => <><div style={{ ...numStyle, color: SA.text, fontSize: 13 }}>{num(c.metrics.accounts)}</div><div style={small}>{peopleWord(c.metrics.people)}</div></>;
  const by = s => all.filter(c => c.status === s).length;

  const table = (
    <div data-campaign-table style={{ ...card, overflow: 'hidden' }}>
      <table style={{ borderCollapse: 'separate', borderSpacing: 0, width: '100%', tableLayout: 'fixed' }}>
        <thead><tr>{COLS.map(([word, width], i) => <th key={word} scope="col" style={{ ...th, width: width || undefined, textAlign: i > 2 && i < 9 ? 'right' : 'left' }}>{word}</th>)}</tr></thead>
        <tbody>
          {rows.map(c => (
            <tr key={c.id} data-campaign-row={c.id} data-partial={c.partial ? '' : undefined}>
              <th scope="row" style={{ ...td, textAlign: 'left', fontWeight: 400 }}>
                <button type="button" style={nameBtn} onClick={() => setOpen(c.id)}>{c.name}</button>
                <Tags c={c} /><Partial c={c} />
              </th>
              <td style={td}>{c.owner ? c.owner.name : <span style={{ color: SA.muted }}>none</span>}</td>
              <td style={td}><StatusPill status={c.status} /></td>
              <td style={{ ...td, textAlign: 'right' }}>{size(c)}</td>
              <td style={{ ...td, ...numStyle, textAlign: 'right', color: SA.text, fontSize: 13 }}>{num(c.metrics.delivered)}</td>
              {RATES.map(([key]) => <td key={key} data-campaign-cell={key} style={{ ...td, textAlign: 'right' }}><Rate w={c.words[key]} /></td>)}
              <td data-campaign-cell="audience" style={{ ...td, ...numStyle, fontSize: 12 }}>{c.words.audience}</td>
              <td style={{ ...td, ...numStyle }}>{c.started_on ? md(c.started_on) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  const cards = (
    <div data-campaign-cards style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {rows.map(c => (
        <section key={c.id} data-campaign-row={c.id} aria-label={c.name} style={{ ...card, padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
            <button type="button" style={{ ...nameBtn, fontSize: 14, minHeight: 24 }} onClick={() => setOpen(c.id)}>{c.name}</button>
            <StatusPill status={c.status} />
          </div>
          <Tags c={c} />
          <div style={{ fontSize: 12.5, color: SA.soft, lineHeight: 1.6, ...numStyle }}>
            {num(c.metrics.accounts)} {c.metrics.accounts === 1 ? 'company' : 'companies'} · {peopleWord(c.metrics.people)} · {num(c.metrics.delivered)} delivered{c.owner ? ` · ${c.owner.name}` : ''}{c.started_on ? ` · started ${md(c.started_on)}` : ''}<br />
            {RATES.map(([key, word]) => `${word.toLowerCase()} ${num(c.words[key].n)}${c.words[key].base ? ` ${c.words[key].base}` : ''}`).join(' · ')}<br />
            audience {c.words.audience}
          </div>
          <Partial c={c} />
        </section>
      ))}
    </div>
  );

  return (
    <div data-campaigns-view style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0, maxWidth: 1100 }}>
      <CampaignRecs businessId={businessId} canEdit={canEdit} />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {filters.map(([label, key, options]) => <FilterSelect key={key} label={label} value={f[key]} options={options} onChange={pick(key)} />)}
        </div>
        {canEdit && <Button size="sm" disabled={busy} onClick={sync}>{busy ? 'Syncing…' : 'Sync campaigns'}</Button>}
      </div>
      <div data-campaigns-count style={note}>{num(rows.length)} of {num(all.length)} campaign{all.length === 1 ? '' : 's'} · {num(by('live'))} live · {num(by('paused'))} paused · {num(by('done'))} done. Live = a send in the last {num(data.thresholds.live_days)} days. A campaign is an Apollo sequence one of our mailboxes sent; a count stands beside its base.</div>
      {said && <div role="status" style={{ fontSize: 13, color: SA.text }}>{said}</div>}
      {error && <ErrorNote message={error} />}
      {all.length === 0 ? <div data-campaigns-empty style={{ ...card, padding: 18, ...note }}>No campaign is filed yet. A campaign appears after the next Apollo sync sees a sequence one of our mailboxes sent{canEdit ? ', or with Sync campaigns.' : '.'}</div>
        : rows.length === 0 ? <div style={{ ...card, padding: 18, ...note }}>No campaign matches these filters.</div> : narrow ? cards : table}
      {all.some(c => c.partial) && <div style={note}>{data.partial_note}</div>}
      {open && <CampaignDrawer businessId={businessId} id={open} canEdit={canEdit} members={members} options={data} onClose={() => setOpen(null)} onChanged={load} />}
    </div>
  );
}
