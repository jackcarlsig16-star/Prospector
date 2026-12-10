import { activeWeeksWord } from '../../../../utils/visitorMetrics';
import { useState } from 'react';
import { SA } from '../../theme';
import { goalsApi, OPEN_PIPELINE_RECORD } from '../goalsApi';
import { labelStyle, numStyle, h3Style, inputStyle, ErrorNote } from '../goalsUi';
import Button from '../../../../ui/Button';
import StatusPill from '../../../../ui/StatusPill';
import WriteEmail from '../compose/WriteEmail';
import { PaidDot, PAID_WORDS } from '../../../../ui/kit2';
import { exportWidgetCsv } from '../../exportCsv';
import { laWeekStart } from '../../periods';
import { num, md, plural, TYPE_WORD, GAP_CSV } from './funnelText';

// audience-funnel-v1 T9 - Gaps: where the funnel's own inputs are missing, one list per kind with one action each.
//   Audience unknown        Type it (the record's employees, source manual) · Fill all = the FREE lookup only
//                           (max_lookups 0: no enrich credit is spent from this button)
//   Touch unknown           Open the record
//   Visited, never touched  Add to-do · Draft email (one Claude call, in the Write email panel) · Add record first
//   People without a company  Link = the name becomes a target, so its people and headcount have a row to land on
//   Inconsistent visits     read-only
// A Viewer reads the lists and gets no button. Every list has a count and a CSV.
const KINDS = ['audience_unknown', 'touch_unknown', 'visited_untouched', 'people_no_company', 'inconsistent'];
const HELP = {
  audience_unknown: 'Approached companies with no headcount. They are left out of every audience sum until one is typed or found.',
  touch_unknown: 'Approached companies tied to their touches by name only, with no record id behind the match.',
  visited_untouched: 'Companies on the site that we have never emailed, called, met or messaged.',
  people_no_company: 'Emailed people whose company matched no record. Link turns the name into a target.',
  inconsistent: 'Companies with a visit row that stores more visitors than visits. Listed only; the visitor counts are under review.',
};
// D24: the roll-up number each kind of gap changes.
const AFFECTS = {
  audience_unknown: R => `Employer audience · ${num(R.audience.sum)}`,
  touch_unknown: R => `Companies approached · ${num(R.approached)}`,
  visited_untouched: R => `Companies approached · ${num(R.approached)} (these are not in it yet)`,
  people_no_company: R => `People emailed · ${num(R.people_emailed)}`,
  inconsistent: R => `Visited after we reached out · ${num(R.steps.find(x => x.key === 'visited').n)}`,
};
const SHOWN = 50;
const th = { ...labelStyle, textAlign: 'left', padding: '8px 10px', whiteSpace: 'nowrap' };
const td = { padding: '8px 10px', borderTop: `1px solid ${SA.track}`, fontSize: 13, color: SA.text, verticalAlign: 'middle' };
const openRecord = r => window.dispatchEvent(new CustomEvent(OPEN_PIPELINE_RECORD, { detail: { key: `${r.type}-${r.id}` } }));
const hasRecord = r => !!r.id && r.type !== 'name';

function TypeIt({ row, busy, onSave }) {
  const [v, setV] = useState('');
  const n = Number(v);
  const ok = /^\d+$/.test(v.trim()) && n > 0;
  return (
    <form onSubmit={e => { e.preventDefault(); if (ok) onSave(row, n); }} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
      <input inputMode="numeric" value={v} onChange={e => setV(e.target.value)} aria-label={`${row.partner ? 'Reach' : 'Employees'} at ${row.name}`} placeholder={row.partner ? 'Reach' : 'Employees'} style={{ ...inputStyle, height: 28, width: 96, fontSize: 13 }} />
      <Button size="sm" type="submit" disabled={!ok || busy} aria-label={`Save headcount for ${row.name}`}>Save</Button>
    </form>
  );
}

export default function FunnelGaps({ businessId, data, canEdit, isAdmin, meId, narrow, onChanged }) {
  const [kind, setKind] = useState('audience_unknown');
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [compose, setCompose] = useState(null);
  const g = data.gaps;
  const list = g.lists[kind];
  const rows = all ? list : list.slice(0, SHOWN);
  const act = async (key, fn, done) => {
    setBusy(key); setError(''); setNote('');
    try { const r = await fn(); setNote(done(r)); await onChanged(); }
    catch (e) { setError(e.message); }
    finally { setBusy(''); }
  };
  const saveHeadcount = (r, n) => act(`type-${r.key}`, () => goalsApi.editCompanyFields(businessId, r.type, r.id, r.partner ? { reach_employees: n } : { employees: n }), () => `${r.name}: ${num(n)} saved.`);
  const fillAll = () => act('fill', () => goalsApi.headcountFill(businessId, { max_lookups: 0 }), r => (r.ran === false ? `Not run: ${r.reason}` : r.line || 'Free lookup done.'));
  const link = r => act(`link-${r.key}`, () => goalsApi.createTarget(businessId, { name: r.name }), d => (d.already ? `${r.name} already has a record.` : `${r.name} is now a target.`));
  const addRecord = r => act(`add-${r.company_key}`, () => goalsApi.addToPipeline(businessId, { type: 'visitor', id: r.visit_id }), d => (d.already ? `${r.name} already has a record.` : `${r.name} is now a target.`));
  const addTodo = r => act(`todo-${r.company_key}`, () => goalsApi.createWeekGoal(businessId, { week_start: laWeekStart(), kind: 'todo', text: `Reach out to ${r.name} (on the site, never contacted)`, owner_user_id: meId || null, link_type: r.type, link_id: r.id }), () => `To-do added for ${r.name}.`);

  const actions = r => {
    if (!canEdit) return null;
    if (kind === 'audience_unknown') return hasRecord(r) ? <TypeIt row={r} busy={!!busy} onSave={saveHeadcount} /> : <span style={{ color: SA.muted }}>No record — link it first</span>;
    if (kind === 'touch_unknown') return hasRecord(r) ? <Button size="sm" variant="tertiary" aria-label={`Open ${r.name}`} onClick={() => openRecord(r)}>Open</Button> : <span style={{ color: SA.muted }}>No record</span>;
    if (kind === 'people_no_company') return <Button size="sm" disabled={!!busy} aria-label={`Link ${r.name}`} onClick={() => link(r)}>{busy === `link-${r.key}` ? 'Linking…' : 'Link'}</Button>;
    if (kind === 'visited_untouched') return r.id ? (
      <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
        <Button size="sm" disabled={!!busy} aria-label={`Add a to-do for ${r.name}`} onClick={() => addTodo(r)}>Add to-do</Button>
        <Button size="sm" variant="tertiary" aria-label={`Draft an email to ${r.name}, ${PAID_WORDS}`} onClick={() => setCompose({ type: r.type, id: r.id, name: r.name })}>Draft email <PaidDot /></Button>
      </span>
    ) : <Button size="sm" disabled={!!busy} aria-label={`Add ${r.name} as a record`} onClick={() => addRecord(r)}>Add record</Button>;
    return null;
  };
  const facts = r => {
    if (kind === 'visited_untouched') return [r.id ? TYPE_WORD[r.type] : 'No record', `last visit ${md(r.last_visit)}`, activeWeeksWord(r.visit_weeks)];
    if (kind === 'inconsistent') return [TYPE_WORD[r.type], activeWeeksWord(r.visit_weeks), `last visit ${md(r.last_visit)}`];
    if (kind === 'people_no_company') return [plural(r.people_emailed, 'person emailed', 'people emailed'), `first touch ${md(r.first_touch)}`];
    return [TYPE_WORD[r.type], `first touch ${md(r.first_touch)}`, plural(r.people_emailed, 'person emailed', 'people emailed')];
  };
  const rowKey = r => r.key || r.company_key;

  return (
    <section aria-label="Funnel gaps" data-funnel-gaps style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
        <h3 style={h3Style}>Gaps</h3>
        <span data-funnel-gaps-count style={{ fontSize: 13, color: SA.soft, ...numStyle }}>{plural(g.total, 'gap')} in the funnel’s inputs</span>
      </div>
      {/* D23 / D24: five rows, one per kind - its count, its name, one sentence, the roll-up number it changes, a CSV and the one way in. */}
      <ul data-funnel-gap-kinds style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column' }}>
        {KINDS.map(k => (
          <li key={k} data-gap-kind={k} style={{ display: 'flex', gap: '6px 12px', alignItems: 'center', flexWrap: 'wrap', padding: '10px 0', borderTop: `1px solid ${SA.track}`, fontSize: 13 }}>
            <button type="button" aria-expanded={kind === k} aria-label={`${data.gap_words[k]} ${g.counts[k]}`} onClick={() => { setKind(k); setAll(false); setNote(''); setError(''); }}
              style={{ display: 'inline-flex', alignItems: 'baseline', gap: 8, background: 'none', border: 0, padding: 0, cursor: 'pointer', font: 'inherit', color: SA.text, flex: '0 0 230px', textAlign: 'left' }}>
              <span aria-hidden="true" style={{ color: SA.muted, width: 10 }}>{kind === k ? '▾' : '▸'}</span>
              <b style={{ fontWeight: 600, fontSize: 16, ...numStyle, minWidth: 34 }}>{num(g.counts[k])}</b><span style={{ fontWeight: 600 }}>{data.gap_words[k]}</span>
            </button>
            <span style={{ color: SA.muted, flex: '1 1 300px', minWidth: 0 }}>
              {HELP[k]}
              {k === 'touch_unknown' && ` ${plural(g.email_rows_no_record, 'email row lands', 'email rows land')} on no record.`}
              {k === 'visited_untouched' && ` Since ${md(g.since)}; ${num(g.visited_untouched_noise)} marked as noise, listed last.`}
            </span>
            <span data-gap-affects style={{ color: SA.soft, ...numStyle, whiteSpace: 'nowrap' }}>Affects {AFFECTS[k](data.rollup)}</span>
            {k === 'audience_unknown' && canEdit && isAdmin && g.counts[k] > 0 && (
              <Button size="sm" disabled={!!busy} title="The free lookup only (name search, then the visit row's number). No enrich credit is spent." onClick={fillAll}>{busy === 'fill' ? 'Looking up…' : 'Fill all (free lookup)'}</Button>
            )}
            <Button size="sm" variant="tertiary" disabled={!g.counts[k]} aria-label={`Export ${data.gap_words[k]} as CSV`} onClick={() => exportWidgetCsv(`funnel_gap_${k}`, g.lists[k], GAP_CSV[k])}>CSV</Button>
          </li>
        ))}
      </ul>
      {/* campaign-tracking-v1 rulings 1440: the sources that say something no vertical rule reads - two counted lines. */}
      {(g.rules || []).length > 0 && <ul data-funnel-gap-rules style={{ listStyle: 'none', margin: 0, padding: '8px 0 0', borderTop: `1px solid ${SA.track}`, display: 'flex', flexDirection: 'column', gap: 2, fontSize: 13, color: SA.soft, ...numStyle }}>{g.rules.map(r => <li key={r.key} data-gap-rule={r.key}>{r.text}</li>)}</ul>}
      {error && <ErrorNote message={error} />}
      {note && <span role="status" style={{ fontSize: 13, color: SA.good }}>{note}</span>}
      {!list.length ? <span data-funnel-gap-empty style={{ fontSize: 13, color: SA.muted }}>Nothing missing here.</span> : narrow ? (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {rows.map(r => (
            <li key={rowKey(r)} data-gap-row style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '10px 0', borderTop: `1px solid ${SA.track}`, fontSize: 13 }}>
              <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><b style={{ fontWeight: 600, color: SA.text, overflowWrap: 'anywhere' }}>{r.name}</b>{r.noise && <StatusPill status="off">Noise</StatusPill>}</span>
              <span style={{ color: SA.soft }}>{facts(r).join(' · ')}</span>
              {actions(r)}
            </li>
          ))}
        </ul>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th scope="col" style={th}>Company</th><th scope="col" style={th}>What we know</th>{canEdit && kind !== 'inconsistent' && <th scope="col" style={th}>Action</th>}</tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={rowKey(r)} data-gap-row>
                  <td style={{ ...td, fontWeight: 600, minWidth: 180, overflowWrap: 'anywhere' }}><span style={{ display: 'inline-flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>{r.name}{r.noise && <StatusPill status="off">Noise</StatusPill>}</span></td>
                  <td style={{ ...td, color: SA.soft }}>{facts(r).join(' · ')}</td>
                  {canEdit && kind !== 'inconsistent' && <td style={{ ...td, whiteSpace: 'nowrap' }}>{actions(r)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.length > SHOWN && <button type="button" className="ui-link" style={{ fontSize: 13, alignSelf: 'flex-start' }} onClick={() => setAll(a => !a)}>{all ? `Show the first ${SHOWN}` : `Show all ${num(list.length)}`}</button>}
      {compose && <WriteEmail businessId={businessId} target={{ kind: 'compose', ...compose }} onClose={() => setCompose(null)} />}
    </section>
  );
}
