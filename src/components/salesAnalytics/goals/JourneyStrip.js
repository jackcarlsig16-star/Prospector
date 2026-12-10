import { useState, useEffect, useRef, useCallback } from 'react';
import { goalsApi } from './goalsApi';
import { STAGE_ORDER, STAGE_LABELS } from '../pipelineStages';
import { WORKFLOW_STEPS, PIPELINE_STATUSES, TOUCH_STATUSES, stepOf } from '../../../constants/partnerPipeline';
import { boardStage } from '../../../constants/pipelineBoard';
import { stageOptions } from './companyPanelModel';
import Modal from '../../../ui/overlay/Modal';
import ConfirmCard from '../../../ui/overlay/ConfirmCard';
import { K2Button, K2Pill } from '../../../ui/kit2';
import { KIT2 } from '../../../ui/tokens';
import './cardCss';

// facade-v1 A12-A14 - the Journey: a hairline band and the window's ONE stage control. Employers and targets walk
// Target → Researched → Contacted → Replied → Meeting → Pilot → Verbal → Client (Researched is a research_runs fact,
// Client the client status; Contract has no node - a record at Contract sits on Verbal with "contract" under it);
// partners walk their own workflow steps. Done = green with its date, now = white, and only the NEXT node is a
// control: dashed, "click to move". A click asks once with THE confirm card (src/ui/overlay/ConfirmCard), then writes through the one stage route
// with expect (goals/company/:type/:id/advance) and says so in the Toast, Undo 2 minutes. A stale screen (409) shows
// the same card with one button - nothing was written. Researched and Client are never triggers (Research and Make
// client are the buttons); a target's next node opens Add to pipeline; a side lane (Lost · Nurture · On hold · Paused)
// reads only - More › Jump to stage is the way out, on the same route.
// A date-only stamp (client_since) is an LA calendar day; a timestamp is read in LA time.
const md = d => new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(d)) ? `${d}T12:00:00Z` : d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: /^\d{4}-\d{2}-\d{2}$/.test(String(d)) ? 'UTC' : 'America/Los_Angeles' });
const SIDE = { lost: 'Lost', nurture: 'Nurture', on_hold: 'On hold', paused: 'Paused' };
const JOURNEY_NODES = [['target', 'Target'], ['researched', 'Researched'], ['contacted', 'Contacted'], ['responded', 'Replied'], ['meeting', 'Meeting'], ['proposal_pilot', 'Pilot'], ['verbal', 'Verbal'], ['launched', 'Client']];
export const UNDO_STAGE_MS = 120000;

// -> { nodes: [{ id, label, state, at, sub? }], current, side, stage, path } or null (visitor / Apollo-only rows have no deal).
// flow = { research: { created_at } | null, client: { client_status, client_since } | null } for employers / targets.
export function journeyModel(type, stage, history = [], flow = null) {
  const reached = {};
  // a stage is dated by the FIRST time the record entered it (history is oldest first): coming back to a stage later
  // does not re-date it
  for (const h of history) { const k = h.stage === 'in_sequence' ? 'first_email_sent' : h.stage; if (!(k in reached)) reached[k] = h.at; }
  const at = id => (reached[id] ? md(reached[id]) : null);
  if (type === 'partner') {
    const s = stage || 'not_started';
    const cur = s === 'paused' ? -1 : stepOf(s);
    const nodes = WORKFLOW_STEPS.map((w, i) => ({ id: w.id, label: w.label, at: at(w.id), state: cur < 0 ? 'later' : i < cur ? 'done' : i === cur ? 'now' : 'later' }));
    return { nodes, current: cur, side: SIDE[s] || null, stage: s, path: 'partner' };
  }
  if (type === 'employer' || type === 'target') {
    const s = type === 'target' ? 'target' : stage || 'target';
    const si = STAGE_ORDER.indexOf(s);
    const research = flow?.research || null;
    const client = flow?.client?.client_status ? flow.client : null;
    const nodes = JOURNEY_NODES.map(([id, label]) => {
      if (id === 'researched') return { id, label, at: research ? md(research.created_at) : null, state: research ? 'done' : 'later' };
      const ni = STAGE_ORDER.indexOf(id);
      const contract = id === 'verbal' && s === 'contract';
      const state = id === 'launched' && client ? 'done' : contract ? 'now' : si < 0 ? 'later' : ni < si ? 'done' : ni === si ? 'now' : 'later';
      return { id, label, at: id === 'launched' && client?.client_since ? md(client.client_since) : at(id), state, ...(contract ? { sub: 'contract' } : {}) };
    });
    const now = nodes.findIndex(n => n.state === 'now');
    const lastDone = nodes.reduce((a, n, i) => (n.state === 'done' ? i : a), -1);
    return { nodes, current: now >= 0 ? now : si < 0 ? -1 : lastDone, side: SIDE[s] || null, stage: s, path: 'employer' };
  }
  return null;
}

// The one node a click may move to, or null: the first stage ahead on the record's own path. -> { node, opens? }
// opens 'add' = a target's Add to pipeline; a Client node, and anything from a side lane, is never offered.
export function nextNode(m, type) {
  if (!m || m.side || m.current < 0) return null;
  if (type === 'target') { const node = m.nodes[m.current + 1]; return node ? { node, opens: 'add' } : null; }
  const node = m.nodes.slice(m.current + 1).find(n => n.state === 'later' && n.id !== 'researched');
  if (!node || (m.path === 'employer' && node.id === 'launched')) return null;
  return { node };
}

const stageWord = (type, id) => (type === 'partner' ? PIPELINE_STATUSES.find(s => s.id === id)?.label : JOURNEY_NODES.find(([n]) => n === id)?.[1] || STAGE_LABELS[id]) || id;

// The one stage write, for the Journey's next node and More › Jump to stage: ask(to) shows the confirm card, Move
// writes with expect = the stage the card was drawn from, a 409 swaps the card for the stale one. `card` is rendered
// once by the window.
export function useStageMove({ businessId, row, stage, onPatch, onChanged, onToast }) {
  const [ask, setAsk] = useState(null); // { to, back } | { stale: { stage, at } }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const type = row.type;
  const patchRow = useCallback(to => {
    const patch = boardStage(type, type === 'partner' ? { pipeline_status: to, category: row.category } : { stage: to });
    if (type === 'partner' && TOUCH_STATUSES.includes(to)) patch.last_touch_at = new Date().toISOString();
    onPatch?.(patch);
  }, [type, row.category, onPatch]);
  const request = useCallback(to => { setError(''); setAsk({ to, back: stageOptions({ ...row, stage }).find(s => s.id === to)?.dir === 'back' }); }, [row, stage]);
  const close = () => { setAsk(null); setError(''); };
  const move = async () => {
    const { to, back } = ask;
    setBusy(true); setError('');
    try {
      const r = await goalsApi.advanceStage(businessId, type, row.id, stage, to, back);
      setAsk(null); patchRow(to); onChanged();
      const undo = type === 'partner' ? () => goalsApi.partnerUndo(businessId, row.id, r.event.id) : () => goalsApi.advanceStage(businessId, type, row.id, to, stage, true);
      onToast({ text: `${row.name}: ${stageWord(type, to)}.`, ms: UNDO_STAGE_MS, undo: async () => { await undo(); patchRow(stage); onChanged(); } });
    } catch (e) {
      if (e.status === 409 && /changed elsewhere|stale/i.test(e.message)) {
        const d = await goalsApi.companyDetail(businessId, type, row.id).catch(() => null);
        const now = d?.record?.stage || null;
        const hit = now ? [...(d.stage_history || [])].reverse().find(h => h.stage === now) : null;
        setAsk({ stale: { stage: now, at: hit?.at || null, by: hit?.by || null } });
      } else setError(e.message);
    } finally { setBusy(false); }
  };
  let card = null;
  if (ask?.stale) {
    const s = ask.stale;
    card = (
      <Modal bare label={`${row.name} changed while this was open`} width={460} onClose={() => { close(); onChanged(); }} data-stage-card="stale">
        <ConfirmCard title={`${row.name} changed while this was open`} confirm="Reload the card" onConfirm={() => { close(); onChanged(); }}>
          <p style={{ margin: 0, fontSize: 13, color: KIT2.body, lineHeight: 1.5 }}><span aria-hidden="true" style={{ color: KIT2.gap }}>● </span>
            {s.stage ? `${s.by ? String(s.by).split(' ')[0] : 'Someone'} moved it to ${stageWord(type, s.stage)}${s.at ? ` on ${md(s.at)}` : ''}.` : 'It moved.'} Nothing was written.</p>
        </ConfirmCard>
      </Modal>
    );
  } else if (ask) {
    const to = stageWord(type, ask.to), from = stageWord(type, stage);
    card = (
      <Modal bare label={`Move ${row.name} ${ask.back ? 'back ' : ''}to ${to}?`} width={460} onClose={close} data-stage-card="confirm">
        <ConfirmCard title={`Move ${row.name} ${ask.back ? 'back ' : ''}to ${to}?`} busy={busy} confirm={busy ? 'Moving…' : 'Confirm'} onConfirm={move} onCancel={close} confirmProps={{ 'data-stage-confirm': true }}
          rows={[{ key: 'stage', title: 'Stage', from, to, note: 'dated today' }]}
          note={<span style={{ fontSize: 12, color: KIT2.muted }}>You can undo it for 2 minutes.</span>}>
          {error && <p className="cw-err" role="alert" style={{ margin: 0 }}>{error}</p>}
        </ConfirmCard>
      </Modal>
    );
  }
  return { request, card, busy };
}

export default function JourneyStrip({ row, detail, canEdit, flow = null, phone = false, onMove, onAddToPipeline }) {
  const ref = useRef(null);
  const m = journeyModel(row.type, detail?.record?.stage ?? row.stage, detail?.stage_history, flow);
  const current = m?.current ?? -1;
  useEffect(() => {
    const el = ref.current?.querySelector('[data-state="now"]');
    if (el?.scrollIntoView) el.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [current]);
  if (!m) return null;
  const next = canEdit ? nextNode(m, row.type) : null;
  const go = () => (next.opens === 'add' ? onAddToPipeline?.() : onMove(next.node.id));
  const now = m.nodes[current] || null;
  const hint = m.side ? `${m.side} · More › Jump to stage brings it back` : next ? 'click the next step to move forward · anything else is More › Jump to stage' : canEdit ? 'any other stage: More › Jump to stage' : null;
  return (
    <section role="group" aria-label="Journey" data-journey={row.type} data-stage={m.stage}>
      <div className="cw-jhead"><span className="k2-eb">Journey</span>{hint && !phone && <span className="cw-mono" data-journey-hint>{hint}</span>}</div>
      {phone ? (
        <>
          <div className="cw-jphone">
            {now ? <K2Pill color={KIT2.good}>✓ {now.label}{now.at ? ` · ${now.at}` : ''}</K2Pill> : <K2Pill>{m.side || 'Not started'}</K2Pill>}
            {next && <><span aria-hidden="true" style={{ color: KIT2.muted }}>→</span><K2Button onClick={go} data-journey-next={next.node.id}>{next.opens === 'add' ? 'Add to pipeline' : `Move to ${next.node.label}`}</K2Button></>}
          </div>
          <div className="cw-mono" style={{ padding: '8px 16px 12px' }}>{now ? `Step ${current + 1} of ${m.nodes.length}` : m.side}{canEdit ? ' · any other stage: More › Jump to stage' : ''}</div>
        </>
      ) : (
        <ol ref={ref} className="cw-jr" data-journey-track>
          {m.nodes.map(nd => {
            const isNext = next?.node === nd;
            const name = nd.state === 'done' ? `${nd.label}, done${nd.at ? ` ${nd.at}` : ''}` : nd.state === 'now' ? `${nd.label}, now${nd.sub ? ` (${nd.sub})` : ''}` : `${nd.label}, not yet`;
            const body = <><i aria-hidden="true" /><b>{nd.label}</b><small>{isNext ? (next.opens === 'add' ? 'opens Add to pipeline' : 'click to move') : nd.state === 'done' ? nd.at || ' ' : nd.state === 'now' ? nd.sub || nd.at || 'now' : ' '}</small></>;
            return (
              <li key={nd.id} className="cw-jn" data-node={nd.id} data-state={nd.state} data-next={isNext ? 'true' : undefined} aria-current={nd.state === 'now' ? 'step' : undefined}>
                {isNext
                  ? <button type="button" aria-label={next.opens === 'add' ? `${nd.label}: add ${row.name} to the pipeline` : `Move ${row.name} to ${nd.label}`} onClick={go} data-journey-next={nd.id}>{body}</button>
                  : <span role="img" aria-label={name}>{body}</span>}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
