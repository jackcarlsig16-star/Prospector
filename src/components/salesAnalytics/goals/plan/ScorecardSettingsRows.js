import { useState, useEffect, useCallback } from 'react';
import { SA, saMono } from '../../theme';
import { goalsApi } from '../goalsApi';
import { cardStyle, h3Style, labelStyle, numStyle, rowStyle, ErrorNote } from '../goalsUi';
import Button from '../../../../ui/Button';
import { say, toast } from '../../../../ui/overlay/Toast';
import { SCORECARD_ROWS, SCORECARD_ROW_GROUPS, scorecardValueError, scorecardPairError } from '../../../../utils/weeklyTargets';

// scorecard-2027-v1 Stage 3c - Settings › Plan: the scorecard settings as rows (Board 5 S5-S7). A row is its name
// and one line, the value with its unit, when it last changed, and Save only while the typed value differs. Nothing
// is seeded: a row never typed shows the default every reader already uses. The owner types; everyone else reads.
const UNDO_MS = 8000;
const when = iso => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const dayWord = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const NOT_SET = 'Not set';
const word = (row, v) => (row.options ? row.options.find(o => o[0] === v)?.[1] || NOT_SET.toLowerCase() : v == null ? 'no date' : row.date ? dayWord(v) : `${v}${row.unit === '%' ? '%' : ` ${row.unit}`}`);
const parse = (row, text) => (text.trim() === '' ? null : row.date || row.options ? text : Number(text));
const monoStyle = { ...saMono, fontSize: 12, color: SA.muted, ...numStyle };

export default function ScorecardSettingsRows({ businessId, isOwner }) {
  const [rows, setRows] = useState(null);
  const [texts, setTexts] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(() => goalsApi.scorecardSettings(businessId).then(r => { setRows(r); setTexts({}); }).catch(e => setError(e.message)), [businessId]);
  useEffect(() => { load(); }, [load]);
  if (error && !rows) return <ErrorNote message={error} />;
  if (!rows) return <span style={{ fontSize: 13, color: SA.muted }}>Loading…</span>;
  const inForce = Object.fromEntries(rows.map(r => [r.key, r.value ?? r.default]));

  const save = async (row, was, value) => {
    setBusy(row.key); setError('');
    try {
      const r = await goalsApi.saveScorecardSetting(businessId, { key: row.key, value });
      await load();
      say({ text: `${row.group} · ${row.name}: ${word(row, was)} → ${value == null ? 'the default' : word(row, value)}.`, ms: UNDO_MS,
        undo: r.event_id ? async () => { await goalsApi.undoScorecardSetting(businessId, r.event_id); await load(); toast(`Undone. ${row.name} is ${word(row, was)} again.`); } : null });
    } catch (e) { setError(e.message); } finally { setBusy(''); }
  };

  return (
    <section data-scorecard-settings aria-label="Scorecard settings" style={{ ...cardStyle, display: 'flex', flexDirection: 'column', maxWidth: 960 }}>
      <h2 style={h3Style}>Plan targets · Scorecard settings</h2>
      <span style={{ fontSize: 13, color: SA.muted, lineHeight: 1.5, paddingTop: 4 }}>{isOwner ? 'A row never typed uses the default shown. Clear a value to go back to it.' : 'The workspace owner sets these.'}</span>
      {SCORECARD_ROW_GROUPS.map(group => (
        <div key={group} role="group" aria-label={group} data-scorecard-group={group}>
          <h3 style={{ ...labelStyle, margin: 0, padding: '20px 0 8px' }}>{group}</h3>
          {SCORECARD_ROWS.filter(r => r.group === group).map(row => {
            const stored = rows.find(x => x.key === row.key), shown = stored.value ?? stored.default;
            const initial = shown == null ? '' : String(shown), text = texts[row.key] ?? initial, value = parse(row, text);
            const dirty = text !== initial && !(value === null && stored.value === null);
            const wrong = dirty ? scorecardValueError(row, value) || scorecardPairError(row, value, inForce) : null;
            const id = `scorecard-${row.key}`;
            const submit = () => { if (dirty && !wrong && !busy) save(row, shown, value); };
            return (
              <div key={row.key} data-row={row.key} style={{ ...rowStyle, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                  <label htmlFor={isOwner ? id : undefined} style={{ display: 'block', fontSize: 14, fontWeight: 500, color: SA.text }}>{row.name}</label>
                  <div style={{ fontSize: 13, color: SA.muted, lineHeight: 1.5 }}>{row.says}</div>
                </div>
                <div style={{ flex: '0 0 200px', display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {isOwner ? (
                    row.options ? (
                      <select id={id} className="ui-input" value={text} aria-invalid={!!wrong} aria-describedby={wrong ? `${id}-alert` : undefined} onChange={e => setTexts(t => ({ ...t, [row.key]: e.target.value }))} style={{ width: 200 }}>
                        <option value="">{NOT_SET}</option>
                        {row.options.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                      </select>
                    ) : (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input id={id} className="ui-input" type={row.date ? 'date' : 'number'} inputMode={row.date ? undefined : row.int ? 'numeric' : 'decimal'} min={row.min} max={row.max} step={row.date ? undefined : row.int ? 1 : 'any'}
                        value={text} aria-invalid={!!wrong} aria-describedby={wrong ? `${id}-alert` : undefined} onChange={e => setTexts(t => ({ ...t, [row.key]: e.target.value }))}
                        onKeyDown={e => { if (e.key === 'Enter') submit(); }} style={{ ...numStyle, width: row.date ? 150 : 96 }} />
                      {row.unit && <span style={{ fontSize: 13, color: SA.soft, whiteSpace: 'nowrap' }}>{row.unit}</span>}
                    </div>
                    )
                  ) : <span data-row-value style={{ fontSize: 14, color: SA.text, ...numStyle }}>{word(row, shown)}</span>}
                  {wrong && <span id={`${id}-alert`} role="alert" style={{ fontSize: 13, color: SA.bad }}>{wrong}</span>}
                </div>
                <div data-row-changed style={{ flex: '1 1 170px', minWidth: 0, ...monoStyle, lineHeight: '34px' }}>
                  {stored.value == null ? (row.options ? 'not set · ' : 'default · ') : ''}{stored.last ? `${stored.last.undo ? 'undone ' : ''}${when(stored.last.at)} · ${stored.last.by}` : 'never changed'}
                </div>
                <div style={{ flex: '0 0 64px', display: 'flex', justifyContent: 'flex-end' }}>
                  {isOwner && dirty && <Button size="sm" variant="primary" disabled={!!wrong || !!busy} onClick={submit}>Save</Button>}
                </div>
              </div>
            );
          })}
        </div>
      ))}
      {error && <ErrorNote message={error} />}
    </section>
  );
}
