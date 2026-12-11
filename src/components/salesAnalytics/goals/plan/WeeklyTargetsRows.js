import { useState, useEffect, useCallback, useRef } from 'react';
import { SA } from '../../theme';
import { goalsApi } from '../goalsApi';
import { cardStyle, h3Style, numStyle, rowStyle, ErrorNote } from '../goalsUi';
import Button from '../../../../ui/Button';
import Modal from '../../../../ui/overlay/Modal';
import ConfirmCard from '../../../../ui/overlay/ConfirmCard';
import Field from '../../../../ui/Field';
import Segmented from '../../../../ui/Segmented';

// scorecard-2027-v1 Stage 1 - Settings › Plan targets: the three rows that move the weekly targets file. Each says
// what is stored before its button. Import shows the diff before anything is written; Write now asks when the week
// already has rows; Download leaves no event. The owner imports and undoes; a member writes; a viewer downloads.
// Stage 2: the Fortune 500 list row (the same diff-first import; amber while there is no list) and "Type this week's
// actuals" - the two measures Prospector cannot count, typed by the owner in one Modal, each save one event with Undo.
const when = iso => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const weekWord = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const stateStyle = { fontSize: 13, color: SA.muted, ...numStyle };
const onFileWord = v => (v ? `${v.value}${v.source === 'typed' ? '' : ` (${v.source})`}` : 'Not typed');

function Row({ title, says, state, warn = false, children, ...rest }) {
  return (
    <div style={{ ...rowStyle, alignItems: 'flex-start', flexWrap: 'wrap' }} {...rest}>
      <div style={{ flex: '1 1 320px', minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 500, color: SA.text }}>{title}</div>
        <div style={{ fontSize: 13, color: SA.muted, lineHeight: 1.5 }}>{says}</div>
      </div>
      <div style={{ flex: '0 1 260px', ...stateStyle, color: warn ? SA.warn : SA.muted }} data-row-state>{state}</div>
      <div style={{ display: 'flex', gap: 8, flex: 'none' }}>{children}</div>
    </div>
  );
}

export default function WeeklyTargetsRows({ businessId, isOwner, canWrite }) {
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  const [said, setSaid] = useState('');
  const [file, setFile] = useState(null);
  const [ask, setAsk] = useState(null);
  const [list, setList] = useState(null);
  const [typing, setTyping] = useState(null);
  const [busy, setBusy] = useState(false);
  const pick = useRef(null);
  const pickList = useRef(null);
  const load = useCallback(() => goalsApi.weeklyTargets(businessId).then(setState).catch(e => setError(e.message)), [businessId]);
  useEffect(() => { load(); }, [load]);
  if (error && !state) return <ErrorNote message={error} />;
  if (!state) return <span style={{ fontSize: 13, color: SA.muted }}>Loading…</span>;

  const run = async (work, done) => { setBusy(true); setError(''); try { const r = await work(); setSaid(done(r)); await load(); return r; } catch (e) { setError(e.message); return null; } finally { setBusy(false); } };
  const choose = async e => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    const csv = await f.text();
    setSaid(''); setFile({ name: f.name, csv, diff: null, refused: '' });
    try { const d = await goalsApi.importWeeklyTargets(businessId, { csv, filename: f.name }); setFile(x => x && { ...x, diff: d.diff }); }
    catch (err) { setFile(x => x && { ...x, refused: err.message }); }
  };
  const apply = async () => { const r = await run(() => goalsApi.importWeeklyTargets(businessId, { csv: file.csv, filename: file.name, apply: true }), d => (d.applied ? `Weekly targets imported: ${d.line}.` : d.nothing)); if (r) setFile(null); };
  const undo = () => run(() => goalsApi.undoWeeklyImport(businessId, state.last_import.id), () => 'Undone. The weekly targets are as they were before that import.');
  const wrote = d => `Actuals written for the week of ${weekWord(d.week_start)}: ${d.written.length} measures${d.kept_typed.length ? `, ${d.kept_typed.length} typed kept` : ''}.`;
  const writeNow = async (confirm = false) => {
    setBusy(true); setError('');
    try { const d = await goalsApi.writeWeeklyActuals(businessId, confirm ? { confirm: true } : {}); setAsk(null); setSaid(wrote(d)); await load(); }
    catch (e) { if (e.status === 409 && !confirm) setAsk(e.message); else { setAsk(null); setError(e.message); } }
    finally { setBusy(false); }
  };
  const chooseList = async e => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    const csv = await f.text();
    setSaid(''); setList({ name: f.name, csv, diff: null, unmatched: [], refused: '' });
    try { const r = await goalsApi.importFortune500(businessId, { csv, filename: f.name }); setList(x => x && { ...x, diff: r.diff, unmatched: r.unmatched }); }
    catch (err) { setList(x => x && { ...x, refused: err.message }); }
  };
  const applyList = async () => { const r = await run(() => goalsApi.importFortune500(businessId, { csv: list.csv, filename: list.name, apply: true }), r2 => (r2.applied ? `Fortune 500 list imported: ${r2.line}.` : r2.nothing)); if (r) setList(null); };
  const undoList = () => run(() => goalsApi.undoWeeklyImport(businessId, state.fortune500.last_import.id), () => 'Undone. The Fortune 500 flags are as they were before that list.');
  const typedWeek = typing && state.typed.weeks.find(w => w.week_start === typing.week);
  const typedDirty = !!typing && state.typed.measures.some(m => typing.values[m.measure] !== '');
  const saveTyped = async () => {
    const values = Object.fromEntries(Object.entries(typing.values).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)]));
    const r = await run(() => goalsApi.typeWeeklyActuals(businessId, { week: typing.week, values }), r2 => (r2.applied ? `Typed for the week of ${weekWord(r2.week_start)}: ${r2.typed.map(t => `${t.label} ${t.value}`).join(' · ')}.` : r2.nothing));
    if (r) setTyping(null);
  };
  const undoTyped = () => run(() => goalsApi.undoWeeklyImport(businessId, state.typed.last.id), () => 'Undone. The typed values are as they were before that save.');
  const imp = state.last_import && !state.last_import.undone ? state.last_import : null;
  const d = file?.diff, f5 = state.fortune500, ld = list?.diff, thisWeek = state.typed.weeks[0];
  const blank = Object.fromEntries(state.typed.measures.map(m => [m.measure, '']));

  return (
    <section data-weekly-targets aria-label="Weekly targets" style={{ ...cardStyle, display: 'flex', flexDirection: 'column', maxWidth: 960 }}>
      <h2 style={{ ...h3Style, paddingBottom: 12 }}>Plan targets · Weekly targets</h2>
      <Row data-row="import" title="Import weekly targets (CSV)" says="The 2027 sheet's exact columns. Importing again replaces only the weeks that differ."
        warn={!state.weeks} state={state.weeks ? `${state.weeks} weeks${imp ? ` · imported ${when(imp.at)} by ${imp.by}` : ''}` : 'Nothing imported yet'}>
        {isOwner && state.can_undo_import && <Button size="sm" variant="secondary" disabled={busy} onClick={undo}>Undo</Button>}
        {isOwner && <Button size="sm" variant="secondary" disabled={busy} onClick={() => pick.current.click()}>Import…</Button>}
        <input ref={pick} type="file" accept=".csv,text/csv" aria-label="Weekly targets file" onChange={choose} style={{ display: 'none' }} />
      </Row>
      <Row data-row="fortune500" title="Import Fortune 500 list (CSV)" says="Marks which companies count toward “Fortune 500 reached”: a Company column and a Domain column. Matched by domain, then by the exact name."
        warn={f5.list == null} state={f5.list == null ? 'No list yet · the gauge reads “No list yet”' : `${f5.list} companies on the list · ${f5.flagged} flagged · ${f5.unmatched} not found · imported ${when(f5.last_import.at)} by ${f5.last_import.by}`}>
        {isOwner && f5.can_undo && <Button size="sm" variant="secondary" disabled={busy} onClick={undoList}>Undo</Button>}
        {isOwner && <Button size="sm" variant="secondary" disabled={busy} onClick={() => pickList.current.click()}>Import…</Button>}
        <input ref={pickList} type="file" accept=".csv,text/csv" aria-label="Fortune 500 list file" onChange={chooseList} style={{ display: 'none' }} />
      </Row>
      <Row data-row="write" title="Write last week's actuals" says="For a Monday the scheduler did not run. Writes the actuals for the closed week from Prospector's own counts."
        state={state.last_write ? `last written ${when(state.last_write.at)} · week of ${weekWord(state.last_write.week_start)} · by ${state.last_write.by}` : 'Not written yet'}>
        {canWrite && <Button size="sm" variant="secondary" disabled={busy} onClick={() => writeNow(false)}>Write now</Button>}
      </Row>
      <Row data-row="typed" title="Type this week's actuals" says="LinkedIn tasks and Fortune 500 reached have no count in Prospector. A typed value is never replaced by the Monday write."
        state={`week of ${weekWord(thisWeek.week_start)} · ${state.typed.measures.map(m => `${m.label} ${onFileWord(thisWeek.values[m.measure])}`).join(' · ')}`}>
        {isOwner && state.typed.can_undo && <Button size="sm" variant="secondary" disabled={busy} onClick={undoTyped}>Undo</Button>}
        {isOwner && <Button size="sm" variant="secondary" disabled={busy} onClick={() => { setSaid(''); setTyping({ week: thisWeek.week_start, values: blank }); }}>Type…</Button>}
      </Row>
      <Row data-row="export" title="Export weekly targets + actuals (CSV)" says="The same columns back out, with the actuals beside them. The deck's slide redraws from this file."
        state={`${state.weeks} weeks · ${state.weeks_with_actuals} with actuals`}>
        <a className="ui-btn ui-btn--secondary ui-btn--sm" href={goalsApi.weeklyTargetsCsvUrl(businessId)} target="_blank" rel="noreferrer">Download</a>
      </Row>
      {said && <span role="status" style={{ fontSize: 13, color: SA.soft, paddingTop: 12 }}>{said}</span>}
      {error && <ErrorNote message={error} />}
      {file && (
        <Modal label="Import weekly targets" onClose={() => setFile(null)} dirty={!!d} onSave={apply} saving={busy}
          footer={<><Button size="sm" variant="secondary" onClick={() => setFile(null)}>Cancel</Button><Button size="sm" variant="primary" disabled={!d || busy} onClick={apply}>{d ? `Import ${d.new + d.changed} weeks` : 'Import'}</Button></>}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 14, color: SA.text }}>
            <span style={{ ...stateStyle, color: SA.soft }}>{file.name}</span>
            {file.refused && <ErrorNote message={file.refused} />}
            {!d && !file.refused && <span style={stateStyle}>Reading the file…</span>}
            {d && (
              <dl data-import-diff style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '6px 16px', margin: 0, ...numStyle }}>
                <dt>Weeks in the file</dt><dd style={{ margin: 0 }}>{d.weeks}</dd>
                <dt>New weeks</dt><dd style={{ margin: 0 }}>{d.new}</dd>
                <dt>Weeks whose targets change</dt><dd style={{ margin: 0 }}>{d.changed}</dd>
                <dt>Weeks left as they are</dt><dd style={{ margin: 0 }}>{d.unchanged}</dd>
                <dt>Actual values taken as history</dt><dd style={{ margin: 0 }}>{d.actuals_imported}</dd>
              </dl>
            )}
            <span style={stateStyle}>The TOTAL row is skipped; totals are computed.</span>
            <span style={stateStyle}>The file's Actual rows are imported as read actuals only where Prospector has no row of its own, and only for weeks that have ended: history kept, never overwritten.</span>
            <span style={stateStyle}>A column the file lacks, or one it adds, stops the import and names the column. Nothing is half-written.</span>
          </div>
        </Modal>
      )}
      {list && (
        <Modal label="Import Fortune 500 list" onClose={() => setList(null)} dirty={!!ld} onSave={applyList} saving={busy}
          footer={<><Button size="sm" variant="secondary" onClick={() => setList(null)}>Cancel</Button><Button size="sm" variant="primary" disabled={!ld || busy} onClick={applyList}>{ld ? `Import ${ld.rows} companies` : 'Import'}</Button></>}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 14, color: SA.text }}>
            <span style={{ ...stateStyle, color: SA.soft }}>{list.name}</span>
            {list.refused && <ErrorNote message={list.refused} />}
            {!ld && !list.refused && <span style={stateStyle}>Reading the file…</span>}
            {ld && (
              <dl data-list-diff style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '6px 16px', margin: 0, ...numStyle }}>
                <dt>Companies in the file</dt><dd style={{ margin: 0 }}>{ld.rows}</dd>
                <dt>Found by domain</dt><dd style={{ margin: 0 }}>{ld.by_domain}</dd>
                <dt>Found by exact name</dt><dd style={{ margin: 0 }}>{ld.by_name}</dd>
                <dt>Not in Prospector</dt><dd style={{ margin: 0 }}>{ld.unmatched}</dd>
                <dt>Records newly flagged</dt><dd style={{ margin: 0 }}>{ld.flag_new}</dd>
                <dt>Records already flagged</dt><dd style={{ margin: 0 }}>{ld.flag_kept}</dd>
                <dt>Records whose flag is cleared</dt><dd style={{ margin: 0 }}>{ld.flag_removed}</dd>
              </dl>
            )}
            {ld && list.unmatched.length > 0 && <span data-list-unmatched style={stateStyle}>Not found, left alone: {list.unmatched.slice(0, 20).join(' · ')}{ld.unmatched > 20 ? ` · and ${ld.unmatched - 20} more` : ''}</span>}
            <span style={stateStyle}>The file is the whole list: a company it no longer names loses its flag. A name that matches nothing is listed and never guessed.</span>
          </div>
        </Modal>
      )}
      {typing && (
        <Modal label="Type this week's actuals" onClose={() => setTyping(null)} dirty={typedDirty} onSave={saveTyped} saving={busy}
          footer={<><Button size="sm" variant="secondary" onClick={() => setTyping(null)}>Cancel</Button><Button size="sm" variant="primary" disabled={!typedDirty || busy} onClick={saveTyped}>Save</Button></>}>
          <div data-typed-form style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: 14, color: SA.text }}>
            <div style={{ alignSelf: 'flex-start', maxWidth: '100%' }}><Segmented label="Week" items={state.typed.weeks.map(w => ({ id: w.week_start, label: `${w.word} · ${weekWord(w.week_start)}` }))} value={typing.week} onChange={week => setTyping({ week, values: blank })} /></div>
            {state.typed.measures.map(m => (
              <Field key={m.measure} label={m.label} htmlFor={`typed-${m.measure}`} hint={`On file: ${onFileWord(typedWeek.values[m.measure])}. Leave blank to keep it.`}>
                <input id={`typed-${m.measure}`} className="ui-input" type="number" inputMode="numeric" min="0" step="1" value={typing.values[m.measure]} onChange={e => setTyping(t => ({ ...t, values: { ...t.values, [m.measure]: e.target.value } }))} style={{ maxWidth: 160 }} />
              </Field>
            ))}
            <span style={stateStyle}>These two are typed because Prospector has no count of its own. Each save is one event; the latest can be undone.</span>
          </div>
        </Modal>
      )}
      {ask && (
        <Modal label="Write last week's actuals" bare onClose={() => setAsk(null)}>
          <ConfirmCard title={ask} confirm="Replace" busy={busy} onConfirm={() => writeNow(true)} onCancel={() => setAsk(null)} data-write-confirm />
        </Modal>
      )}
    </section>
  );
}
