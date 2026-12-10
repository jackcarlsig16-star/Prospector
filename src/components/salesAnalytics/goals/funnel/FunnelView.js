import VisitorMetricsNote from '../VisitorMetricsNote';
import { ACTIVE_WEEKS_HEAD, activeWeeksWord } from '../../../../utils/visitorMetrics';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { SA } from '../../theme';
import { goalsApi, OPEN_PIPELINE_RECORD } from '../goalsApi';
import { cardStyle, labelStyle, numStyle, h3Style, inputStyle, ErrorNote } from '../goalsUi';
import useMediaQuery from '../../../../utils/useMediaQuery';
import { ToggleChip } from '../../../../ui/Chip';
import Segmented from '../../../../ui/Segmented';
import FilterSelect from '../../../../ui/FilterSelect';
import Button from '../../../../ui/Button';
import StatusPill from '../../../../ui/StatusPill';
import { sortRows } from '../../../../ui/DataTable';
import { exportWidgetCsv } from '../../exportCsv';
import FunnelTiers from './FunnelTiers';
import FunnelGaps from './FunnelGaps';
import FunnelFlow, { AlsoHappened } from './FunnelFlow';
import FunnelDrill, { ClientCard } from './FunnelDrill';
import ToggleRow from '../../../../ui/ToggleRow';
import { FUNNEL_COLORS } from '../../palette';
import { verbalYesWords } from '../../../../constants/funnelWords';
import { num, share, md, monthWord, plural, TYPE_WORD, stageWord, audienceOf, audienceText, stepAudience, rowAudience, cohortLabel, CHIPS, ACCOUNT_CSV, ROLLUP_CSV, rollupRows, copyText } from './funnelText';

// audience-funnel-v1 T4 - Dashboard › Funnel: the account funnel for one cohort over GET goals/account-funnel (the one
// read; this page formats it). Cohort = every approached company, one first-touch month, or a first-touch range. The
// employer audience and the partner reach are separate lines, and every sum says how many companies it left out as
// unknown. Constituency (transcript ruling A1) is derived on the server from stored fields; its chips narrow the tiles,
// the steps and the accounts together. AUDIT visitor-counts-reconcile R5 / A2: no distinct-visitor number or chip exists
// here - active weeks and identified people stand in, and the page says "Distinct visitors under review". Once a
// likelihood is typed the headline adds the expected audience, labelled as the model (A3).
// The polish (design D31-D46, audit A1-A22): the flow picture leads on desktop, the bar rows follow as the table view
// (a count beside its base, the share in grey after it, never "of the step before"), every count opens the companies
// behind it for checking, the counted audience is the floor with an amber estimate beside it only once an owner picks
// a rule, and a client won outside outreach is shown beside the funnel, never inside it unless the toggle says so. A Viewer reads; members act on gaps; the owner edits
// tiers in Settings › Funnel model.
const MODES = [{ id: 'all', label: 'All' }, { id: 'month', label: 'By month' }, { id: 'range', label: 'Range' }];
const SHOWN = 100;
const th = { ...labelStyle, textAlign: 'left', padding: '8px 10px', whiteSpace: 'nowrap' };
const td = { padding: '8px 10px', borderTop: `1px solid ${SA.track}`, fontSize: 13, color: SA.text, verticalAlign: 'top' };
const right = { textAlign: 'right', ...numStyle };
const openRecord = c => window.dispatchEvent(new CustomEvent(OPEN_PIPELINE_RECORD, { detail: { key: `${c.type}-${c.id}` } }));
const flag = v => (v ? '✓' : '—');

const COLS = [
  { id: 'name', label: 'Company', sortValue: c => c.name.toLowerCase() },
  { id: 'audience', label: 'Audience', num: true, sortValue: c => audienceOf(c) },
  { id: 'first_touch', label: 'First touch', sortValue: c => c.first_touch },
  { id: 'people_emailed', label: 'Emailed', num: true, sortValue: c => c.people_emailed },
  { id: 'visit_weeks', label: ACTIVE_WEEKS_HEAD, num: true, sortValue: c => c.visit_weeks },
  { id: 'people_identified', label: 'Identified', num: true, sortValue: c => c.people_identified },
  { id: 'replied', label: 'Replied', sortValue: c => Number(c.replied) },
  { id: 'meeting', label: 'Meeting', sortValue: c => Number(c.meeting) },
  { id: 'stage', label: 'Stage', sortValue: c => c.stage },
  { id: 'tier', label: 'Tier', sortValue: c => c.tier },
];

function Company({ c }) {
  const name = <span style={{ fontWeight: 600 }}>{c.name}</span>;
  return (
    <span style={{ display: 'inline-flex', gap: 6, alignItems: 'baseline', flexWrap: 'wrap' }}>
      {c.id ? <button type="button" className="ui-link" style={{ fontSize: 13, textAlign: 'left', fontWeight: 600 }} onClick={() => openRecord(c)}>{c.name}</button> : name}
      <span style={{ fontSize: 12, color: SA.muted }}>{TYPE_WORD[c.type]}{c.constituency !== TYPE_WORD[c.type] ? ` · ${c.constituency}` : ''}{c.client ? ' · client' : c.verbal_yes ? ' · verbal yes' : ''}{c.inbound_before ? ' · inbound first' : ''}</span>
    </span>
  );
}
const Audience = ({ c }) => (audienceOf(c) ? <span style={numStyle}>{num(audienceOf(c))}{c.type === 'partner' && <span style={{ color: SA.muted }}> reach</span>}</span> : <span style={{ color: SA.muted }}>unknown</span>);

function Tile({ value, label, sub }) {
  return (
    <div data-funnel-tile={label} style={{ flex: '1 1 200px', minWidth: 0, background: SA.inset, border: `1px solid ${SA.border}`, borderRadius: 10, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 2 }}>
      <span style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-0.02em', color: SA.text, ...numStyle }}>{value}</span>
      <span style={{ fontSize: 13, fontWeight: 600, color: SA.text }}>{label}</span>
      <span style={{ fontSize: 12, color: SA.muted, overflowWrap: 'anywhere' }}>{sub}</span>
    </div>
  );
}
// D3 / D4: the number carries the row; the bar is support, on its own stated scale, never under 2 px when above zero.
const Bar = ({ n, d, color = SA.soft }) => <span aria-hidden="true" style={{ display: 'block', height: 6, borderRadius: 3, background: SA.track, marginTop: 6 }}><span style={{ display: 'block', height: 6, borderRadius: 3, background: color, width: d && n ? `max(2px, ${(100 * n / d).toFixed(2)}%)` : 0 }} /></span>;
const Count = ({ n, of, onOpen, label }) => (
  <span style={{ ...numStyle, whiteSpace: 'nowrap' }}>
    {onOpen && n > 0 ? <button type="button" className="ui-link" style={{ fontSize: 15, fontWeight: 600 }} aria-label={`${label}: see the ${num(n)}`} onClick={onOpen}>{num(n)}</button> : <b style={{ fontSize: 15, fontWeight: 600 }}>{num(n)}</b>}
    <span style={{ color: SA.soft }}> of {num(of)}</span> <span style={{ color: SA.muted }}>{share({ n, d: of })}</span>
  </span>
);

export default function FunnelView({ businessId, canEdit, isAdmin, isOwner, meId, initialYear = null, onLeave = null }) {
  const narrow = useMediaQuery('(max-width: 720px)');
  // The plan's "Open the Funnel" lands on the plan year's first-touch cohort, shown as the range it is.
  const yearRange = initialYear ? { from: `${initialYear}-01-01`, to: `${initialYear}-12-31` } : null;
  const [mode, setMode] = useState(yearRange ? 'range' : 'all');
  const [month, setMonth] = useState('');
  const [range, setRange] = useState(yearRange || { from: '', to: '' });
  const [applied, setApplied] = useState(yearRange);
  useEffect(() => () => { if (onLeave) onLeave(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [on, setOn] = useState({});
  const [q, setQ] = useState('');
  const [sort, setSort] = useState({ id: 'audience', dir: 'desc' });
  const [showAll, setShowAll] = useState(false);
  const [copied, setCopied] = useState('');
  const [group, setGroup] = useState('');
  const [kind, setKind] = useState('');
  const [drill, setDrill] = useState(null);
  const [withOutside, setWithOutside] = useState(false);

  const cohort = mode === 'month' && month ? month : mode === 'range' && applied ? `${applied.from}_${applied.to}` : 'all';
  const load = useCallback(() => goalsApi.accountFunnel(businessId, cohort).then(d => { setData(d); setError(''); }).catch(e => setError(e.message)), [businessId, cohort]);
  useEffect(() => { load(); }, [load]);

  const companies = data?.companies;
  const shown = useMemo(() => {
    if (!companies) return [];
    const picked = CHIPS.filter(([id]) => on[id]);
    const needle = q.trim().toLowerCase();
    const list = companies.filter(c => (!group || c.constituency === group) && (!kind || c.kind === kind) && picked.every(([, , test]) => test(c)) && (!needle || c.name.toLowerCase().includes(needle)));
    return sortRows(list, COLS.find(c => c.id === sort.id), sort.dir);
  }, [companies, on, q, sort, group, kind]);

  const pickMode = id => { setMode(id); if (id === 'month' && !month && data?.cohorts.length) setMonth(data.cohorts[data.cohorts.length - 1]); };
  const rangeOk = range.from && range.to && range.from <= range.to;
  const sortBy = id => setSort(s => (s.id === id ? { id, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { id, dir: COLS.find(c => c.id === id).num ? 'desc' : 'asc' }));
  const copy = async () => {
    const text = copyText(data);
    if (/@/.test(text)) { setCopied('Not copied: the text holds an address'); return; }
    try { await navigator.clipboard.writeText(text); setCopied(`Copied for Claude ✓ · ${num(text.length)} characters`); }
    catch { setCopied('Copy failed — the browser refused the clipboard'); }
  };

  const all = data?.rollup;
  const picked = group && all?.constituencies.find(c => c.constituency === group);
  // One constituency's own roll-up when its chip is on; the whole cohort otherwise.
  const R = picked ? { ...all, ...picked, returned_of_visited: { n: picked.steps.find(s => s.key === 'returned').n, d: picked.steps.find(s => s.key === 'visited').n } } : all;
  const step = key => R.steps.find(s => s.key === key);
  const inGroup = data ? data.companies.filter(c => (!group || c.constituency === group) && (!kind || c.kind === kind)) : [];
  const model = data?.tiers.model;
  const outside = data?.outside_clients || [];
  const outsideSigned = outside.filter(c => c.signed);
  const clientsMissing = outside.filter(c => !c.employees).length;
  // D26 / A18: the kinds with something missing, a client with no employee count among them.
  const gapKinds = data ? Object.values(data.gaps.counts).filter(n => n > 0).length + (clientsMissing ? 1 : 0) : 0;
  const est = R?.estimate && !group ? R.estimate : null;
  const snap = data?.last_snapshot?.rollup && data.cohort === 'all' ? data.last_snapshot : null;
  const rows = showAll ? shown : shown.slice(0, SHOWN);

  return (
    <section aria-label="Account funnel" data-funnel-view style={{ ...cardStyle, padding: narrow ? 16 : 20, display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
        <h3 style={h3Style}>Account funnel</h3>
        {data && <span data-funnel-count style={{ fontSize: 13, color: SA.soft, ...numStyle }}>{plural(all.approached, 'company', 'companies')} approached · {cohortLabel(data.cohort)} · as of {md(data.today)}</span>}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <Segmented label="Cohort" items={MODES} value={mode} onChange={pickMode} dense />
        {mode === 'month' && data && <FilterSelect label="First-touch month" value={month} options={data.cohorts.map(m => ({ value: m, label: monthWord(m) }))} onChange={setMonth} />}
        {mode === 'range' && (
          <form onSubmit={e => { e.preventDefault(); if (rangeOk) setApplied(range); }} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <input type="date" aria-label="First touch from" value={range.from} onChange={e => setRange(r => ({ ...r, from: e.target.value }))} style={{ ...inputStyle, height: 32, fontSize: 13 }} />
            <input type="date" aria-label="First touch to" value={range.to} onChange={e => setRange(r => ({ ...r, to: e.target.value }))} style={{ ...inputStyle, height: 32, fontSize: 13 }} />
            <Button size="sm" type="submit" disabled={!rangeOk}>Apply</Button>
          </form>
        )}
        {data && (
          <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', marginLeft: narrow ? 0 : 'auto' }}>
            <Button size="sm" data-funnel-gaps-button style={{ borderColor: gapKinds ? SA.warn : undefined }} onClick={() => document.querySelector('[data-funnel-gaps]')?.scrollIntoView({ block: 'start' })}>Gaps {num(gapKinds)}</Button>
            <Button size="sm" variant="tertiary" onClick={() => exportWidgetCsv('account_funnel_accounts', data.companies, ACCOUNT_CSV)}>Export accounts CSV</Button>
            <Button size="sm" variant="tertiary" onClick={() => exportWidgetCsv('account_funnel_rollup', rollupRows(all, data.step_words), ROLLUP_CSV)}>Export roll-up CSV</Button>
            <Button size="sm" variant="tertiary" onClick={copy}>Copy for Claude</Button>
          </span>
        )}
      </div>
      {copied && <span role="status" style={{ fontSize: 13, color: SA.soft }}>{copied}</span>}
      {error && <ErrorNote message={error} />}
      {!data && !error && <span style={{ fontSize: 13, color: SA.muted }}>Loading…</span>}
      {data && (
        <>
          <div role="group" aria-label="Kind" data-funnel-kinds style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {all.kinds.map(k => <ToggleChip key={k.kind} pressed={kind === k.kind} count={k.approached} onClick={() => setKind(v => (v === k.kind ? '' : k.kind))}>{k.label}</ToggleChip>)}
          </div>
          <div role="group" aria-label="Vertical" data-funnel-constituencies style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <ToggleChip pressed={!group} count={all.approached} onClick={() => setGroup('')}>All verticals</ToggleChip>
            {all.constituencies.map(c => <ToggleChip key={c.constituency} pressed={group === c.constituency} count={c.approached} onClick={() => setGroup(g => (g === c.constituency ? '' : c.constituency))}>{c.constituency}</ToggleChip>)}
          </div>
          <div data-funnel-headline style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Tile value={num(R.approached)} label={data.step_words.approached} sub={`${num(R.people_emailed)} people emailed`} />
            <div data-funnel-tile="Employer audience" style={{ flex: '2 1 320px', minWidth: 0, background: SA.inset, border: `1px solid ${SA.border}`, borderRadius: 10, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-0.02em', color: SA.text, ...numStyle }}>{num(R.audience.sum)} <span style={{ fontSize: 13, fontWeight: 400, color: SA.soft }}>known · the floor</span></span>
              <span style={{ fontSize: 13, fontWeight: 600, color: SA.text }}>Employer audience approached</span>
              <span style={{ fontSize: 12, color: SA.muted }}>employees at {num(R.audience.known)} of {num(R.audience.companies)} employers · <span style={{ color: R.audience.unknown ? SA.warn : SA.muted }}>{num(R.audience.unknown)} unknown</span></span>
              {est && (est.unavailable
                ? <span data-funnel-estimate style={{ fontSize: 12, color: SA.muted }}><span style={{ color: SA.warn }}>{est.label}</span> · not shown: {est.unavailable}.</span>
                : <>
                  <span data-funnel-estimate style={{ fontSize: 13, color: SA.soft, ...numStyle }}>{num(est.low)} to {num(est.high)} likely, with the {num(est.unknown)} unknown · <span style={{ color: SA.warn }}>{est.label}</span></span>
                  <span aria-hidden="true" style={{ position: 'relative', display: 'block', height: 10, marginTop: 4, background: SA.track, borderRadius: 3 }}>
                    <span style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${(100 * est.floor / est.high).toFixed(2)}%`, background: FUNNEL_COLORS.employer, borderRadius: 3 }} />
                    <span style={{ position: 'absolute', top: 2, bottom: 2, left: `${(100 * est.low / est.high).toFixed(2)}%`, right: 0, background: SA.warn, opacity: 0.35 }} />
                    <span style={{ position: 'absolute', top: -2, bottom: -2, left: `${(100 * est.low / est.high).toFixed(2)}%`, width: 2, background: SA.warn }} /><span style={{ position: 'absolute', top: -2, bottom: -2, right: 0, width: 2, background: SA.warn }} />
                  </span>
                  <span style={{ fontSize: 12, color: SA.muted }}>The solid bar is counted. The range is a model: {est.words}</span>
                </>)}
            </div>
            {model && !group && <Tile value={num(model.audience)} label="Expected audience won" sub={`${model.label} · beside approached ${num(all.audience.sum)}, visited ${num(step('visited').audience.sum)}, came back ${num(step('returned').audience.sum)}${model.audience_unknown ? ` · ${num(model.audience_unknown)} unknown left out` : ''}`} />}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13, color: SA.soft }}>
            {snap && !group && <span data-funnel-snapshot>vs the {md(snap.taken_on)} snapshot: approached {num(snap.rollup.approached)} → {num(R.approached)} · employer audience {num(snap.rollup.audience.sum)} → {num(R.audience.sum)}</span>}
            {!snap && !group && <span style={{ color: SA.muted }}>No snapshot to compare with yet.</span>}
          </div>

          {!narrow && <FunnelFlow R={R} estimate={est} onOpen={k => setDrill(d => (d === k ? null : k))} />}
          <AlsoHappened R={R} outside={group ? [] : outsideSigned} verbalWords={group ? verbalYesWords(inGroup.filter(c => c.verbal_yes).length) : data.clients.verbal_words} includeOutside={withOutside} open={drill} onOpen={setDrill} />
          {outsideSigned.length > 0 && !group && <ToggleRow label="Include clients won outside outreach" help="Off: the Client count is signed clients among the approached companies only. On: signed clients that came another way are added to the Client tile, labelled. The email never includes them." checked={withOutside} onChange={setWithOutside} />}
          {drill === 'client' && <ClientCard businessId={businessId} data={data} canEdit={canEdit} narrow={narrow} onChanged={load} />}
          {drill && drill !== 'client' && <FunnelDrill businessId={businessId} data={data} step={drill} companies={inGroup} canEdit={canEdit} narrow={narrow} onChanged={load} />}

          <div data-funnel-steps style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
            <h3 style={h3Style}>{narrow ? 'Steps' : 'Table view'}{group ? ` · ${group}` : ''}</h3>
            {narrow ? (
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {R.steps.map(s => (
                  <li key={s.key} data-step={s.key} style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '10px 0', borderTop: `1px solid ${SA.track}`, fontSize: 13 }}>
                    <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><b style={{ fontWeight: 600, color: SA.text }}>{s.label}</b><Count n={s.n} of={R.approached} label={s.label} onOpen={() => setDrill(s.key)} /></span>
                    <span style={{ color: SA.soft }}>employer audience {stepAudience(s.audience)}</span>
                    <Bar n={s.audience.sum} d={R.audience.sum} color={FUNNEL_COLORS.employer} />
                  </li>
                ))}
              </ul>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr>
                    <th scope="col" style={th}>Step</th><th scope="col" style={th}>Companies · bar scale {num(R.approached)}</th><th scope="col" style={th}>Employer audience (employees) · bar scale {num(R.audience.sum)}</th>
                  </tr></thead>
                  <tbody>
                    <tr data-step="approached">
                      <td style={{ ...td, fontWeight: 600, minWidth: 220 }}>Approached</td>
                      <td style={{ ...td, minWidth: 260 }}><b style={{ fontSize: 15, fontWeight: 600, ...numStyle }}>{num(R.approached)}</b><Bar n={R.approached} d={R.approached} /></td>
                      <td style={td}><span style={numStyle}><b style={{ fontSize: 15, fontWeight: 600 }}>{num(R.audience.sum)}</b> <span style={{ color: SA.soft }}>over {num(R.audience.known)} companies</span>{R.audience.unknown > 0 && <span style={{ color: SA.warn }}> · ⚠ {num(R.audience.unknown)} of {num(R.audience.companies)} unknown</span>}</span><Bar n={R.audience.sum} d={R.audience.sum} color={FUNNEL_COLORS.employer} /></td>
                    </tr>
                    {R.steps.map(s => (
                      <tr key={s.key} data-step={s.key}>
                        <td style={{ ...td, fontWeight: 600 }}>{s.label}{s.checked > 0 && <span style={{ display: 'block', fontSize: 12, fontWeight: 400, color: SA.good }}>{num(s.checked)} checked</span>}</td>
                        <td style={td}><Count n={s.n} of={R.approached} label={s.label} onOpen={() => setDrill(s.key)} /><Bar n={s.n} d={R.approached} /></td>
                        <td style={td}><span style={numStyle}>{s.audience.unknown > 0 && s.audience.known * 2 >= s.audience.companies ? <><b style={{ fontWeight: 600 }}>{num(s.audience.sum)}</b><span style={{ color: SA.warn }}> · ⚠ {num(s.audience.unknown)} unknown</span></> : <span style={{ fontWeight: s.audience.companies && s.audience.known * 2 >= s.audience.companies ? 600 : 400, color: s.audience.companies && s.audience.known * 2 < s.audience.companies ? SA.warn : SA.text }}>{stepAudience(s.audience)}</span>}</span><Bar n={s.audience.sum} d={R.audience.sum} color={FUNNEL_COLORS.employer} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <span style={{ fontSize: 12, color: SA.muted }}>
              Every count is companies out of the {num(R.approached)} approached. Came back is {num(R.returned_of_visited.n)} of the {num(R.returned_of_visited.d)} that visited; the other steps are counted on the same companies, not nested.
              {!group && ` Of the ${num(step('returned').n)} that came back, ${num(all.overlaps.identified_returned)} had a person identified; ${num(all.overlaps.meeting_visited)} of the ${num(step('meeting').n)} with a meeting and ${num(all.overlaps.replied_visited)} of the ${num(step('replied').n)} that replied also visited.`}
            </span>
          </div>

          <div data-funnel-partner-reach style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, border: `1px dashed ${SA.border}`, borderRadius: 10, padding: narrow ? 12 : 16 }}>
            <span style={{ fontSize: 13, color: SA.soft }}><b style={{ color: SA.text, fontWeight: 600 }}>Partner reach (channel)</b> · a separate line, never added to the employer audience · {plural(R.partner_reach.companies, 'partner')} approached · bar scale {num(R.partner_reach.sum)}</span>
            {[['Approached', R.partner_reach], ...R.steps.filter(s => s.partner_reach.companies > 0).map(s => [s.label, s.partner_reach])].map(([label, a], i) => (
              <div key={label} data-partner-row={label} style={{ display: 'grid', gridTemplateColumns: narrow ? '1fr' : 'minmax(0, 2fr) minmax(0, 5fr)', gap: narrow ? 2 : 12, fontSize: 13, alignItems: 'center' }}>
                <span style={{ fontWeight: 600 }}>{label}</span>
                <span><span style={numStyle}><b style={{ fontWeight: 600 }}>{num(a.sum)}</b> <span style={{ color: SA.soft }}>· {i ? `${num(a.companies)} of ${plural(R.partner_reach.companies, 'partner')}` : `over ${num(a.known)} partners`}</span>{a.unknown > 0 && <span style={{ color: SA.warn }}> · ⚠ {num(a.unknown)} unknown</span>}</span><Bar n={a.sum} d={R.partner_reach.sum} color={FUNNEL_COLORS.partner} /></span>
              </div>
            ))}
            <span style={{ fontSize: 12, color: SA.muted }}>Steps no partner reached are left out here.</span>
          </div>

          <div data-funnel-missing style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
            <h3 style={h3Style}>What is missing</h3>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {Object.entries(data.gaps.counts).filter(([, n]) => n > 0).map(([k, n]) => <span key={k} data-missing={k} style={{ fontSize: 12, color: SA.text, border: `1px dashed ${SA.warn}`, borderRadius: 999, padding: '2px 10px', ...numStyle }}><b style={{ fontWeight: 600 }}>{num(n)}</b> {data.gap_words[k].toLowerCase()}</span>)}
              {R.partial_history && <span data-missing="partial_history" title={R.partial_history.note} style={{ fontSize: 12, color: SA.text, border: `1px dashed ${SA.warn}`, borderRadius: 999, padding: '2px 10px', ...numStyle }}><b style={{ fontWeight: 600 }}>{num(R.partial_history.companies)}</b> with partial history before {md(data.since)}</span>}
              {clientsMissing > 0 && <span data-missing="client" style={{ fontSize: 12, color: SA.bad, border: `1px solid ${SA.bad}`, borderRadius: 999, padding: '2px 10px' }}>{plural(clientsMissing, 'client')} with no employee count</span>}
            </div>
            <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12, color: SA.muted }}>
              <StatusPill status="warn">{data.wording.visitors_review}</StatusPill>
              <span data-funnel-visitors-review>{data.wording.visitors_review_note}</span> <VisitorMetricsNote businessId={businessId} compact />
            </span>
            <span style={{ fontSize: 12, color: SA.muted }}>
              {R.partial_history ? `${R.partial_history.note} ` : ''}
              {R.inbound_before.companies > 0 && `${plural(R.inbound_before.companies, 'company was', 'companies were')} on the site before we reached out — those earlier visits are in no step.`}
            </span>
          </div>

          <div data-funnel-months style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
            <h3 style={h3Style}>By month of first touch</h3>
            {narrow ? (
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {R.months.map(m => (
                  <li key={m.month} data-month={m.month} style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '10px 0', borderTop: `1px solid ${SA.track}`, fontSize: 13 }}>
                    <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><b style={{ fontWeight: 600, color: SA.text }}>{monthWord(m.month)}</b><span style={numStyle}>{num(m.approached)} approached</span></span>
                    <span style={{ color: SA.soft }}>audience {audienceText(m.audience)}</span>
                    <span style={{ color: SA.muted }}>{m.steps.map(s => `${s.key} ${num(s.n)}`).join(' · ')}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr>
                    <th scope="col" style={th}>Month</th><th scope="col" style={{ ...th, ...right }}>Approached</th><th scope="col" style={{ ...th, ...right }}>Employer audience</th>
                    {R.steps.map(s => <th key={s.key} scope="col" style={{ ...th, ...right }} title={s.label}>{s.key}</th>)}
                  </tr></thead>
                  <tbody>
                    {R.months.map(m => (
                      <tr key={m.month} data-month={m.month}>
                        <td style={{ ...td, fontWeight: 600 }}>{monthWord(m.month)}</td><td style={{ ...td, ...right }}>{num(m.approached)}</td><td style={{ ...td, ...right }}>{audienceText(m.audience)}</td>
                        {m.steps.map(s => <td key={s.key} style={{ ...td, ...right, color: s.n ? SA.text : SA.muted }}>{num(s.n)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div data-funnel-by-constituency style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
            <h3 style={h3Style}>By vertical</h3>
            {narrow ? (
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {all.constituencies.map(c => (
                  <li key={c.constituency} data-constituency={c.constituency} style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '10px 0', borderTop: `1px solid ${SA.track}`, fontSize: 13 }}>
                    <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><b style={{ fontWeight: 600, color: SA.text }}>{c.constituency}</b><span style={numStyle}>{num(c.approached)} approached</span></span>
                    <span style={{ color: SA.soft }}>{rowAudience(c)}</span>
                    <span style={{ color: SA.muted }}>{c.steps.map(s => `${s.key} ${num(s.n)}`).join(' · ')}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr>
                    <th scope="col" style={th}>Vertical</th><th scope="col" style={{ ...th, ...right }}>Approached</th><th scope="col" style={{ ...th, ...right }}>Audience / reach</th>
                    {all.steps.map(s => <th key={s.key} scope="col" style={{ ...th, ...right }} title={s.label}>{s.key}</th>)}
                  </tr></thead>
                  <tbody>
                    {all.constituencies.map(c => (
                      <tr key={c.constituency} data-constituency={c.constituency}>
                        <td style={{ ...td, fontWeight: 600 }}>{c.constituency}</td><td style={{ ...td, ...right }}>{num(c.approached)}</td><td style={{ ...td, ...right }}>{rowAudience(c)}</td>
                        {c.steps.map(s => <td key={s.key} style={{ ...td, ...right, color: s.n ? SA.text : SA.muted }}>{num(s.n)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <span style={{ fontSize: 12, color: SA.muted }}>Derived from what is stored: an employer record is Employer, a partner (or a target that carries one) is its category, and everything else is Unclassified until someone classifies it.</span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
            <h3 style={h3Style}>Likelihood tiers</h3>
            <FunnelTiers tiers={data.tiers} narrow={narrow} />
          </div>

          <FunnelGaps businessId={businessId} data={data} canEdit={canEdit} isAdmin={isAdmin || isOwner} meId={meId} narrow={narrow} onChanged={load} />

          <div data-funnel-accounts style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
              <h3 style={h3Style}>Accounts</h3>
              <span data-funnel-accounts-count style={{ fontSize: 13, color: SA.soft, ...numStyle }}>{num(shown.length)} of {num(data.companies.length)}{group ? ` · ${group}` : ''}</span>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <div role="group" aria-label="Filter accounts" style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                {CHIPS.map(([id, label, test]) => <ToggleChip key={id} pressed={!!on[id]} count={inGroup.filter(test).length} onClick={() => setOn(p => ({ ...p, [id]: !p[id] }))}>{label}</ToggleChip>)}
              </div>
              <input type="search" value={q} onChange={e => setQ(e.target.value)} aria-label="Search accounts by company" placeholder="Search company"
                style={{ ...inputStyle, height: 32, fontSize: 13, flex: '1 1 160px', minWidth: 0, maxWidth: 260, marginLeft: narrow ? 0 : 'auto' }} />
            </div>
            {!shown.length ? <span data-funnel-accounts-empty style={{ fontSize: 13, color: SA.muted }}>{data.companies.length ? 'No account matches these filters.' : 'No company was first touched in this cohort.'}</span> : narrow ? (
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {rows.map(c => (
                  <li key={c.key} data-account={c.name} style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '10px 0', borderTop: `1px solid ${SA.track}`, fontSize: 13 }}>
                    <span style={{ display: 'flex', gap: 8, justifyContent: 'space-between', alignItems: 'baseline' }}><Company c={c} /><Audience c={c} /></span>
                    <span style={{ color: SA.soft }}>first touch {md(c.first_touch)} · {plural(c.people_emailed, 'person', 'people')} emailed · {activeWeeksWord(c.visit_weeks)} · {num(c.people_identified)} identified</span>
                    <span style={{ color: SA.muted }}>{[c.replied && 'replied', c.meeting && 'meeting', c.stage && `stage ${stageWord(c.stage)}`, c.tier && `tier ${c.tier}`].filter(Boolean).join(' · ') || 'no reply or meeting yet'}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr>
                    {COLS.map(c => (
                      <th key={c.id} scope="col" aria-sort={sort.id === c.id ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} style={{ ...th, ...(c.num ? { textAlign: 'right' } : {}) }}>
                        <button type="button" onClick={() => sortBy(c.id)} style={{ all: 'unset', cursor: 'pointer', font: 'inherit', color: 'inherit', letterSpacing: 'inherit', textTransform: 'inherit' }}>{c.label}{sort.id === c.id ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : ''}</button>
                      </th>
                    ))}
                  </tr></thead>
                  <tbody>
                    {rows.map(c => (
                      <tr key={c.key} data-account={c.name}>
                        <td style={{ ...td, minWidth: 200, overflowWrap: 'anywhere' }}><Company c={c} /></td>
                        <td style={{ ...td, ...right }}><Audience c={c} /></td>
                        <td style={{ ...td, whiteSpace: 'nowrap', color: SA.soft, ...numStyle }}>{md(c.first_touch)}<span style={{ color: SA.muted }}> · {c.first_touch_kind}</span></td>
                        <td style={{ ...td, ...right }}>{num(c.people_emailed)}</td>
                        <td style={{ ...td, ...right, color: c.visit_weeks ? SA.text : SA.muted }}>{num(c.visit_weeks)}{c.returned && <span style={{ color: SA.good }}> ↺</span>}</td>
                        <td style={{ ...td, ...right, color: c.people_identified ? SA.text : SA.muted }}>{num(c.people_identified)}</td>
                        <td style={{ ...td, color: c.replied ? SA.text : SA.muted }}>{flag(c.replied)}</td>
                        <td style={{ ...td, color: c.meeting ? SA.text : SA.muted }} title={c.meeting_sources.join(', ')}>{flag(c.meeting)}</td>
                        <td style={{ ...td, color: SA.soft, whiteSpace: 'nowrap' }}>{stageWord(c.stage)}</td>
                        <td style={{ ...td, color: c.tier ? SA.text : SA.muted }}>{c.tier || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {shown.length > SHOWN && <button type="button" className="ui-link" style={{ fontSize: 13, alignSelf: 'flex-start' }} onClick={() => setShowAll(a => !a)}>{showAll ? `Show the first ${SHOWN}` : `Show all ${num(shown.length)}`}</button>}
            <span style={{ fontSize: 12, color: SA.muted }}>↺ = came back in 2+ separate weeks after the first touch. Audience = the record’s employees (a partner’s reach is marked); “unknown” is never estimated.</span>
          </div>
        </>
      )}
    </section>
  );
}
