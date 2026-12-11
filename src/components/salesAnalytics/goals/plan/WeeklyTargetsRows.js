import { useState, useEffect, useCallback, useRef } from 'react';
import { SA } from '../../theme';
import { goalsApi } from '../goalsApi';
import { cardStyle, h3Style, numStyle, rowStyle, ErrorNote } from '../goalsUi';
import Button from '../../../../ui/Button';
import Modal from '../../../../ui/overlay/Modal';
import ConfirmCard from '../../../../ui/overlay/ConfirmCard';

// scorecard-2027-v1 Stage 1 - Settings › Plan targets: the three rows that move the weekly targets file. Each says
// what is stored before its button. Import shows the diff before anything is written; Write now asks when the week
// already has rows; Download leaves no event. The owner imports and undoes; a member writes; a viewer downloads.
const when = iso => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const weekWord = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const stateStyle = { fontSize: 13, color: SA.muted, ...numStyle };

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
  const [busy, setBusy] = useState(false);
  const pick = useRef(null);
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
  const imp = state.last_import && !state.last_import.undone ? state.last_import : null;
  const d = file?.diff;

  return (
    <section data-weekly-targets aria-label="Weekly targets" style={{ ...cardStyle, display: 'flex', flexDirection: 'column', maxWidth: 960 }}>
      <h2 style={{ ...h3Style, paddingBottom: 12 }}>Plan targets · Weekly targets</h2>
      <Row data-row="import" title="Import weekly targets (CSV)" says="The 2027 sheet's exact columns. Importing again replaces only the weeks that differ."
        warn={!state.weeks} state={state.weeks ? `${state.weeks} weeks${imp ? ` · imported ${when(imp.at)} by ${imp.by}` : ''}` : 'Nothing imported yet'}>
        {isOwner && state.can_undo_import && <Button size="sm" variant="secondary" disabled={busy} onClick={undo}>Undo</Button>}
        {isOwner && <Button size="sm" variant="secondary" disabled={busy} onClick={() => pick.current.click()}>Import…</Button>}
        <input ref={pick} type="file" accept=".csv,text/csv" aria-label="Weekly targets file" onChange={choose} style={{ display: 'none' }} />
      </Row>
      <Row data-row="write" title="Write last week's actuals" says="For a Monday the scheduler did not run. Writes the actuals for the closed week from Prospector's own counts."
        state={state.last_write ? `last written ${when(state.last_write.at)} · week of ${weekWord(state.last_write.week_start)} · by ${state.last_write.by}` : 'Not written yet'}>
        {canWrite && <Button size="sm" variant="secondary" disabled={busy} onClick={() => writeNow(false)}>Write now</Button>}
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
      {ask && (
        <Modal label="Write last week's actuals" bare onClose={() => setAsk(null)}>
          <ConfirmCard title={ask} confirm="Replace" busy={busy} onConfirm={() => writeNow(true)} onCancel={() => setAsk(null)} data-write-confirm />
        </Modal>
      )}
    </section>
  );
}
