import { KIT2 } from '../../../../ui/tokens';
import { SectionHead } from '../../../../ui/kit2';
import useMediaQuery from '../../../../utils/useMediaQuery';
import TrackPill from '../TrackPill';
import { num, lives, perWeek, span, dayWord, cos, rateLine, actualLine, stageValue, rateIn, cautionLines, inputNote, outputNote, shown, WINDOW_WORD } from './funnelInOutText';

// funnel-in-out-v1 F2 - Home › Funnel's top, to boards specs/design/funnel-io (IO1-IO14): five boxes left to right
// (the two inputs share one), the rate between each pair under its arrow with a tag, the same funnel in lives as a
// table with bars, the cautions line, and what we do / what comes back against the plan file's row. Every figure is
// GET goals/funnel-in-out's; this file only lays it out. The boxes are not to scale with each other (different
// units); the bars are. Amber is a model or a gap, never a value (K21); one hue for the bars.
const MONO = "'Geist Mono', ui-monospace, monospace", SANS = "'Geist', ui-sans-serif, system-ui, sans-serif";
const CSS = `
.fio{display:flex;flex-direction:column;min-width:0;color:${KIT2.text};font:400 14px ${SANS}}
.fio-num{font-variant-numeric:tabular-nums}
.fio-mono{font:400 12px ${MONO};color:${KIT2.muted};line-height:1.5;overflow-wrap:anywhere}
.fio-flow{display:grid;grid-template-columns:2.5fr 30px 1fr 30px 1fr 30px 1fr;align-items:stretch;margin-top:14px}
.fio-box{border:1px solid ${KIT2.line};border-radius:${KIT2.radius.box}px;padding:16px 18px;min-width:0}
.fio-pair{padding:0;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
.fio-pair > div{padding:16px 18px;min-width:0}
.fio-pair > .fio-box{border:0;border-radius:0}
.fio-pair > div:first-child{border-right:1px solid ${KIT2.hairline}}
.fio-pair > .fio-meet{grid-column:1/3;border-right:0;border-top:1px solid ${KIT2.line};padding:10px 18px;font-size:12.5px;color:${KIT2.body};line-height:1.6}
.fio-h{margin:0;font:500 10.5px ${MONO};letter-spacing:.1em;text-transform:uppercase;color:${KIT2.muted}}
.fio-big{font:600 34px ${SANS};letter-spacing:-.03em;line-height:1;margin:12px 0 4px}
.fio-gap{color:${KIT2.gap}}
.fio-rows{margin:12px 0 0;padding:0;list-style:none}
.fio-rows li{display:flex;justify-content:space-between;gap:10px;padding:5px 0;border-top:1px solid ${KIT2.hairline};font-size:13px}
.fio-rows li > span:first-child{color:${KIT2.body}}
.fio-rows li > span:last-child{text-align:right;min-width:0}
.fio-arr{display:flex;align-items:center;justify-content:center;color:#6B7480;font-size:18px}
.fio-rate{font:400 12px ${MONO};color:${KIT2.muted};line-height:1.5;text-align:center;padding:0 4px;min-width:0;overflow-wrap:anywhere}
.fio-rate b{display:block;font:600 14px ${SANS};color:${KIT2.text}}
.fio-tag{display:inline-block;font:500 10px ${MONO};letter-spacing:.08em;text-transform:uppercase;padding:2px 6px;border-radius:2px;white-space:nowrap;margin-right:6px}
.fio-tag--measured{border:1px solid rgba(61,214,140,.6);color:${KIT2.good}}
.fio-tag--model{border:1px dashed rgba(242,181,68,.7);color:${KIT2.gap}}
.fio-table{width:100%;border-collapse:collapse;table-layout:fixed}
.fio-table th{font:500 10.5px ${MONO};letter-spacing:.1em;text-transform:uppercase;color:${KIT2.muted};text-align:left;padding:8px 14px 8px 0;border-bottom:1px solid ${KIT2.line}}
.fio-table td{padding:8px 14px 8px 0;border-top:1px solid ${KIT2.hairline};font-size:13.5px;vertical-align:middle;overflow-wrap:anywhere}
.fio-table tr:first-child td{border-top:0}
.fio-track{display:block;background:${KIT2.ground};box-shadow:inset 0 0 0 1px ${KIT2.hairline};border-radius:2px;height:20px}
.fio-bar{display:block;height:20px;border-radius:2px;background:${KIT2.accent}}
.fio-bar--model{background:repeating-linear-gradient(135deg,rgba(143,168,255,.55) 0 4px,rgba(143,168,255,.12) 4px 8px);box-shadow:inset 0 0 0 1px rgba(143,168,255,.7)}
.fio-rule{display:flex;align-items:center;gap:10px;margin:6px 0;color:${KIT2.gap};font:500 10.5px ${MONO};letter-spacing:.1em;text-transform:uppercase}
.fio-rule i{flex:1;border-top:1px dashed ${KIT2.gap}}
.fio-lists{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 40px}
.fio-list{margin:0;padding:0;list-style:none}
.fio-list li{display:grid;grid-template-columns:minmax(0,1fr) 110px minmax(0,1fr);gap:0 14px;align-items:center;min-height:40px;border-top:1px solid ${KIT2.hairline};font-size:13.5px;padding:4px 0}
.fio-list li:first-child{border-top:0}
.fio-step{display:flex;align-items:center;gap:8px;padding:6px 14px;color:${KIT2.muted};font-size:12.5px}
.fio-step > span:nth-child(2){flex:1;min-width:0}
.fio-stack{display:flex;flex-direction:column;margin-top:14px}
.fio-stack .fio-box{padding:12px 14px}
.fio-stack .fio-big{font-size:26px;margin:8px 0 2px}
.fio-two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px}
.fio-cards{margin:0;padding:0;list-style:none}
.fio-cards li{display:flex;flex-direction:column;gap:4px;padding:10px 0;border-top:1px solid ${KIT2.hairline};font-size:13.5px}
.fio-cards li:first-child{border-top:0}
@media (max-width:899px){.fio-lists{grid-template-columns:minmax(0,1fr)}.fio-list li{grid-template-columns:minmax(0,1fr) auto;row-gap:2px}.fio-list li > .fio-mono{grid-column:1/3}}
`;
if (typeof document !== 'undefined' && !document.getElementById('funnel-in-out-css')) {
  const el = document.createElement('style');
  el.id = 'funnel-in-out-css';
  el.textContent = CSS;
  document.head.appendChild(el);
}

const Tag = ({ tag, tags }) => <span className={`fio-tag fio-tag--${tag === tags.measured ? 'measured' : 'model'}`} data-tag={tag}>{tag === tags.measured ? 'measured' : 'model'}</span>;
const Row = ({ label, value, note }) => <li><span>{label}</span><span>{value != null && <b className="fio-num">{value}</b>} {note && <span className="fio-mono" style={{ fontSize: 11.5 }}>{note}</span>}</span></li>;
function Box({ id, title, big, gap = false, scope, rows = [], one, compact, flags = null }) {
  return (
    <div className="fio-box" data-fio-box={id} role="group" aria-label={title}>
      <h3 className="fio-h">{title}</h3>
      <div className={`fio-big fio-num${gap ? ' fio-gap' : ''}`} data-fio-big>{big}</div>
      <div className="fio-mono">{compact ? one : scope}</div>
      {flags && (flags.review > 0 || flags.partner > 0) && <div data-fio-flags style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>{flags.review > 0 && <TrackPill flag="review" count={flags.review} />}{flags.partner > 0 && <TrackPill flag="partner" count={flags.partner} />}</div>}
      {!compact && <ul className="fio-rows">{rows.map(r => <Row key={r.label} {...r} />)}</ul>}
    </div>
  );
}

function boxes(d) {
  const b = d.boxes, w = d.window, weekly = w.weeks > 1;
  const windowWord = `${WINDOW_WORD[w.key === 'week' ? 'week' : '7w']} · ${span(w.from, w.to)}`;
  return {
    emails: {
      id: 'emails', title: 'Emails delivered', big: num(b.emails.n), scope: `${windowWord} · sequences`, one: `cap ${num(b.emails.this_week.cap)} a week`,
      rows: [
        { label: 'Capacity this week', value: num(b.emails.this_week.cap), note: 'a week' },
        b.emails.next_target ? { label: `From ${dayWord(b.emails.next_target.from)}`, value: num(b.emails.next_target.value), note: 'a week, plan file' } : { label: 'Plan file, this week', value: shown(b.emails.target_now), note: 'a week' },
        { label: 'Emails per meeting', value: b.emails.per_meeting == null ? '—' : num(Math.round(b.emails.per_meeting)), note: b.emails.per_meeting == null ? 'no first meeting in the window' : 'in the window' },
      ],
    },
    visiting: {
      id: 'visiting', title: 'Visiting companies', flags: b.visiting.flags || null, big: num(b.visiting.n), scope: `${windowWord} · tiers as of ${dayWord(b.visiting.tiers_as_of) || '—'}`, one: `${num(b.visiting.high_intent.companies)} high intent · ${lives(b.visiting.high_intent.lives)}`,
      rows: [
        { label: 'Qualified', value: num(b.visiting.qualified.companies), note: `· ${lives(b.visiting.qualified.lives)} lives` },
        { label: 'High intent', value: num(b.visiting.high_intent.companies), note: `· ${lives(b.visiting.high_intent.lives)} lives` },
        { label: weekly ? 'New a week' : 'New this week', value: perWeek(weekly ? b.visiting.fresh.a_week : b.visiting.fresh.companies), note: 'companies, first visit' },
      ],
    },
    meetings: {
      id: 'meetings', title: 'First meetings', big: num(b.meetings.n), scope: `${num(b.meetings.to_date)} to date${b.meetings.last ? `, last ${dayWord(b.meetings.last)}` : ''} · ${b.meetings.apollo}`, one: `${perWeek(b.meetings.a_week)} a week${b.meetings.peak ? ` · plan peak ${shown(b.meetings.peak.value)}` : ''}`,
      rows: [
        { label: weekly ? 'A week, now' : 'This week', value: perWeek(b.meetings.a_week) },
        { label: 'Plan file, this week', value: shown(b.meetings.target_now), note: b.meetings.target_now == null ? null : 'a week' },
        { label: 'Plan peak', value: b.meetings.peak ? shown(b.meetings.peak.value) : '—', note: b.meetings.peak ? `a week · ${b.meetings.peak.label}` : null },
      ],
    },
    deals: {
      id: 'deals', title: 'Deals', big: num(b.deals.n), gap: b.deals.n === 0, scope: 'open · Proposal/Pilot, Verbal, Contract', one: `open · ${num(b.deals.stalled)} stalled ${b.deals.stall_days} d+`,
      rows: [
        { label: 'Each first meeting', value: null, note: `= a deal · ${num(b.deals.from_meetings.n)} of ${num(b.deals.from_meetings.d)} so far` },
        { label: 'Lives at open deals', value: lives(b.deals.lives), note: b.deals.headcount_unknown ? `${num(b.deals.headcount_unknown)} unknown` : null },
        { label: `Stalled ${b.deals.stall_days} d+`, value: num(b.deals.stalled), note: b.deals.undated ? `${num(b.deals.undated)} with no dated move` : null },
      ],
    },
    customers: {
      id: 'customers', title: 'Customers', big: num(b.customers.n), scope: `signed · ${lives(b.customers.covered_lives)} covered lives · ${num(b.customers.launched)} launched`, one: `${lives(b.customers.covered_lives)} covered lives${b.customers.q1 ? ` · Q1 ${lives(b.customers.q1.value)}` : ''}`,
      rows: [
        { label: 'Q1 target', value: b.customers.q1 ? lives(b.customers.q1.value) : '—', note: b.customers.q1 ? `covered lives · ${b.customers.q1.label}` : 'no Q1 row in the plan file' },
        { label: 'Year-end target', value: b.customers.year ? lives(b.customers.year.value) : '—', note: b.customers.year ? b.customers.year.label : null },
        { label: 'Registered users', value: null, note: `${b.customers.registered.actual_text}${b.customers.registered.plan_to_date == null ? '' : ` · plan ${lives(b.customers.registered.plan_to_date)} to date`}` },
      ],
    },
  };
}

function Meet({ meet }) {
  return (
    <div className="fio-meet" data-fio-meet={meet.of}>
      <b>Where the two meet</b> · of these visiting companies:{' '}
      {meet.buckets.map((k, i) => <span key={k.key} data-fio-bucket={k.key}>{i > 0 && ' · '}<b className="fio-num">{num(k.companies)}</b> {k.label} <span className="fio-mono">({lives(k.lives)} lives)</span></span>)}
      <span className="fio-mono"> · email → site: {num(meet.email_to_site.visited)} of the {num(meet.email_to_site.emailed)} companies emailed in the window were on the site in it</span>
    </div>
  );
}

function Rate({ r, tags }) {
  return <div className="fio-rate" data-fio-rate={r.key}><b>{rateLine(r)}</b><Tag tag={r.tag} tags={tags} />{actualLine(r, tags)}</div>;
}

function LivesTable({ d, compact }) {
  const t = d.lives, pace = t.scale === 'pace', windowHead = WINDOW_WORD[d.window.key === 'week' ? 'week' : '7w'];
  const scaleOf = r => (pace ? r.pace : r.lives) || 0, top = Math.max(0, ...t.rows.map(scaleOf));
  const bar = r => <span className="fio-track" aria-hidden="true"><span className={`fio-bar${r.tag === d.tags.measured ? '' : ' fio-bar--model'}`} data-fio-bar={r.tag === d.tags.measured ? 'measured' : 'model'} style={top && scaleOf(r) ? { width: `${(100 * scaleOf(r) / top).toFixed(2)}%`, minWidth: 2 } : { width: 0 }} /></span>;
  const rule = <div className="fio-rule" data-fio-rule><i /><span>measured above · model below, until real meetings exist</span><i /></div>;
  const paceWord = d.target_row ? `the file’s row for the week of ${dayWord(d.target_row.week_start)} (${d.target_row.label})` : 'no row for this week in the plan file';
  if (compact) return (
    <ul className="fio-cards" data-fio-lives="cards">
      {t.rows.map(r => (
        <li key={r.key} data-fio-stage={r.key}>
          {r.key === t.model_from && rule}
          <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}><b style={{ fontWeight: 600 }}>{r.label}</b><span className="fio-num">{stageValue(r)} {r.companies != null && <span className="fio-mono">{cos(r.companies)}</span>}</span></span>
          {bar(r)}
          <span className="fio-mono">{lives(r.a_week)} a week · {lives(r.a_year)} a year · 2027 pace {shown(r.pace, lives)} · {rateIn(r, d.tags)}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <table className="fio-table" data-fio-lives="table">
      <colgroup><col style={{ width: 230 }} /><col /><col style={{ width: 150 }} /><col style={{ width: 90 }} /><col style={{ width: 90 }} /><col style={{ width: 100 }} /><col style={{ width: 190 }} /></colgroup>
      <thead><tr>
        <th scope="col">Stage · in lives</th><th scope="col">{pace ? '2027 pace' : `${windowHead} total`}, to scale</th><th scope="col">{windowHead}</th><th scope="col">A week</th><th scope="col">A year</th>
        <th scope="col" title={paceWord}>2027 pace</th><th scope="col">Rate in</th>
      </tr></thead>
      <tbody>
        {t.rows.map(r => [
          r.key === t.model_from && <tr key="rule"><td colSpan={7} style={{ padding: 0 }}>{rule}</td></tr>,
          <tr key={r.key} data-fio-stage={r.key}>
            <th scope="row" style={{ textTransform: 'none', letterSpacing: 0, font: 'inherit', border: 0, borderTop: `1px solid ${KIT2.hairline}`, color: KIT2.text }}><b style={{ fontWeight: 600 }}>{r.label}</b><div className="fio-mono">{r.sub}{r.active_weeks ? ` · ${num(r.active_weeks.companies)} active ${r.active_weeks.min}+ weeks` : ''}</div></th>
            <td>{bar(r)}</td>
            <td><b className="fio-num">{stageValue(r)}</b> {r.companies != null && <span className="fio-mono">{cos(r.companies)}</span>}{r.actual && <div className="fio-mono">actual: {lives(r.actual.lives)} · {cos(r.actual.companies)}</div>}{r.actual_text && <div className="fio-mono">actual: {r.actual_text}</div>}{r.typed_tiers && <div className="fio-mono">{r.typed_tiers.label}: {lives(r.typed_tiers.audience)}</div>}</td>
            <td className="fio-num">{lives(r.a_week)}</td><td className="fio-num">{lives(r.a_year)}</td><td className="fio-num">{shown(r.pace, lives)}</td>
            <td className="fio-mono">{rateIn(r, d.tags)}</td>
          </tr>,
        ])}
      </tbody>
    </table>
  );
}

function Lines({ id, title, scope, rows, note }) {
  return (
    <div data-fio-list={id} style={{ minWidth: 0, marginTop: 22 }}>
      <SectionHead title={title} scope={scope} />
      <ul className="fio-list">
        {rows.map(r => <li key={r.key} data-fio-line={r.key}><span>{r.label}</span><b className="fio-num">{r.of != null ? `${num(r.value)} of ${num(r.of)}` : r.text || shown(r.value, r.key.includes('lives') ? lives : num)}</b><span className="fio-mono">{note(r)}</span></li>)}
      </ul>
    </div>
  );
}

export default function FunnelInOut({ data: d }) {
  const stack = useMediaQuery('(max-width: 1199px)');
  const B = boxes(d), rate = k => d.rates.find(r => r.key === k);
  const who = d.who ? `${d.who.name}: emails from their mailbox, companies and visits on records they own` : null;
  const row = d.target_row ? `plan file: ${d.target_row.label}, week of ${dayWord(d.target_row.week_start)}` : 'no row for this week in the plan file';
  return (
    <section className="fio" data-funnel-in-out={d.window.key} aria-label="Funnel, in to out">
      <SectionHead title="In → out" scope={['counts', d.window.closed ? 'closed weeks' : 'to date', who].filter(Boolean).join(' · ')} />
      {stack ? (
        <div className="fio-stack" data-fio-layout="stack">
          <div className="fio-two"><Box {...B.emails} compact /><Box {...B.visiting} compact /></div>
          <Meet meet={d.boxes.meet} />
          {[['inputs', B.meetings], ['meet', B.deals], ['sign', B.customers]].map(([k, box]) => [
            <div key={k} className="fio-step" data-fio-rate={k}><span aria-hidden="true" style={{ color: '#6B7480' }}>↓</span><span>{rateLine(rate(k))}</span><Tag tag={rate(k).tag} tags={d.tags} /></div>,
            <Box key={box.id} {...box} compact />,
          ])}
          <div className="fio-step" data-fio-rate="register"><span aria-hidden="true" style={{ color: '#6B7480' }}>↓</span><span>{rateLine(rate('register'))} · {d.boxes.customers.registered.actual_text}</span><Tag tag={rate('register').tag} tags={d.tags} /></div>
        </div>
      ) : (
        <>
          <div className="fio-flow" data-fio-layout="row">
            <div className="fio-box fio-pair" role="group" aria-label="Inputs">
              <Box {...B.emails} /><Box {...B.visiting} />
              <Meet meet={d.boxes.meet} />
            </div>
            <div className="fio-arr" aria-hidden="true">→</div><Box {...B.meetings} />
            <div className="fio-arr" aria-hidden="true">→</div><Box {...B.deals} />
            <div className="fio-arr" aria-hidden="true">→</div><Box {...B.customers} />
          </div>
          <div className="fio-flow" style={{ marginTop: 8 }} data-fio-rates>
            <Rate r={rate('inputs')} tags={d.tags} /><span />
            <Rate r={rate('meet')} tags={d.tags} /><span />
            <Rate r={rate('sign')} tags={d.tags} /><span />
            <Rate r={rate('register')} tags={d.tags} />
          </div>
        </>
      )}
      <div style={{ marginTop: 22 }}><SectionHead title="The same funnel in lives" scope={`${WINDOW_WORD[d.window.key === 'week' ? 'week' : '7w']} total · a week · a year · ${row}`} /></div>
      <LivesTable d={d} compact={stack} />
      <p className="fio-mono" data-fio-cautions style={{ margin: 0, padding: '10px 0 0', borderTop: `1px solid ${KIT2.hairline}`, lineHeight: 1.6 }}>{cautionLines(d).join('  ·  ')}</p>
      <div className="fio-lists">
        <Lines id="inputs" title="Inputs · what we do" scope={`this week · ${row}`} rows={d.inputs} note={inputNote} />
        <Lines id="outputs" title="Outputs · what comes back" scope="this week, against the same row" rows={d.outputs} note={outputNote} />
      </div>
    </section>
  );
}
