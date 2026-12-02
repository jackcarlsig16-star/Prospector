import { useState, useEffect, useCallback } from 'react';
import { SA, SA_TYPE } from '../theme';
import { goalsApi } from './goalsApi';
import { ErrorNote, Btn, Chip, cardStyle, h3Style, inputStyle, numStyle } from './goalsUi';
import { num } from './funnel/funnelText';
import { readOpenKey, openKeyOf, onScoutOpen } from '../../scout/scoutOpen';

// company-context-v1 X2 - Sales › Settings › Company context: what the workspace knows about itself, one fact per row,
// read by every draft. Rows by kind; in each kind the proposed rows sit above the active ones. An owner or admin adds,
// edits, retires, accepts and declines; a member proposes a row and reads; a viewer reads. Import from text is ONE
// model call that files proposed rows - nothing a model wrote is active until an owner or admin accepts it.
// Every write is plan -> act on the server; the note that follows carries its Undo.
const small = { fontSize: 13, color: SA.muted };
const field = { ...inputStyle, height: 34, fontSize: 13 };
const area = { ...inputStyle, height: 'auto', padding: '8px 12px', fontSize: 13, lineHeight: 1.45, width: '100%', resize: 'vertical' };
const GROUP_WORD = { proof_point: 'Proof points', voice: 'Voice rules', angle: 'Angles', objection: 'Objections and answers', about: 'About us', never: 'Never say', ask: 'The ask' };
const GROUP_NOTE = {
  proof_point: 'A number or named fact a draft may cite. Only these numbers pass the draft check.',
  voice: 'How we write. The first rows ride in every draft beside the sender’s own voice profile.',
  angle: 'Why one kind of buyer cares. A draft reads the angle of the record’s vertical, then its kind, then All.',
  objection: 'An objection and our answer, one row.',
  about: 'What the company is, one sentence per row.',
  never: 'A phrase or claim no draft makes.',
  ask: 'The standard ask of a first email. The first active row is used.',
};
const SOURCE_WORD = { typed: 'typed', import: 'from an import', call: 'from a call note', reply: 'from a reply' };
const clip = (s, n = 60) => (s.length > n ? `${s.slice(0, n)}…` : s);
const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

function Row({ row, segments, canEdit, busy, flash, onOp }) {
  const [edit, setEdit] = useState(null);
  const what = `${row.kind_word}: ${clip(row.text)}`;
  const meta = row.status === 'proposed'
    ? [`proposed${row.created_by ? ` by ${row.mine ? 'you' : row.created_by}` : ''}`, SOURCE_WORD[row.source], row.confidence === 'inferred' ? 'read between the lines' : null, canEdit ? null : 'waiting for an owner'].filter(Boolean).join(' · ')
    : [SOURCE_WORD[row.source], row.created_by ? `by ${row.mine ? 'you' : row.created_by}` : null, row.status === 'retired' ? 'retired' : null].filter(Boolean).join(' · ');
  const tone = row.status === 'proposed' ? SA.warn : row.status === 'retired' ? SA.borderStrong : SA.good;
  return (
    <li data-context-row={row.id} data-status={row.status} style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '10px 8px', borderTop: `1px solid ${SA.border}`, background: flash ? SA.surface2 : 'transparent', borderRadius: flash ? 8 : 0 }}>
      {edit ? (
        <form onSubmit={async e => { e.preventDefault(); if (await onOp({ op: 'edit', id: row.id, text: edit.text, segment: edit.segment }, `Saved the ${row.kind_word}.`)) setEdit(null); }} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <textarea aria-label={`Text of ${what}`} value={edit.text} rows={3} onChange={e => setEdit(d => ({ ...d, text: e.target.value }))} style={area} />
          <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <select aria-label={`Segment of ${what}`} value={edit.segment} onChange={e => setEdit(d => ({ ...d, segment: e.target.value }))} style={field}>{segments.map(s => <option key={s.id} value={s.id}>{s.word}</option>)}</select>
            <Btn type="submit" disabled={busy || !edit.text.trim()} style={{ height: 34 }}>Save</Btn>
            <button type="button" className="ui-link" style={{ fontSize: 13 }} onClick={() => setEdit(null)}>Cancel</button>
          </span>
        </form>
      ) : (
        <>
          <span style={{ fontSize: 14, color: row.status === 'retired' ? SA.muted : SA.text, lineHeight: 1.45, overflowWrap: 'anywhere' }}>{row.text}</span>
          <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <Chip>{row.segment_word}</Chip>
            <Chip color={tone}>{row.status}</Chip>
            <span style={{ ...small, flex: '1 1 160px', minWidth: 0 }}>{meta}</span>
            {canEdit && row.status === 'proposed' && (
              <>
                <Btn primary disabled={busy} style={{ height: 34 }} aria-label={`Accept proposed ${what}`} onClick={() => onOp({ op: 'accept', id: row.id }, `Accepted the ${row.kind_word}. Drafts read it from now on.`)}>Accept</Btn>
                <Btn disabled={busy} style={{ height: 34 }} aria-label={`Decline proposed ${what}`} onClick={() => onOp({ op: 'decline', id: row.id }, `Declined the ${row.kind_word}.`)}>Decline</Btn>
              </>
            )}
            {canEdit && row.status !== 'retired' && <button type="button" className="ui-link" style={{ fontSize: 13 }} disabled={busy} aria-label={`Edit ${what}`} onClick={() => setEdit({ text: row.text, segment: row.segment })}>Edit</button>}
            {canEdit && row.status === 'active' && <button type="button" className="ui-link" style={{ fontSize: 13 }} disabled={busy} aria-label={`Retire ${what}`} onClick={() => onOp({ op: 'retire', id: row.id }, `Retired the ${row.kind_word}. Drafts no longer read it.`)}>Retire</button>}
            {canEdit && row.status === 'retired' && <button type="button" className="ui-link" style={{ fontSize: 13 }} disabled={busy} aria-label={`Restore ${what}`} onClick={() => onOp({ op: 'restore', id: row.id }, `Restored the ${row.kind_word}.`)}>Restore</button>}
          </span>
        </>
      )}
    </li>
  );
}

// The owner's two numbers: imports a day, and how long a declined proposal stays suppressed (empty = the default).
function Numbers({ data, busy, onSave }) {
  const [cap, setCap] = useState(String(data.import.max));
  const [days, setDays] = useState(data.decline.set == null ? '' : String(data.decline.set));
  const whole = (v, [lo, hi]) => /^\d+$/.test(v.trim()) && Number(v) >= lo && Number(v) <= hi;
  const capOk = whole(cap, data.import.range), daysOk = days.trim() === '' || whole(days, data.decline.range);
  const daysValue = days.trim() === '' ? null : Number(days);
  if (!data.can_set) return <span data-context-numbers-read style={small}>Imports: {num(data.import.max)} a day. A declined proposal is not proposed again for {num(data.decline.days)} days. The workspace owner sets these.</span>;
  return (
    <div data-context-numbers style={{ display: 'flex', gap: 16, alignItems: 'flex-end', flexWrap: 'wrap' }}>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 4, ...small }}>
        Imports a day ({data.import.range[0]} to {data.import.range[1]})
        <span style={{ display: 'inline-flex', gap: 6 }}>
          <input inputMode="numeric" value={cap} onChange={e => setCap(e.target.value)} style={{ ...field, width: 90 }} />
          <Btn disabled={busy || !capOk || Number(cap) === data.import.max} style={{ height: 34 }} aria-label="Save imports a day" onClick={() => onSave({ context_import_cap: Number(cap) }, 'Saved the import cap.')}>Save</Btn>
        </span>
      </label>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 4, ...small }}>
        Days a declined proposal stays out ({data.decline.range[0]} to {data.decline.range[1]})
        <span style={{ display: 'inline-flex', gap: 6 }}>
          <input inputMode="numeric" value={days} placeholder={`default ${data.decline.default}`} disabled={data.decline.pending} onChange={e => setDays(e.target.value)} style={{ ...field, width: 110 }} />
          <Btn disabled={busy || data.decline.pending || !daysOk || daysValue === data.decline.set} style={{ height: 34 }} aria-label="Save the decline window" onClick={() => onSave({ context_decline_days: daysValue }, 'Saved the decline window.')}>Save</Btn>
        </span>
      </label>
      <span style={{ ...small, flex: '1 1 220px' }}>In use: {num(data.decline.days)} days.{data.decline.pending ? ' Not set up yet: its migration has not run, so it reads the default.' : ''}</span>
    </div>
  );
}

export default function CompanyContextSettings({ businessId, canPropose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(false);
  const [segment, setSegment] = useState('any');
  const [retired, setRetired] = useState(false);
  const [text, setText] = useState('');
  const [missed, setMissed] = useState(null);
  const [draft, setDraft] = useState({ kind: 'proof_point', segment: 'all', text: '' });
  const [flashId, setFlashId] = useState(() => readOpenKey('context'));
  const load = useCallback(() => goalsApi.companyContext(businessId).then(d => { setData(d); setError(''); }).catch(e => setError(e.message)), [businessId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => onScoutOpen(p => { const key = openKeyOf('context', p.open); if (key) setFlashId(key); }), []);
  useEffect(() => { if (flashId && data) document.querySelector(`[data-context-row="${flashId}"]`)?.scrollIntoView?.({ block: 'center' }); }, [flashId, data]);

  if (!data) return error ? <ErrorNote message={error} /> : null;
  const canEdit = data.can_edit;
  const act = async (fn, done) => {
    setBusy(true); setError(''); setNote(null);
    try { const r = await fn(); await load(); setNote({ text: typeof done === 'function' ? done(r) : r?.unchanged ? 'Nothing changed.' : done, eventId: r?.event?.id || null }); return true; }
    catch (e) { setError(e.message); if (e.status === 409 || e.status === 404) load(); return false; }
    finally { setBusy(false); }
  };
  const onOp = (body, done) => act(async () => goalsApi.actCompanyContext(businessId, (await goalsApi.planCompanyContext(businessId, body)).confirm), done);
  const undo = () => act(() => goalsApi.undoCompanyContext(businessId, note.eventId).then(r => ({ ...r, event: null })), 'Undone.');
  const add = async () => { if (await onOp({ op: canEdit ? 'add' : 'propose', ...draft, text: draft.text.trim() }, canEdit ? 'Added. Drafts read it from now on.' : 'Proposed. It waits for an owner or admin.')) setDraft(d => ({ ...d, text: '' })); };
  const runImport = async () => {
    const ok = await act(() => goalsApi.importCompanyContext(businessId, text), r => {
      setMissed(r.not_imported?.length ? r.not_imported : null);
      const s = r.skipped, left = [s.duplicate && `${num(s.duplicate)} already on file`, s.declined && `${num(s.declined)} declined in the last ${num(r.decline_days)} days`, s.pii && `${num(s.pii)} holding an address or phone`, s.invalid && `${num(s.invalid)} that could not be read`].filter(Boolean);
      return `Proposed ${plural(r.proposed.length, 'row')} for review${left.length ? ` · left out: ${left.join(', ')}` : ''}${r.not_imported?.length ? ` · ${plural(r.not_imported.length, 'source line')} not imported, listed below` : ''}${r.cost_usd != null ? ` · cost $${r.cost_usd.toFixed(4)}` : ''}.`;
    });
    if (ok) setText('');
  };

  const shown = data.rows.filter(r => segment === 'any' || r.segment === segment);
  const used = new Set(data.rows.map(r => r.segment));
  const total = data.rows.length, capLeft = data.import.max - data.import.used;
  const tooLong = text.length > data.import.text_max;

  return (
    <section data-company-context aria-labelledby="h-company-context" style={{ ...cardStyle, maxWidth: 980, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div>
        <h2 id="h-company-context" style={h3Style}>Company context</h2>
        <p style={{ ...small, margin: '4px 0 0' }}>
          What this workspace knows about itself, one fact per row. Every draft reads the active rows: Write email, Scout’s draft and the Today panel. A proposed row is in no draft until an owner or admin accepts it. Rows are retired, never deleted. {canEdit ? '' : canPropose ? 'You can propose a row; an owner or admin accepts it.' : 'You have view access, so this is read-only.'}
        </p>
      </div>
      {error && <ErrorNote message={error} />}
      {note && <span role="status" style={{ fontSize: 13, color: SA.good }}>{note.text}{note.eventId && <> <button type="button" className="ui-link" style={{ fontSize: 13 }} disabled={busy} onClick={undo}>Undo</button></>}</span>}

      {canEdit && (
        <form data-context-import onSubmit={e => { e.preventDefault(); runImport(); }} style={{ display: 'flex', flexDirection: 'column', gap: 8, borderTop: `1px solid ${SA.border}`, paddingTop: 12 }}>
          <b style={{ fontSize: 14, fontWeight: 600, color: SA.text }}>Import from text</b>
          <span style={small}>Paste anything the company wrote about itself: project instructions, a deck’s text, a one-pager. One AI call proposes rows (up to {num(data.import.rows_max)}); each waits below for Accept or Decline. Addresses and phone numbers are removed before the text is read.</span>
          <textarea aria-label="Text to import" value={text} rows={5} disabled={busy} onChange={e => setText(e.target.value)} placeholder="Paste text here" style={area} />
          <span style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <Btn type="submit" disabled={busy || !text.trim() || tooLong || capLeft <= 0}>{busy && text ? 'Reading…' : 'Import'}</Btn>
            <span data-import-use style={{ ...small, ...numStyle, color: tooLong ? SA.warn : SA.muted }}>{num(text.length)} of {num(data.import.text_max)} characters · {num(data.import.used)} of {num(data.import.max)} imports used today{capLeft <= 0 ? ' · the cap is reached' : ''}{busy && text ? ' · a long text can take a few minutes' : ''}</span>
          </span>
        </form>
      )}

      {missed && (
        <section data-import-missed aria-labelledby="h-import-missed" style={{ display: 'flex', flexDirection: 'column', gap: 6, borderTop: `1px solid ${SA.border}`, paddingTop: 12 }}>
          <span style={{ display: 'flex', gap: 12, alignItems: 'baseline', flexWrap: 'wrap' }}>
            <b id="h-import-missed" style={{ fontSize: 14, fontWeight: 600, color: SA.text }}>{plural(missed.length, 'source line')} not imported</b>
            <button type="button" className="ui-link" style={{ fontSize: 13 }} onClick={() => setMissed(null)}>Hide</button>
          </span>
          <span style={small}>The import returned no row for these lines of the text. An import splits, merges and drops lines; add any that matter by hand. This list is gone when the page reloads.</span>
          <ol style={{ margin: 0, paddingLeft: 22, display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 320, overflowY: 'auto' }} tabIndex={0} aria-label="Source lines not imported">
            {missed.map(l => (
              <li key={l.n} value={l.n} data-missed-line={l.n} style={{ fontSize: 13, color: SA.text, lineHeight: 1.45, overflowWrap: 'anywhere' }}>
                {l.text} <button type="button" className="ui-link" style={{ fontSize: 13 }} aria-label={`Use source line ${l.n} as a new row`} onClick={() => { setDraft(d => ({ ...d, text: l.text.slice(0, data.text_max) })); document.querySelector('[data-context-add] textarea')?.focus(); }}>Use as a new row</button>
              </li>
            ))}
          </ol>
        </section>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, borderTop: `1px solid ${SA.border}`, paddingTop: 12 }}>
        <Numbers key={`${data.import.max}-${data.decline.set}`} data={data} busy={busy} onSave={(body, done) => act(() => goalsApi.saveCompanyContextSettings(businessId, body), done)} />
      </div>

      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', borderTop: `1px solid ${SA.border}`, paddingTop: 12 }}>
        <span data-context-counts style={{ fontSize: 13, color: SA.text, ...numStyle, flex: '1 1 240px' }}>
          {num(data.counts.active)} active · <b style={{ fontWeight: 600, color: data.counts.proposed ? SA.warn : SA.text }}>{num(data.counts.proposed)} proposed</b> · {num(data.counts.retired)} retired, of {plural(total, 'row')}
        </span>
        <select aria-label="Segment shown" value={segment} onChange={e => setSegment(e.target.value)} style={field}>
          <option value="any">All segments</option>
          {data.segments.filter(s => used.has(s.id)).map(s => <option key={s.id} value={s.id}>{s.word} · {num(data.rows.filter(r => r.segment === s.id).length)}</option>)}
        </select>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: SA.text }}>
          <input type="checkbox" checked={retired} onChange={e => setRetired(e.target.checked)} /> Show retired
        </label>
      </div>

      {total === 0 && <span data-context-empty style={small}>No rows yet, so every draft is written from the Brief alone. {canEdit ? 'Import a text above or add the first row below.' : ''}</span>}
      {data.kinds.map(k => {
        const rows = shown.filter(r => r.kind === k.id), all = data.rows.filter(r => r.kind === k.id);
        const of = s => rows.filter(r => r.status === s);
        const list = [...of('proposed'), ...of('active'), ...(retired ? of('retired') : [])];
        const hId = `h-context-${k.id}`;
        return (
          <section key={k.id} data-context-group={k.id} aria-labelledby={hId} style={{ display: 'flex', flexDirection: 'column', gap: 4, borderTop: `1px solid ${SA.border}`, paddingTop: 12 }}>
            <h3 id={hId} style={{ ...SA_TYPE.label, color: SA.muted, fontWeight: 500, margin: 0 }}>{GROUP_WORD[k.id]} · <span style={numStyle}>{num(all.filter(r => r.status === 'active').length)} active{all.some(r => r.status === 'proposed') ? ` · ${num(all.filter(r => r.status === 'proposed').length)} proposed` : ''} of {num(all.length)}</span></h3>
            <span style={small}>{GROUP_NOTE[k.id]}</span>
            {list.length === 0
              ? <span style={{ ...small, padding: '6px 0' }}>{all.length ? 'None in this view.' : 'None on file.'}</span>
              : <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>{list.map(r => <Row key={`${r.id}-${r.stamp}`} row={r} segments={data.segments} canEdit={canEdit} busy={busy} flash={r.id === flashId} onOp={onOp} />)}</ul>}
          </section>
        );
      })}

      {(canEdit || canPropose) && (
        <form data-context-add onSubmit={e => { e.preventDefault(); if (draft.text.trim()) add(); }} style={{ display: 'flex', flexDirection: 'column', gap: 8, borderTop: `1px solid ${SA.border}`, paddingTop: 12 }}>
          <b style={{ fontSize: 14, fontWeight: 600, color: SA.text }}>{canEdit ? 'Add a row' : 'Propose a row'}</b>
          <textarea aria-label="New row text" value={draft.text} rows={2} maxLength={data.text_max} onChange={e => setDraft(d => ({ ...d, text: e.target.value }))} placeholder={`One fact, up to ${data.text_max} characters. No email address or phone number.`} style={area} />
          <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <select aria-label="New row kind" value={draft.kind} onChange={e => setDraft(d => ({ ...d, kind: e.target.value }))} style={field}>{data.kinds.map(k => <option key={k.id} value={k.id}>{k.word}</option>)}</select>
            <select aria-label="New row segment" value={draft.segment} onChange={e => setDraft(d => ({ ...d, segment: e.target.value }))} style={field}>{data.segments.map(s => <option key={s.id} value={s.id}>{s.word}</option>)}</select>
            <Btn type="submit" disabled={busy || !draft.text.trim()} style={{ height: 34 }}>{canEdit ? 'Add row' : 'Propose row'}</Btn>
          </span>
        </form>
      )}
    </section>
  );
}
