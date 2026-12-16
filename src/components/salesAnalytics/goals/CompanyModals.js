import { useState, useEffect, useRef } from 'react';
import { goalsApi } from './goalsApi';
import { fetchOpportunities, updateOpportunity, archiveOpportunity } from '../pipelineApi';
import { savePayload } from '../opportunityPayload';
import { TEXT_FIELDS, TEXTAREA_FIELDS, DATE_FIELDS } from '../OpportunityPanel';
import { ORG_TYPE_ENUM, ORG_TYPE_LABELS } from '../pipelineStages';
import { CHANNELS } from '../../../constants/salesChannels';
import { ensureRecord } from './companyReach';
import OwnerPicker from './OwnerPicker';
import Modal from '../../../ui/overlay/Modal';
import { K2Button } from '../../../ui/kit2';
import './cardCss';

// facade-v1 A18-A21 - every form of the account card is a guarded Modal over the window (560; Edit details 760).
// Typed text that is not saved makes Esc and ✕ ask the DirtyGuard; the backdrop asks too and never closes the window
// underneath. Each save is the write it always was and says so in the one Toast; Save note and Save contact gain an
// Undo (a partner's note is an event and its contact a row; an employer's or target's is the appended line, taken
// back through goals/company/:type/:id/unappend). Nothing here takes an email address or a phone number.
const Foot = ({ onClose, busy, can, label, onSave }) => (
  <><K2Button onClick={onClose} disabled={busy}>Cancel</K2Button><K2Button shape="round" onClick={onSave} disabled={busy || !can} data-modal-save>{busy ? 'Saving…' : label}</K2Button></>
);
const Field = ({ label, children }) => <label className="cw-fld"><span className="cw-eb">{label}</span>{children}</label>;
function useSave(onToast) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async fn => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  return { busy, error, run };
}

export function NoteModal({ businessId, row, compact, onClose, onChanged, onToast, onConvert }) {
  const [text, setText] = useState('');
  const s = useSave();
  const can = !!text.trim();
  const save = () => s.run(async () => {
    const rec = await ensureRecord({ businessId, row, onConvert }); if (!rec) return;
    const r = await goalsApi.addCompanyNote(businessId, rec.type, rec.id, text.trim());
    const undo = rec.type === 'partner' ? () => goalsApi.partnerUndo(businessId, rec.id, r.event_id) : () => goalsApi.unappendCompanyLine(businessId, rec.type, rec.id, 'note', r.line);
    onClose(); onChanged();
    onToast({ text: `Note saved on ${rec.name}.`, undo: async () => { await undo(); onChanged(); } });
  });
  return (
    <Modal label={`Add a note · ${row.name}`} compact={compact} dirty={can} saving={s.busy} onSave={save} onClose={onClose} footRule data-card-modal="note"
      footer={<Foot onClose={onClose} busy={s.busy} can={can} label="Save note" onSave={save} />}>
      <div className="cw-form">
        <Field label="Note"><textarea aria-label="Note" data-guard-focus rows={4} className="cw-in" value={text} onChange={e => setText(e.target.value)} placeholder="e.g. Called, left voicemail" /></Field>
        {s.error && <span className="cw-err" role="alert">{s.error}</span>}
      </div>
    </Modal>
  );
}

// qualification-score-v2 Stage 1 - a visitor Apollo no longer returns, typed on the record: name, title, the day seen.
// Only the first name and the last name's first letter are stored; the title decides the role class.
const laToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
export function SeenPersonModal({ businessId, row, compact, onClose, onChanged, onToast }) {
  const [d, setD] = useState({ name: '', title: '', seen_on: laToday() });
  const s = useSave();
  const can = !!d.name.trim() && !!d.title.trim() && !!d.seen_on;
  const set = k => e => setD(x => ({ ...x, [k]: e.target.value }));
  const save = () => s.run(async () => {
    const r = await goalsApi.typeVisitorPerson(businessId, { type: row.type, id: row.id, name: d.name.trim(), title: d.title.trim(), seen_on: d.seen_on });
    const shown = `${r.person.first_name}${r.person.last_name_initial ? ` ${r.person.last_name_initial}.` : ''}`;
    onClose(); onChanged();
    onToast({ text: `${shown} recorded as seen at ${row.name}.`, undo: async () => { await goalsApi.undoFlow(businessId, r.event.id); onChanged(); } });
  });
  return (
    <Modal label={`Add a seen visitor · ${row.name}`} compact={compact} dirty={!!d.name.trim() || !!d.title.trim()} saving={s.busy} onSave={save} onClose={onClose} footRule data-card-modal="seen-person"
      footer={<Foot onClose={onClose} busy={s.busy} can={can} label="Save visitor" onSave={save} />}>
      <div className="cw-form">
        <Field label="Name"><input aria-label="Name" data-guard-focus className="cw-in" value={d.name} onChange={set('name')} maxLength={120} placeholder="First and last name" /></Field>
        <Field label="Title"><input aria-label="Title" className="cw-in" value={d.title} onChange={set('title')} maxLength={160} placeholder="e.g. Chief Financial Officer" /></Field>
        <Field label="Seen on"><input aria-label="Seen on" type="date" className="cw-in" value={d.seen_on} max={laToday()} onChange={set('seen_on')} /></Field>
        <span className="cw-eb">Stored: the first name, the last name's first letter and the title. No email, no phone.</span>
        {s.error && <span className="cw-err" role="alert">{s.error}</span>}
      </div>
    </Modal>
  );
}

// "+ Decision maker" on an employer (appends to decision_makers), "+ Contact" on a partner (a partner_contacts row).
export function ContactModal({ businessId, row, compact, onClose, onChanged, onToast, onConvert }) {
  const [d, setD] = useState({ name: '', title: '', linkedin: '' });
  const s = useSave();
  const word = row.type === 'employer' ? 'decision maker' : 'contact';
  const can = !!d.name.trim();
  const set = k => e => setD(x => ({ ...x, [k]: e.target.value }));
  const save = () => s.run(async () => {
    const rec = await ensureRecord({ businessId, row, onConvert }); if (!rec) return;
    const name = d.name.trim();
    const r = await goalsApi.addCompanyContact(businessId, rec.type, rec.id, { name, title: d.title.trim() || null, linkedin_url: d.linkedin.trim() || null });
    const undo = rec.type === 'partner' ? () => goalsApi.deletePartnerPerson(businessId, rec.id, r.person.id) : () => goalsApi.unappendCompanyLine(businessId, rec.type, rec.id, 'contact', r.line);
    onClose(); onChanged();
    onToast({ text: `${name} added to ${rec.name}.`, undo: async () => { await undo(); onChanged(); } });
  });
  return (
    <Modal label={`Add a ${word} · ${row.name}`} compact={compact} dirty={!!(d.name || d.title || d.linkedin)} saving={s.busy} onSave={can ? save : undefined} onClose={onClose} footRule data-card-modal="contact"
      footer={<Foot onClose={onClose} busy={s.busy} can={can} label={`Save ${word}`} onSave={save} />}>
      <div className="cw-form">
        <Field label="Name"><input aria-label="Name" data-guard-focus className="cw-in" value={d.name} onChange={set('name')} /></Field>
        <Field label="Title"><input aria-label="Title" className="cw-in" value={d.title} onChange={set('title')} /></Field>
        <Field label="LinkedIn"><input aria-label="LinkedIn URL" className="cw-in" placeholder="linkedin.com/in/name" value={d.linkedin} onChange={set('linkedin')} /></Field>
        <span className="cw-mono">Name, title and LinkedIn only.</span>
        {s.error && <span className="cw-err" role="alert">{s.error}</span>}
      </div>
    </Modal>
  );
}

// A partner's "Add referred company": a new target with this partner as its source.
export function ReferralModal({ businessId, row, compact, onClose, onChanged, onToast }) {
  const [d, setD] = useState({ company: '', kind: 'employer', person: '' });
  const s = useSave();
  const can = !!d.company.trim();
  const set = k => e => setD(x => ({ ...x, [k]: e.target.value }));
  const save = () => s.run(async () => {
    const r = await goalsApi.createTarget(businessId, { name: d.company.trim(), kind: d.kind });
    const rec = r.created || r.already;
    if (r.created) await goalsApi.editSource(businessId, 'target', rec.id, { source_kind: 'partner_referral', source_partner_id: row.id, source_person: d.person.trim() || null });
    onClose(); onChanged();
    onToast({ text: r.created ? `${rec.name} added as a target, referred by ${row.name}.` : `${rec.name} is already in the pipeline. Set its Source there.` });
  });
  return (
    <Modal label={`Add referred company · ${row.name}`} compact={compact} dirty={!!(d.company || d.person)} saving={s.busy} onSave={can ? save : undefined} onClose={onClose} footRule data-card-modal="referral"
      footer={<Foot onClose={onClose} busy={s.busy} can={can} label="Add target" onSave={save} />}>
      <div className="cw-form">
        <Field label="Company they referred"><input aria-label="Referred company" data-guard-focus className="cw-in" value={d.company} onChange={set('company')} /></Field>
        <Field label="Add it as"><select aria-label="Referred as" className="cw-in" value={d.kind} onChange={set('kind')}><option value="employer">Employer target</option><option value="partner">Partner target</option></select></Field>
        <Field label="Who at the partner (optional)"><input aria-label="Referred by (person)" className="cw-in" value={d.person} onChange={set('person')} /></Field>
        {s.error && <span className="cw-err" role="alert">{s.error}</span>}
      </div>
    </Modal>
  );
}

// Add to pipeline: a target's promote (Partner · Employer) or a visitor / Apollo-only row's add (Target too), with its owner.
export function AddToPipelineModal({ businessId, row, members, meId, compact, onClose, onToast, onConvert }) {
  const [owner, setOwner] = useState(undefined);
  const s = useSave();
  const pick = owner === undefined ? row.owner_user_id || meId || null : owner;
  const promote = row.type === 'target';
  const go = to => s.run(async () => {
    const body = { to, ...(pick ? { owner_user_id: pick } : {}) };
    const r = promote ? await goalsApi.promoteTarget(businessId, row.id, body) : await goalsApi.addToPipeline(businessId, { type: row.type, id: row.id, ...body });
    const rec = r.created || r.already;
    onClose(); onConvert(rec, !!r.already);
    onToast({ text: r.already ? `${rec.name} is already in the pipeline as a ${rec.type}.` : `${rec.name} added as a ${rec.type}.` });
  });
  return (
    <Modal label={`Add ${row.name} to the pipeline`} compact={compact} onClose={onClose} data-card-modal="add" footer={<K2Button onClick={onClose} disabled={s.busy}>Cancel</K2Button>}>
      <div className="cw-form">
        <OwnerPicker members={members} value={pick} onChange={setOwner} disabled={s.busy} />
        <div role="group" aria-label="Add to pipeline as" className="cw-line" style={{ flexWrap: 'wrap' }}>
          {[!promote && ['target', 'Target'], ['partner', 'Partner'], ['employer', 'Employer']].filter(Boolean).map(([to, label]) => <K2Button key={to} disabled={s.busy} onClick={() => go(to)} data-add-as={to}>{label}</K2Button>)}
        </div>
        {s.error && <span className="cw-err" role="alert">{s.error}</span>}
      </div>
    </Modal>
  );
}

// A form that already exists (Source, Deprioritize, Make client) inside the guarded Modal: anything typed or picked
// in it makes the modal dirty. The form keeps its own Save.
export function FormModal({ label, width = 560, compact, onClose, children, ...rest }) {
  const [dirty, setDirty] = useState(false);
  return (
    <Modal label={label} width={width} compact={compact} dirty={dirty} onClose={onClose} {...rest}>
      <div onInput={() => setDirty(true)} onChange={() => setDirty(true)} className="ui-theme-dark">{children}</div>
    </Modal>
  );
}

// A19 - Edit details: the opportunity panel's fields as one Modal, three columns, in the panel's order. Stage is not
// here (the Journey is the stage). Replaces "Open full card →" for employers. focus = the field to land on (the
// Not-set line's links).
const LABEL = { next_action: 'Next step', next_action_date: 'Next step due' };
export function EditDetailsModal({ businessId, row, canEdit = true, focus = null, compact, onClose, onChanged, onToast }) {
  const [opp, setOpp] = useState(null);
  const [draft, setDraft] = useState(null);
  const [arch, setArch] = useState(false);
  const [loadError, setLoadError] = useState('');
  const s = useSave();
  const body = useRef(null);
  useEffect(() => {
    let live = true;
    fetchOpportunities(businessId).then(list => {
      if (!live) return;
      const o = list.find(x => x.id === row.id);
      if (!o) { setLoadError(`${row.name} is no longer in the pipeline.`); return; }
      setOpp(o); setDraft({ ...o });
    }).catch(e => live && setLoadError(e.message));
    return () => { live = false; };
  }, [businessId, row.id, row.name]);
  useEffect(() => { if (opp && focus) body.current?.querySelector(`[data-field="${focus}"]`)?.focus(); }, [opp, focus]);
  const payload = opp && draft ? savePayload(opp, draft) : {};
  const dirty = Object.keys(payload).length > 0;
  const set = k => e => setDraft(d => ({ ...d, [k]: e.target.value }));
  const save = () => s.run(async () => {
    await updateOpportunity(businessId, row.id, payload);
    onClose(); onChanged();
    onToast({ text: `${row.name}: details saved.` });
  });
  const archive = () => s.run(async () => { await archiveOpportunity(businessId, row.id); onClose(); onChanged(); onToast({ text: `${row.name} archived.` }); });
  const input = (k, label, props = {}) => <Field key={k} label={LABEL[k] || label}><input aria-label={LABEL[k] || label} data-field={k} className="cw-in" disabled={!canEdit} value={draft[k] ?? ''} onChange={set(k)} {...props} /></Field>;
  return (
    <Modal label={`Edit details · ${row.name}`} width={760} compact={compact} dirty={dirty} saving={s.busy} onSave={draft?.organization?.trim() ? save : undefined} onClose={onClose} footRule data-card-modal="edit"
      footer={canEdit ? <>
        <button type="button" className="ov-link" style={{ marginRight: 'auto', color: '#FF6B6B' }} disabled={s.busy || !opp} onClick={() => (arch ? archive() : setArch(true))} data-archive>{arch ? 'Archive it - click again to confirm' : 'Archive'}</button>
        <Foot onClose={onClose} busy={s.busy} can={dirty && !!draft?.organization?.trim()} label="Save details" onSave={save} />
      </> : <K2Button onClick={onClose}>Close</K2Button>}>
      {loadError && <span className="cw-err" role="alert">{loadError}</span>}
      {!draft && !loadError && <span className="cw-mono">Loading…</span>}
      {draft && (
        <div ref={body} className="cw-form">
          <div className="cw-grid3">
            {TEXT_FIELDS.map(([k, label]) => input(k, label))}
            <Field label="Org type"><select aria-label="Org type" data-field="org_type" className="cw-in" disabled={!canEdit} value={draft.org_type || 'employer'} onChange={set('org_type')}>{ORG_TYPE_ENUM.map(v => <option key={v} value={v}>{ORG_TYPE_LABELS[v]}</option>)}</select></Field>
            <Field label="Channel"><select aria-label="Channel" data-field="channel" className="cw-in" disabled={!canEdit} value={draft.channel || 'unknown'} onChange={set('channel')}>{CHANNELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
            {draft.stage === 'lost' && input('lost_reason', 'Lost reason')}
            {input('covered_lives', 'Covered lives', { type: 'number' })}
            {input('probability', 'Probability (0-1)', { type: 'number', step: '0.01', min: '0', max: '1' })}
            {input('est_value', 'Est. value ($)', { type: 'number' })}
            {DATE_FIELDS.map(([k, label]) => input(k, label, { type: 'date' }))}
            {TEXTAREA_FIELDS.map(([k, label]) => <Field key={k} label={label}><textarea aria-label={label} data-field={k} className="cw-in" disabled={!canEdit} rows={3} value={draft[k] ?? ''} onChange={set(k)} /></Field>)}
          </div>
          <span className="cw-mono">Stage is not here: it is the Journey.</span>
          {s.error && <span className="cw-err" role="alert">{s.error}</span>}
        </div>
      )}
    </Modal>
  );
}
