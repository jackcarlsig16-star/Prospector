import { useState, useEffect, useCallback, useMemo } from 'react';
import { SA } from '../../theme';
import { goalsApi } from '../goalsApi';
import { numStyle, ErrorNote } from '../goalsUi';
import useMediaQuery from '../../../../utils/useMediaQuery';
import Button from '../../../../ui/Button';
import FilterSelect from '../../../../ui/FilterSelect';
import { MeasureTag, lbl, note, rule } from '../plan/PlanParts';
import { num, md } from '../plan/planText';
import { StatusPill, Verdict, KIND_WORD, peopleWord } from './campaignParts';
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
const COLS = [['Campaign', null], ['Owner', 62], ['Status', 84], ['Verdict', 104], ['Size', 88], ['Delivered', 72], ...RATES.map(([, word]) => [word, 72]), ['Audience', 128], ['Started', 58]];
const DRAFT = 'draft';
// The strip opens on its first rows so the campaign list stays in view; the rest sit behind "Show all".
const DRAFTS_SHOWN = 6;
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
    {c.engine_word && <span data-campaign-engine={c.engine} style={small}>· {c.engine_word}</span>}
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
  const [allDrafts, setAllDrafts] = useState(false);
  const [shelfOpen, setShelfOpen] = useState(false);
  const [f, setF] = useState({ vertical: ALL, status: ALL, owner: ALL, kind: ALL, engine: ALL });
  const load = useCallback(() => goalsApi.campaigns(businessId).then(d => { setData(d); setError(''); }).catch(e => setError(e.message)), [businessId]);
  useEffect(() => { load(); }, [load]);

  const rows = useMemo(() => (data?.campaigns || []).filter(c => (f.vertical === ALL || (f.vertical === 'none' ? !c.vertical : c.vertical === f.vertical)) && (f.status === ALL || c.status === f.status) && (f.owner === ALL || (f.owner === 'none' ? !c.owner : c.owner?.id === f.owner)) && (f.kind === ALL || c.kind === f.kind) && (f.engine === ALL || c.engine === f.engine)), [data, f]);
  const sync = async () => {
    setBusy(true); setError(''); setSaid('');
    try { const r = await goalsApi.syncCampaigns(businessId); await load(); setSaid(`Synced from the stored emails: ${num(r.created.length)} new, ${num(r.updated.length)} refreshed, ${num(r.unchanged)} unchanged. No Apollo call was made.`); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  if (error && !data) return <ErrorNote message={error} />;
  if (!data) return <span style={{ fontSize: 13, color: SA.muted }}>Loading the campaigns…</span>;
  const all = data.campaigns, has = key => [...new Set(all.map(key))];
  const drafts = (data.drafts || []).filter(d => (f.vertical === ALL || (f.vertical === 'none' ? !d.vertical : d.vertical === f.vertical)) && (f.engine === ALL || d.engine === f.engine));
  const draftsOnly = f.status === DRAFT;
  const shelved = data.archived_in_apollo || [];
  const owners = [...new Map(all.filter(c => c.owner).map(c => [c.owner.id, c.owner.name]))];
  const pick = key => v => setF(prev => ({ ...prev, [key]: v }));
  const filters = [
    ['Vertical', 'vertical', [{ value: ALL, label: 'All' }, ...has(c => c.vertical).filter(Boolean).map(v => ({ value: v, label: data.vertical_words[v] })), ...(all.some(c => !c.vertical) ? [{ value: 'none', label: 'Unclassified' }] : [])]],
    ['Status', 'status', [{ value: ALL, label: 'All' }, ...data.statuses.filter(s => all.some(c => c.status === s)).map(s => ({ value: s, label: s[0].toUpperCase() + s.slice(1) })), ...(drafts.length ? [{ value: DRAFT, label: 'Built, not sent' }] : [])]],
    ['Owner', 'owner', [{ value: ALL, label: 'All' }, ...owners.map(([value, label]) => ({ value, label })), ...(all.some(c => !c.owner) ? [{ value: 'none', label: 'No owner' }] : [])]],
    ['Kind', 'kind', [{ value: ALL, label: 'All' }, ...data.kinds.filter(k => all.some(c => c.kind === k)).map(k => ({ value: k, label: KIND_WORD[k] }))]],
    ['Engine', 'engine', [{ value: ALL, label: 'All' }, ...has(c => c.engine).filter(Boolean).map(e => ({ value: e, label: data.engine_words?.[e] || e }))]],
  ];
  const engineChips = has(c => c.engine).filter(Boolean).map(e => [e, data.engine_words?.[e] || e, all.filter(c => c.engine === e).length]);
  const size = c => <><div style={{ ...numStyle, color: SA.text, fontSize: 13 }}>{num(c.metrics.accounts)}</div><div style={small}>{peopleWord(c.metrics.people)}</div></>;
  const by = s => all.filter(c => c.status === s).length;

  const table = (
    <div data-campaign-table style={{ ...card, overflow: 'hidden' }}>
      <table style={{ borderCollapse: 'separate', borderSpacing: 0, width: '100%', tableLayout: 'fixed' }}>
        <thead><tr>{COLS.map(([word, width], i) => <th key={word} scope="col" style={{ ...th, width: width || undefined, textAlign: i > 3 && i < 10 ? 'right' : 'left' }}>{word}</th>)}</tr></thead>
        <tbody>
          {rows.map(c => (
            <tr key={c.id} data-campaign-row={c.id} data-partial={c.partial ? '' : undefined}>
              <th scope="row" style={{ ...td, textAlign: 'left', fontWeight: 400 }}>
                <button type="button" style={nameBtn} onClick={() => setOpen(c.id)}>{c.name}</button>
                <Tags c={c} /><Partial c={c} />
              </th>
              <td style={td}>{c.owner ? c.owner.name : <span style={{ color: SA.muted }}>none</span>}</td>
              <td style={td}><StatusPill status={c.status} /></td>
              <td data-campaign-cell="verdict" style={td}><Verdict c={c} /></td>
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
          <Verdict c={c} line />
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
      <div data-campaigns-count style={note}>{num(rows.length)} of {num(all.length)} campaign{all.length === 1 ? '' : 's'} · {num(by('live'))} live · {num(by('paused'))} paused · {num(by('done'))} done. Live = a send in the last {num(data.thresholds.live_days)} days. A campaign is an Apollo sequence one of our mailboxes sent; a count stands beside its base.{data.delivery ? ` Delivery: ${data.delivery.words}.` : ''}</div>
      {engineChips.length > 0 && (
        <div data-campaign-engines role="group" aria-label="Engine" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {engineChips.map(([e, word, count]) => <button key={e} type="button" aria-pressed={f.engine === e} onClick={() => pick('engine')(f.engine === e ? ALL : e)} style={{ height: 26, padding: '0 10px', borderRadius: 999, border: `1px solid ${f.engine === e ? SA.text : SA.border}`, background: f.engine === e ? SA.surface2 : 'transparent', color: f.engine === e ? SA.text : SA.soft, fontSize: 12, cursor: 'pointer', ...numStyle }}>{word} · {num(count)}</button>)}
        </div>
      )}
      {drafts.length > 0 && (f.status === ALL || draftsOnly) && (
        <section data-campaign-drafts aria-label="Built, not sent" style={{ ...card, padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span style={lbl}>Built, not sent · {num(drafts.length)}</span>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {(allDrafts || draftsOnly ? drafts : drafts.slice(0, DRAFTS_SHOWN)).map(d => <li key={d.id} data-campaign-draft={d.id} style={{ fontSize: 13, color: SA.soft, lineHeight: 1.5 }}><button type="button" style={nameBtn} onClick={() => setOpen(d.id)}>{d.name}</button> <span style={small}>· {d.vertical_word || 'unclassified'}{d.engine_word ? ` · ${d.engine_word}` : ''}{d.steps ? ` · ${num(d.steps)} step${d.steps === 1 ? '' : 's'}` : ''}{d.built_on ? ` · built ${md(d.built_on)}` : ''}</span></li>)}
          </ul>
          {drafts.length > DRAFTS_SHOWN && !draftsOnly && <button type="button" aria-expanded={allDrafts} onClick={() => setAllDrafts(v => !v)} style={{ ...nameBtn, fontSize: 12.5, fontWeight: 400, alignSelf: 'flex-start', minHeight: 24 }}>{allDrafts ? 'Show fewer' : `Show all ${num(drafts.length)} drafts`}</button>}
          <span style={note}>A sequence built in Apollo that none of our mailboxes has sent. It has no number and stands in no rate; its first send makes it a campaign.</span>
        </section>
      )}
      {said && <div role="status" style={{ fontSize: 13, color: SA.text }}>{said}</div>}
      {error && <ErrorNote message={error} />}
      {all.length === 0 ? <div data-campaigns-empty style={{ ...card, padding: 18, ...note }}>No campaign is filed yet. A campaign appears after the next Apollo sync sees a sequence one of our mailboxes sent{canEdit ? ', or with Sync campaigns.' : '.'}</div>
        : draftsOnly ? null : rows.length === 0 ? <div style={{ ...card, padding: 18, ...note }}>No campaign matches these filters.</div> : narrow ? cards : table}
      {!draftsOnly && (data.outlook_rows || []).length > 0 && (
        <section data-campaign-outlook aria-label="Outlook mail, credited" style={{ ...card, padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={lbl}>Outlook mail · computed, not a campaign</span>
          {data.outlook_rows.map(o => <div key={o.key} style={{ fontSize: 13, color: SA.soft, ...numStyle }}><span style={{ color: SA.text, fontWeight: 500 }}>{o.name}</span> · {num(o.companies)} {o.companies === 1 ? 'company' : 'companies'} only Outlook reached · meetings {num(o.meetings)} · opportunities {num(o.opportunities)} · signed {num(o.signed)}</div>)}
          <span style={note}>{data.credit.words}</span>
        </section>
      )}
      {shelved.length > 0 && (
        <section data-campaign-archived aria-label="Archived in Apollo" style={{ ...card, padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button type="button" aria-expanded={shelfOpen} onClick={() => setShelfOpen(v => !v)} style={{ ...nameBtn, ...lbl, alignSelf: 'flex-start', minHeight: 24 }}>{shelfOpen ? '▾' : '▸'} Archived in Apollo · {num(shelved.length)}</button>
          {shelfOpen && (
            <>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                {shelved.map(a => <li key={a.id} data-campaign-archived-row={a.id} style={{ fontSize: 13, color: SA.soft, lineHeight: 1.5 }}><button type="button" style={nameBtn} onClick={() => setOpen(a.id)}>{a.name}</button> <span style={small}>· {a.status === DRAFT ? 'built, not sent' : a.status}{a.last_sent_on ? ` · last send ${md(a.last_sent_on)}` : ''} · archived {md(a.archived_on)}</span></li>)}
              </ul>
              <span style={note}>A sequence archived in Apollo. It keeps its history and stands in no count above; restored in Apollo, it comes back with the next sync.</span>
            </>
          )}
        </section>
      )}
      {all.some(c => c.partial) && <div style={note}>{data.partial_note}</div>}
      {open && <CampaignDrawer businessId={businessId} id={open} canEdit={canEdit} members={members} options={data} onClose={() => setOpen(null)} onChanged={load} />}
    </div>
  );
}
