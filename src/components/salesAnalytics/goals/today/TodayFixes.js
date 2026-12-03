import { useState } from 'react';
import { ConfirmCard } from '../../../scout/ScoutActionCard';
import { K2Button, SectionHead } from '../../../../ui/kit2';
import { InfoNote } from '../attention/attentionUi';
import { useTodayActions } from './useTodayActions';
import { TODAY_CSS } from './todayStyles';
import { bulkDates, dayWords } from './todayRows';

// actions-v2 A4 / facade-v1 Board 1 - "Fix the list", the last section of Needs attention: at most five team clean-ups,
// worst first, read in the drawer's own request (goals/attention?fixes=1). Each row is one sentence with its count in
// bold, the server's note behind ⓘ word for word, and one verb: Review opens the Review modal on any page, "Open list
// ▸" moves in the app (no reload), every other verb is one of Scout's (confirm card -> one batch -> Undo). Shown, never
// counted on the button. A Viewer reads and keeps the links that only navigate.
const SHORT = { 'Assign with Scout': 'Assign', 'Open list ▸': 'Open ▸' };
// "61 to-dos have no owner" -> "to-dos have no owner"; the visitor rows' "Visited, never approached · 61 in 7 days" ->
// "visited, never approached in 7 days" (the count is printed once, bold, in front).
const sentence = fix => {
  const t = String(fix.title || ''), lead = `${fix.n} `;
  if (t.startsWith(lead)) return t.slice(lead.length);
  const s = t.replace(` · ${fix.n} in `, ' in ').replace(new RegExp(` · ${fix.n}$`), '');
  return s.charAt(0).toLowerCase() + s.slice(1);
};

export default function TodayFixes({ data, canEdit, compact = false, onChanged, onReview, onOpenList, businessId }) {
  const [dating, setDating] = useState(null);
  const actions = useTodayActions({ businessId, onChanged: () => onChanged?.() });
  const s = actions.state;
  if (!data) return <p className="na-mono" role="status">Checking the list…</p>;
  if (!data.items.length) return null;
  const run = (fix, args = {}, say = {}) => { setDating(null); actions.run({ verb: fix.action.verb, rows: fix.action.rows, args, say }); };
  const verbOf = fix => {
    const a = fix.action;
    if (!a) return null;
    const label = compact ? SHORT[a.label] || a.label : a.label;
    if (a.open) return <K2Button onClick={() => onOpenList(a.open)} data-today-fix-open>{label}</K2Button>;
    if (!canEdit) return null;
    if (a.review) return <K2Button onClick={() => onReview(a.review)} data-today-fix-review>{label}</K2Button>;
    if (a.needs === 'date' && dating === fix.id) {
      return (
        <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          {bulkDates(data.today || new Date().toISOString().slice(0, 10)).map(d => <K2Button key={d} onClick={() => run(fix, { date: d }, { date: d })}>{dayWords(d)}</K2Button>)}
          <input type="date" className="td-date" aria-label="Pick a date" style={{ margin: 0 }} onChange={e => e.target.value && run(fix, { date: e.target.value }, { date: e.target.value })} />
        </span>
      );
    }
    return <K2Button disabled={s?.kind === 'busy'} onClick={() => (a.needs === 'date' ? setDating(fix.id) : run(fix))} data-today-fix-run>{label}</K2Button>;
  };
  return (
    <section aria-label="Fix the list" className="na-sec" data-today-fixes>
      <style>{TODAY_CSS}</style>
      <SectionHead title="Fix the list" scope={compact ? 'team' : canEdit ? 'team · worst first · 5 max' : 'team · worst first'} />
      {data.items.map(fix => (
        <div key={fix.id} className="na-row" data-today-fix={fix.id}>
          <span className="na-rt"><b>{fix.n}</b> {sentence(fix)}</span>
          {canEdit && <InfoNote text={fix.note} label={`About: ${fix.title}`} compact={compact} />}
          {verbOf(fix)}
        </div>
      ))}
      {s?.kind === 'card' && <div className="td td-card td-confirm" data-today-card style={{ marginTop: 8, maxWidth: 'none' }}><ConfirmCard card={s.card} onConfirm={actions.confirm} onCancel={actions.dismiss} /><p className="td-note" style={{ margin: '8px 0 0' }}>One batch. Undo puts every row back.</p></div>}
      {s && s.kind !== 'card' && (
        <p className="na-mono" role="status" data-today-fix-line style={{ margin: '8px 0 0' }}>
          {s.kind === 'busy' ? 'Working…' : s.kind === 'note' ? s.text : s.line}
          {s.kind === 'done' && !s.undone && s.left > 0 && <> <button type="button" className="na-link" onClick={actions.undo} data-today-undo>Undo {s.left} s</button></>}
        </p>
      )}
    </section>
  );
}
