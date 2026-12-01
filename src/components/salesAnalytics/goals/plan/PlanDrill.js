import { useState, useEffect } from 'react';
import { SA } from '../../theme';
import { goalsApi } from '../goalsApi';
import { numStyle, ErrorNote } from '../goalsUi';
import { Status, Icon, lbl, note, rule } from './PlanParts';
import { value, num, pathOf, weekdayWord } from './planText';

// company-plan-v1 Stage 2 (P31-P34) - a line drilled down to Today: the breadcrumb, the line in this period's terms
// (to date · on pace for · the goal), the five weekdays, and the to-dos on Today that move the line - the ones linked to
// it first, then the ones the rule finds, each saying why (Q6, ruling C-8). Everything is read from GET
// goals/plan/:id/todos; nothing is counted here.
const VERB_WORD = { draft_reply: 'Draft reply', prep_call: 'Prep call', draft_email: 'Draft email', find_people: 'Find people', next_steps: 'Next steps' };
const crumb = { background: 'none', border: 0, padding: 0, color: SA.link, cursor: 'pointer', font: 'inherit', fontSize: 13 };
const tile = { flex: '1 1 90px', minWidth: 0, background: SA.inset, border: `1px solid ${SA.border}`, borderRadius: 10, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 2 };

export default function PlanDrill({ businessId, row, rows, wording, onNav, onClose, narrow }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { let on = true; setData(null); goalsApi.planGoalTodos(businessId, row.id).then(d => on && setData(d)).catch(e => on && setError(e.message)); return () => { on = false; }; }, [businessId, row.id]);
  const path = pathOf(rows, row), top = path[0];
  const unit = row.measure.unit, week = row.level === 'week';
  const carried = row.measure.kind === 'scorecard' ? `${row.measure.tag.replace(/^Scorecard · /, '')} (the Scorecard’s ${week ? 'weekly goal' : 'series'})` : row.measure.kind === 'funnel' ? `the Funnel’s “${row.measure.tag.replace(/^Funnel · /, '')}” count` : 'its own confirmations';
  return (
    <section data-plan-drill={row.id} aria-label={`${top.name}: ${row.name}`} style={{ background: SA.surface, border: `1px solid ${SA.border}`, borderRadius: 14, padding: narrow ? 14 : 18, display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
      <nav aria-label="Where this line sits" data-plan-crumbs style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 13, color: SA.muted }}>
        <button type="button" style={crumb} onClick={onClose}>{top.year}</button>
        {path.slice(1).map(p => <span key={p.id} style={{ display: 'inline-flex', gap: 8 }}><span aria-hidden="true">›</span>{p.id === row.id ? <span style={{ color: SA.text }}>{p.name}</span> : <button type="button" style={crumb} onClick={onClose}>{p.name}</button>}</span>)}
        <span aria-hidden="true">›</span><button type="button" style={crumb} onClick={() => onNav('actions', null)}>Today</button>
      </nav>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: SA.text }}>{top.name} · {week ? (row.current ? 'this week’s line' : row.name) : row.name}</h3>
        <Status row={row} />
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <div style={tile} data-plan-drill-stat="to_date"><span style={{ ...numStyle, fontSize: 22, fontWeight: 600, color: SA.text }}>{value(row.to_date, unit)}</span><span style={note}>to date{row.beside ? ` · ${row.beside}` : ''}</span></div>
        <div style={tile} data-plan-drill-stat="pace"><span style={{ ...numStyle, fontSize: 22, fontWeight: 600, color: SA.text }}>{row.on_pace_for == null ? '—' : `~${num(row.on_pace_for)}`}</span><span style={note}>on pace for</span></div>
        <div style={tile} data-plan-drill-stat="goal"><span style={{ ...numStyle, fontSize: 22, fontWeight: 600, color: SA.text }}>{value(row.target, unit)}</span><span style={note}>{week ? 'this week’s goal' : 'the goal'}</span></div>
      </div>
      <span style={note}>{week ? 'This week' : 'Here'} the line is carried by {carried}. {row.target_note || 'The plan says what counts; Today lists the work.'} {wording.not_forecast}</span>
      {error && <ErrorNote message={error} />}
      {!data && !error && <span style={note}>Loading…</span>}
      {data && (
        <>
          <div data-plan-days style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {data.days.map(d => (
              <div key={d.day} data-plan-day={d.day} style={{ ...tile, flex: '1 1 70px', borderColor: d.today ? SA.accent : SA.border }}>
                <span style={{ ...lbl, color: d.today ? SA.accent : SA.muted }}>{weekdayWord(d.day)}{d.today ? ' · today' : ''}</span>
                <span style={{ ...numStyle, fontSize: 18, fontWeight: 600, color: d.value == null ? SA.faint : SA.text }}>{d.value == null ? '—' : num(d.value)}</span>
              </div>
            ))}
          </div>
          {row.measure.kind === 'scorecard' && <span style={note}>The Scorecard counts this by the week, so the days read empty.</span>}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', borderTop: rule, paddingTop: 12 }}>
            <span style={{ fontWeight: 600, fontSize: 14, color: SA.text }}>On Today that moves this line · <span data-plan-todos-n style={numStyle}>{num(data.n)}</span></span>
            <button type="button" style={crumb} onClick={() => onNav('actions', null)}>Open Today ▸</button>
          </div>
          {data.todos.length === 0 ? <span style={note}>No open to-do moves this line yet. Link one from Today’s ⋯ menu with “Counts toward”.</span> : (
            <ul data-plan-todos style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column' }}>
              {data.todos.map(t => (
                <li key={t.key} data-plan-todo={t.counts} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderTop: rule, fontSize: 13, flexWrap: 'wrap' }}>
                  <span style={{ color: SA.text, fontWeight: 500, minWidth: 0, flex: '1 1 200px' }}>{t.text}</span>
                  {t.company?.name && <span style={{ color: SA.muted }}>{t.company.name}</span>}
                  {t.verb && VERB_WORD[t.verb] && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: '#FFB36B', fontSize: 12, whiteSpace: 'nowrap' }}><Icon name="spark" size={12} />{VERB_WORD[t.verb]}</span>}
                  <span style={{ ...note, fontSize: 12, flex: '1 0 100%' }}>{t.why}</span>
                </li>
              ))}
            </ul>
          )}
          <span style={note}>A to-do moves a line when it is linked to it (“Counts toward” on Today), or when its company is in the line’s vertical and its kind matches the line’s measure. Never a guess.</span>
        </>
      )}
    </section>
  );
}
