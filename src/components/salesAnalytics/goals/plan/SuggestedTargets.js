import { useState, useEffect, useCallback, useRef } from 'react';
import { SA, saMono } from '../../theme';
import { goalsApi } from '../goalsApi';
import { cardStyle, h3Style, labelStyle, numStyle, rowStyle, ErrorNote } from '../goalsUi';
import Button from '../../../../ui/Button';
import Modal from '../../../../ui/overlay/Modal';
import ConfirmCard from '../../../../ui/overlay/ConfirmCard';
import Popover from '../../../../ui/overlay/Popover';
import { say, toast } from '../../../../ui/overlay/Toast';

// targets-suggest-v1 T2 - Settings › Plan: this week's targets as the year goal would set them, one row a measure, in
// two columns: at the plan file's rates (the only figure "Use this" / "Use all" write) and at Prospector's rates today
// (read-only: what today's rates imply). "why" opens both arithmetics. A write asks the server what would change, shows
// it on the confirm card and only then writes; every write has an Undo. Nothing here computes a figure.
const UNDO_MS = 8000;
const shown = v => (v == null ? '—' : (Math.round(Number(v) * 10) / 10).toLocaleString('en-US'));
const dayWord = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const small = { ...labelStyle, display: 'block' };
const figure = { fontSize: 14, color: SA.text, ...numStyle };

function Why({ line, words }) {
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button ref={ref} type="button" className="ui-btn ui-btn--tertiary ui-btn--sm" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(o => !o)}>why ▸</button>
      {open && (
        <Popover anchorRef={ref} label={`Why ${line.label}`} align="end" width={340} onClose={() => setOpen(false)} data-suggest-why={line.key}>
          <div style={{ padding: 8, fontSize: 13, lineHeight: 1.55, color: SA.text, ...numStyle }}>
            {line.today.arithmetic === line.arithmetic ? line.arithmetic : (
              <>
                <span style={small}>{words.suggested}</span><div data-why-plan>{line.arithmetic}</div>
                <span style={{ ...small, paddingTop: 8 }}>{words.today}</span><div data-why-today>{line.today.arithmetic}{line.today.capacity ? ` · ${line.today.capacity.text}` : ''}</div>
              </>
            )}
          </div>
        </Popover>
      )}
    </>
  );
}

export default function SuggestedTargets({ businessId, isOwner }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [card, setCard] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => goalsApi.targetsSuggest(businessId).then(setData).catch(e => setError(e.message)), [businessId]);
  useEffect(() => { load(); }, [load]);
  if (error && !data) return <ErrorNote message={error} />;
  if (!data) return <span style={{ fontSize: 13, color: SA.muted }}>Loading…</span>;

  const lines = data.order.map(k => data.measures[k]);
  const usable = m => isOwner && !!data.target_row && !!m.column && m.suggested != null && m.suggested !== m.file;
  const all = lines.filter(usable).map(m => m.key);
  const ask = async measures => {
    setBusy(true); setError('');
    try { const plan = await goalsApi.planTargetsSuggest(businessId, { measures }); if (plan.unchanged) { toast(plan.title); await load(); } else setCard(plan); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const apply = async () => {
    setBusy(true); setError('');
    try {
      const r = await goalsApi.actTargetsSuggest(businessId, card.confirm);
      const n = card.rows.length;
      setCard(null);
      await load();
      say({ text: n === 1 ? `This week’s ${card.rows[0].title.toLowerCase()} target: ${card.rows[0].from} → ${card.rows[0].to}.` : `${n} of this week’s targets set ${data.words.suggested}.`, ms: UNDO_MS,
        undo: async () => { await goalsApi.undoWeeklyImport(businessId, r.event.id); await load(); toast('Undone. The targets are as the plan file had them.'); } });
    } catch (e) { setCard(null); setError(e.message); await load(); } finally { setBusy(false); }
  };

  return (
    <section data-suggested-targets aria-label="Suggested targets" style={{ ...cardStyle, display: 'flex', flexDirection: 'column', maxWidth: 960 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <h2 style={h3Style}>Plan targets · Suggested this week</h2>
        {all.length > 1 && <Button size="sm" variant="secondary" disabled={busy} onClick={() => ask(all)}>Use all</Button>}
      </div>
      <span data-suggest-head style={{ fontSize: 13, color: SA.muted, lineHeight: 1.5, padding: '4px 0 12px', ...numStyle }}>
        Week of {dayWord(data.week_start)}{data.target_row ? ` · the plan file’s row ${data.target_row.label}` : ' · the plan file has no row for this week'}.{' '}
        {data.goal ? `Year goal ${shown(data.goal.value)} covered lives − ${shown(data.covered)} to date = ${shown(data.remaining)} over ${data.weeks_left} target week${data.weeks_left === 1 ? '' : 's'}.` : 'The plan file holds no year goal.'}{' '}
        Measured rates are read over the {data.rate_weeks} closed week{data.rate_weeks === 1 ? '' : 's'} {dayWord(data.window.from)} – {dayWord(data.window.to)}.{' '}
        “Use” writes the figure at the plan file’s rates; today’s rates are read-only.{isOwner ? '' : ' The workspace owner sets the targets.'}
      </span>
      {lines.map(m => (
        <div key={m.key} data-row={m.key} style={{ ...rowStyle, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 200px', minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 500, color: SA.text }}>{m.label}</div>
            <div data-row-file style={{ ...saMono, fontSize: 12, color: SA.muted }}>{m.no_rate ? 'no rate · ' : ''}this week’s target {m.file == null ? 'not set' : shown(m.file)}</div>
          </div>
          <div data-row-suggested style={{ flex: '0 0 150px' }}><span style={small}>At the plan file’s rates</span><span style={{ ...figure, fontWeight: 600 }}>{m.no_rate ? '—' : shown(m.suggested)}</span></div>
          <div data-row-today style={{ flex: '0 0 190px' }}>
            <span style={small}>What today’s rates imply</span><span style={figure}>{m.no_rate ? '—' : shown(m.today.value)}</span>
            {!m.no_rate && <span data-row-tag style={{ ...saMono, fontSize: 12, color: SA.muted, display: 'block' }}>{[m.today.tag || (m.today.value == null ? 'not suggested' : 'the year goal'), m.today.capacity?.text].filter(Boolean).join(' · ')}</span>}
          </div>
          <div style={{ flex: '0 0 170px', display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center' }}>
            <Why line={m} words={data.words} />
            {usable(m) && <Button size="sm" variant="secondary" disabled={busy} onClick={() => ask([m.key])}>Use this</Button>}
          </div>
        </div>
      ))}
      {error && <ErrorNote message={error} />}
      {card && (
        <Modal label="Use the suggested target" bare onClose={() => setCard(null)}>
          <ConfirmCard title={card.title} rows={card.rows.length > 1 ? card.rows : null} confirm={card.rows.length > 1 ? 'Use all' : 'Use this'} busy={busy} onConfirm={apply} onCancel={() => setCard(null)} data-suggest-confirm />
        </Modal>
      )}
    </section>
  );
}
