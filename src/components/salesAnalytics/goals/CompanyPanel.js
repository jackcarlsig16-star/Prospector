import { useState, useEffect, useCallback, useRef } from 'react';
import { ChannelPills } from './category/CompanyChannelsModal';
import { goalsApi } from './goalsApi';
import useMediaQuery from '../../../utils/useMediaQuery';
import CenterWindow from '../CenterWindow';
import CompanyActions from './CompanyActions';
import CompanyFacts from './CompanyFacts';
import { EXPIRED_TITLE } from './pinStar';
import PinControl from './topTargets/PinControl';
import { TT_CSS } from './topTargets/topTargetsStyles';
import InterestBand from './InterestBand';
import { IntelCard, ExtraCards } from './CompanyPanelSections';
import CompanyDrawers from './CompanyDrawers';
import { ErrorNote, memberLookup } from './goalsUi';
import { factsFor } from './companyPanelFacts';
import { needsRecord } from './companyPanelModel';
import { SourceForm, SourceHistoryCard } from './LeadSource';
import NetworkCard from './NetworkCard';
import { MakeClientForm } from './ClientParts';
import { DeprioritizeForm } from './FlowSheets';
import LogTouchForm from './partners/LogTouchForm';
import JourneyStrip, { useStageMove } from './JourneyStrip';
import FitRadar from './FitRadar';
import TierChip from './topTargets/TierChip';
import useCompanyEdits from './companyEdits';
import { fridayOf } from '../../../utils/visitorMetrics';
import { NoteModal, ContactModal, ReferralModal, AddToPipelineModal, FormModal, EditDetailsModal } from './CompanyModals';
import WriteEmail from './compose/WriteEmail';
import { SCOUT_CAPTURE } from '../../scout/scoutActions';
import { say } from '../../../ui/overlay/Toast';
import { K2Tag } from '../../../ui/kit2';
import './cardCss';

// facade-v1 Stage 3 (P5; Board 3 A1-A31, rulings 2115) - THE account card: the one company window for every Pipeline
// row (partner, employer, target, Apollo-only, visitor), and - embedded - the body of Partner workflow's expanded row.
// One skeleton for every record type, top to bottom:
//   head      name · type tag · tier chip + its always-on flag · Intent tag (not a button) · Pin · site ↗ · ONE ✕
//             (Esc also closes; no footer, the backdrop does not close)
//   band      the Interest band, only while interest is live - the window's one filled card
//   actions   ONE row, each action with one trigger (CompanyActions); a Viewer gets one read-only line instead
//   facts     ONE hairline strip (CompanyFacts): a Popover for a one-pick / one-line fact
//   Journey   the band, the one stage control: the next node → the confirm card → the one stage route with expect
//   Not set   one line naming this record's blank fields, each a link to that field's editor
//   body      Activity (seven rows, one link each) beside Fit and Intel (no buttons); a partner's Network sits above
// Every form is a guarded Modal over the window that closes alone; every done line is the one Toast, with Undo where
// the write has one. No box inside the window (K20). Under 760 px it is a full-screen sheet (A30). Every write
// reloads the board (onChanged) and this body (version). `row` is the board row; the body is GET goals/company.
const POLL_MS = 3000;
const RECORD = ['partner', 'employer', 'target'];
const TYPE_WORD = { partner: 'Partner', employer: 'Employer', target: 'Target', visitor: 'Visitor', apollo: 'Apollo' };
const DAY = 864e5;
const todayLA = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });

export default function CompanyPanel({ businessId, row, canEdit, members, meId, onStar, onPatch, onChanged, onConvert, onClose, onOpenFull = null, initialSection = null, embedded = false }) {
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const [modal, setModal] = useState(null); // { name: 'note' | 'contact' | 'source' | 'deprioritize' | 'referral' | 'edit' | 'client' | 'add' | 'write' | 'touch', …opts }
  const [source, setSource] = useState(null); // lead-source-v1: GET goals/source -> { source, history, journey (brad-attribution-v1) }
  const [links, setLinks] = useState([]); // intake-insights-v1: channel links naming this company
  const [metrics, setMetrics] = useState(null); // GET goals/visitor-metrics: { start } = the day page-view tracking began
  // homelover-flow-v1: the Stage 1 reads (GET goals/fit · goals/flow).
  const [fit, setFit] = useState(null);
  const [score, setScore] = useState(undefined); // GET goals/scores/:type/:id - undefined = loading, null = no score yet
  const [files, setFiles] = useState(null); // an employer's files, for the Files drawer's count and preview
  const [flow, setFlow] = useState([]);
  // todo-events-v1 T8: this record's to-do events, as lines in the same Activity list (by a person, so never 'automatic')
  const [todoLines, setTodoLines] = useState([]);
  const factRef = useRef({}); // the facts' buttons by label, so the Not-set line can open a fact's Popover
  const edits = useCompanyEdits({ businessId, row, members, onPatch, onChanged: () => setVersion(v => v + 1), onToast: say });
  const phone = useMediaQuery('(max-width: 760px)');
  const running = detail?.research?.runs?.[0]?.status === 'running';
  const isRecord = RECORD.includes(row.type);
  useEffect(() => {
    let on = true;
    goalsApi.visitorMetrics(businessId).then(m => on && setMetrics(m)).catch(() => on && setMetrics(null));
    return () => { on = false; };
  }, [businessId]);
  useEffect(() => {
    let live = true;
    goalsApi.companyDetail(businessId, row.type, row.id).then(d => { if (live) { setDetail(d); setError(''); } }).catch(e => live && setError(e.message));
    return () => { live = false; };
  }, [businessId, row.type, row.id, version]);
  const sourced = !needsRecord(row.type); // partner / employer / target carry a source
  useEffect(() => {
    if (!sourced) return undefined;
    let live = true;
    goalsApi.source(businessId, row.type, row.id).then(d => live && setSource(d)).catch(() => live && setSource(null));
    return () => { live = false; };
  }, [businessId, row.type, row.id, version, sourced]);
  useEffect(() => {
    if (!sourced) return undefined;
    let live = true;
    goalsApi.channelLinks(businessId, { record: `${row.type}:${row.id}` }).then(l => live && setLinks(l)).catch(() => live && setLinks([]));
    return () => { live = false; };
  }, [businessId, row.type, row.id, version, sourced]);
  useEffect(() => {
    if (!isRecord) return undefined;
    let alive = true;
    goalsApi.fitOf(businessId, row.type, row.id).then(d => alive && setFit(d)).catch(() => alive && setFit(null));
    goalsApi.scoreOf(businessId, row.type, row.id).then(d => alive && setScore(d)).catch(() => alive && setScore(null));
    goalsApi.flowEvents(businessId, row.type, row.id).then(d => alive && setFlow(d)).catch(() => alive && setFlow([]));
    goalsApi.todoEvents(businessId, { link_type: row.type, link_id: row.id })
      .then(ev => alive && setTodoLines(ev.filter(e => e.todo).map(e => ({ id: `todo-${e.id}`, at: e.at, kind: e.kind, by_user: e.by_user || 'system', undone_at: e.undone_at, text: `To-do ${e.words}: ${e.todo.text}` }))))
      .catch(() => alive && setTodoLines([]));
    if (row.type === 'employer') goalsApi.clientFiles(businessId, row.id).then(f => alive && setFiles(f)).catch(() => alive && setFiles([]));
    return () => { alive = false; };
  }, [businessId, row.type, row.id, version, isRecord]);
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(() => setVersion(v => v + 1), POLL_MS);
    return () => clearInterval(t);
  }, [running]);
  const changed = useCallback(() => { setVersion(v => v + 1); onChanged(); }, [onChanged]);
  const stage = detail?.record?.stage ?? row.stage;
  const mover = useStageMove({ businessId, row, stage, onPatch, onChanged: changed, onToast: say });

  const lookup = memberLookup(members);
  const record = detail?.record || null;
  const visit = isRecord && detail?.visits?.length ? detail.visits[0] : null;
  const weeksTotal = metrics?.start ? Math.max(1, Math.round((Date.parse(`${fridayOf(todayLA())}T00:00:00Z`) - Date.parse(`${metrics.start}T00:00:00Z`)) / (7 * DAY)) + 1) : null;
  const qual = score?.row?.qual || null;
  const facts = factsFor(row, record, sourced && source ? source.source : undefined, { score: score?.row?.score ?? null, web: { this_week: visit?.visits_7d ?? 0, active_weeks: qual?.active_weeks ?? null, weeks_total: weeksTotal } });
  const site = record?.site || null;
  const bandShown = !!detail?.interest?.show;
  const isClient = !!record?.client?.client_status;
  // To-do and Waiting open the Quick capture modal with the company filled in; everything else is a modal of the card.
  const openModal = (name, opts = {}) => {
    if (name === 'todo' || name === 'waiting') { window.dispatchEvent(new CustomEvent(SCOUT_CAPTURE, { detail: { businessId, origin: 'card', ...(name === 'waiting' ? { kind: 'waiting' } : {}), link: { type: row.type, id: row.id } } })); return; }
    setModal({ name, ...opts });
  };
  const closeModal = () => setModal(null);
  // A partner's Log touch is the partner signal (the one stage writer); -> true when it landed.
  const logTouch = async signal => {
    try {
      const r = await goalsApi.partnerSignal(businessId, row.id, signal);
      changed();
      say({ text: `${row.name}: touch logged.`, undo: async () => { await goalsApi.partnerUndo(businessId, row.id, r.event.id); changed(); } });
      return true;
    } catch (e) { say({ text: e.message, tone: 'bad' }); return false; }
  };
  // A15: this record's blank fields, each with the editor that fills it.
  const blanks = !canEdit || !detail ? [] : row.type === 'employer' ? [
    !record.next_step && ['Next step', () => openModal('edit', { focus: 'next_action' })],
    !detail.people.some(p => p.id === 'champion') && ['Champion', () => openModal('edit', { focus: 'champion' })],
    !detail.decision_makers?.length && ['Decision maker', () => openModal('contact')],
  ].filter(Boolean) : row.type === 'partner' ? [
    !record.next_step && ['Next step', () => factRef.current['Next step']?.click()],
  ].filter(Boolean) : [];
  const closeBtn = !embedded && <button type="button" className="cw-x" aria-label="Close" onClick={onClose}><span aria-hidden="true">✕</span></button>;
  const titleRow = (
    <div className="cw-head" data-company-panel={row.type}>
      <h2>{row.name}</h2>
      {phone && closeBtn}
      {phone && <span aria-hidden="true" style={{ flexBasis: '100%', height: 0 }} />}
      <K2Tag data-type-tag>{TYPE_WORD[row.type] || row.type}</K2Tag>
      {!needsRecord(row.type) && row.id && <ChannelPills businessId={businessId} target={{ type: row.type, id: row.id, name: row.name }} canEdit={canEdit} compact={phone} onSaved={changed} />}
      {record?.promoted_to && <button type="button" className="cw-lnk" data-promoted-to onClick={() => onConvert?.(record.promoted_to, true)}>promoted → {record.promoted_to.name}</button>}
      {qual && <span data-window-tier style={{ display: 'inline-flex' }}><TierChip qual={qual} /></span>}
      {!needsRecord(row.type) && score !== undefined && <K2Tag data-intent-tag title="Intent score. Recompute is in More.">Intent {score?.row ? score.row.score : '—'}</K2Tag>}
      <span style={{ flex: 1 }} />
      {canEdit && onStar && (row.type === 'partner' || row.type === 'employer') && (
        <span data-window-pin style={{ display: 'inline-flex' }}><style>{TT_CSS}</style>
          <PinControl label canEdit row={{ name: row.name, pin: row.top ? { reason: row.pin_reason || '' } : null, pin_expired: row.pin_expired ? { until: row.pinned_until } : null }} onAct={(action, reason) => onStar(action, reason)} />
        </span>
      )}
      {!canEdit && row.top && <span className="cw-flag">★ Pinned</span>}
      {!canEdit && row.pin_expired && <span className="cw-flag" data-pin-expired title={EXPIRED_TITLE}>☆ {EXPIRED_TITLE}</span>}
      {site?.domain && <a className="cw-lnk" href={`https://${site.domain}`} target="_blank" rel="noreferrer">{site.domain} ↗</a>}
      {onOpenFull && <button type="button" className="cw-lnk" data-open-full onClick={onOpenFull}>Open full ▸</button>}
      {!phone && closeBtn}
    </div>
  );
  const journeyFlow = (row.type === 'employer' || row.type === 'target') && detail
    ? { research: detail.research?.runs?.find(r => r.status === 'done') || null, client: record?.client || null }
    : null;
  const rest = (
    <>
      {bandShown && <div className="cw-band"><InterestBand businessId={businessId} row={row} interest={detail.interest} canEdit={canEdit} onChanged={changed} onToast={say} /></div>}
      {canEdit
        ? <CompanyActions businessId={businessId} row={row} record={record} source={sourced && source ? source.source : null} fit={fit} stage={stage} isClient={isClient} phone={phone} focusAdd={initialSection === 'add'} edits={edits}
            onModal={openModal} onStage={mover.request} onChanged={changed} onToast={say} onConvert={onConvert} onClose={onClose} />
        : <p className="cw-read" data-read-only>You have view access, so this is read-only.</p>}
      <CompanyFacts businessId={businessId} row={row} record={record} detail={detail} steps={detail?.steps} facts={facts} canEdit={canEdit} members={members} phone={phone} factRef={factRef} onPatch={onPatch} onChanged={changed} onToast={say} />
      {detail && !needsRecord(row.type) && <JourneyStrip row={row} detail={detail} canEdit={canEdit} flow={journeyFlow} phone={phone} onMove={mover.request} onAddToPipeline={() => openModal('add')} />}
      {blanks.length > 0 && (
        <div className="cw-notset" data-not-set>
          <b>Not set:</b>
          {blanks.map(([label, open], i) => <span key={label} style={{ display: 'contents' }}>{i > 0 && <span aria-hidden="true">·</span>}<button type="button" className="cw-lnk" data-not-set-link={label} onClick={open}>{label} <small>Add ▸</small></button></span>)}
        </div>
      )}
    </>
  );
  const cardProps = { businessId, row, detail, canEdit, onChanged: changed, onToast: say };
  const body = (
    <>
      {error && <div style={{ padding: '12px 22px' }}><ErrorNote message={error} /></div>}
      {!detail && !error && <span className="cw-mono" style={{ padding: '14px 22px' }}>Loading…</span>}
      {detail && row.type === 'partner' && (
        <div className="cw-wide" style={{ paddingTop: 18 }}>
          <NetworkCard businessId={businessId} row={row} version={version} canEdit={canEdit} hideCameFrom onSetSource={() => openModal('source')} onAddClient={null} />
        </div>
      )}
      {detail && (
        <div className="cw-body" data-panel-body>
          <div className="cw-col">
            <CompanyDrawers businessId={businessId} row={row} detail={detail} canEdit={canEdit} members={members} lookup={lookup} flow={[...flow, ...todoLines]} files={files} version={version} onModal={openModal} onChanged={changed} onToast={say} initialSection={initialSection} />
          </div>
          <div className="cw-col" data-fit-intel>
            {isRecord && <FitRadar score={score ?? null} phone={phone} />}
            {detail.research && <IntelCard {...cardProps} onUseEmployees={isRecord ? n => edits.saveNumbers({ employees: n }, { employees: record?.employees ?? null }) : null} />}
          </div>
        </div>
      )}
      {detail && (
        <div className="cw-wide">
          {sourced && <SourceHistoryCard data={source} links={links} />}
          <ExtraCards row={row} detail={detail} />
        </div>
      )}
    </>
  );
  const m = modal?.name;
  const modalProps = { businessId, row, compact: phone, onClose: closeModal, onChanged: changed, onToast: say, onConvert };
  const modals = canEdit && (
    <>
      {mover.card}
      {m === 'note' && <NoteModal {...modalProps} />}
      {m === 'contact' && <ContactModal {...modalProps} />}
      {m === 'referral' && <ReferralModal {...modalProps} />}
      {m === 'add' && <AddToPipelineModal {...modalProps} members={members} meId={meId} />}
      {m === 'edit' && <EditDetailsModal {...modalProps} focus={modal.focus || null} />}
      {m === 'source' && (
        <FormModal label={`Source · ${row.name}`} compact={phone} onClose={closeModal} data-card-modal="source">
          <SourceForm businessId={businessId} row={row} source={sourced && source ? source.source : null} onSaved={() => { closeModal(); changed(); }} onToast={say} onCancel={closeModal} />
        </FormModal>
      )}
      {m === 'deprioritize' && (
        <FormModal label={`Deprioritize · ${row.name}`} compact={phone} onClose={closeModal} data-card-modal="deprioritize">
          <DeprioritizeForm businessId={businessId} row={row} expect={needsRecord(row.type) ? null : stage} onDone={closeModal} onCancel={closeModal} onToast={say} onChanged={changed} />
        </FormModal>
      )}
      {m === 'touch' && (
        <FormModal label={`Log touch · ${row.name}`} compact={phone} onClose={closeModal} data-card-modal="touch">
          <LogTouchForm partner={{ id: row.id, name: row.name, pipeline_status: stage, owner_team: record?.owner_team, co_owner_name: record?.co_owner_name, no_double_touch: record?.no_double_touch }}
            names={(detail?.people || []).map(p => p.name)} onSubmit={logTouch} onClose={closeModal} />
        </FormModal>
      )}
      {m === 'client' && (
        <FormModal label={row.type === 'employer' ? `Make ${row.name} a client` : `Add a client ${row.name} referred`} width={620} compact={phone} onClose={closeModal} data-card-modal="client">
          <MakeClientForm businessId={businessId} row={row.type === 'employer' ? row : null} record={row.type === 'employer' ? record : null}
            source={row.type === 'employer' && source ? source.source : null} preset={modal.preset || null} onToast={say}
            onCancel={closeModal} onDone={() => { closeModal(); changed(); }} />
        </FormModal>
      )}
      {m === 'write' && <WriteEmail businessId={businessId} target={{ kind: 'compose', type: row.type, id: row.id, name: row.name }} compact={phone} onClose={closeModal} />}
    </>
  );
  const cw = { className: 'cw', 'data-cw': phone ? 'phone' : 'wide' };
  if (embedded) return <div {...cw} data-company-card="embedded">{titleRow}{rest}{body}{modals}</div>;
  return (
    <CenterWindow label={row.name} head={<div {...cw}>{titleRow}{!phone && rest}</div>} onClose={onClose}>
      <div {...cw}>{phone && rest}{body}</div>
      {modals}
    </CenterWindow>
  );
}
