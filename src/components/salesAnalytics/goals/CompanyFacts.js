import { useState, useRef, useEffect } from 'react';
import { goalsApi } from './goalsApi';
import { memberColor } from '../../../constants/memberColors';
import { OWNER_TEAMS, TEAM_LABEL } from '../../../constants/ownership';
import { VIA_WORD } from '../../../constants/verticals';
import { verticalOptions, verticalWord } from './verticalWords';
import { editControls, researchNumbers, readinessOf } from './companyPanelFacts';
import { ORG_TYPE_ENUM, ORG_TYPE_LABELS } from '../pipelineStages';
import useCompanyEdits, { nextStepWritable } from './companyEdits';
import Popover, { usePopoverDraft } from '../../../ui/overlay/Popover';
import { K2Button } from '../../../ui/kit2';
import VisitorMetricsNote from './VisitorMetricsNote';
import PartnerDomains from './partners/PartnerDomains';
import './cardCss';

// facade-v1 A9 (+ rulings 2115 Q3 / Q6) - the facts as ONE hairline strip. A "▾" marks the editable ones and each
// opens THE Popover under its cell: a one-pick list (Owner · Team · Type · Vertical) saves on the pick, a one-line
// form (Employees · Reach · Next step) on Save - its typed text outlives a press outside until it is opened again.
// Every write is the one it was (companyEdits; Vertical = PATCH goals/plan/vertical with expect, one Activity event)
// and says so in the Toast with Undo. Priority, Source, Touches, Page views and a partner's Category are read here:
// Source is edited from More. Page views carries the visitor-metrics footnote as its ⓘ. Readiness rides on the fact (no owner, no size = the amber word and the "Needed
// before …" title). Viewers get the strip without carets.
const CONTROL = { Owner: 'owner', Team: 'team', Employees: 'employees', Reach: 'reach', Type: 'type' };
const LISTS = ['Owner', 'Team', 'Type', 'Vertical'];
export const editableFacts = (row, record = null) => {
  const c = editControls(row);
  return [...Object.keys(CONTROL).filter(l => c.includes(CONTROL[l])), ...(record?.vertical ? ['Vertical'] : []), ...(nextStepWritable(row) ? ['Next step'] : []), ...(row.type === 'partner' ? ['Domains'] : [])];
};
const num = v => (v == null || v === '' ? null : Number(String(v).replace(/[,\s]/g, '')));
const fmt = n => Number(n).toLocaleString('en-US');
const SOURCE_WORD = { manual: 'typed', apollo: 'Apollo', research: 'from research' };
// The Domains fact sits before Vertical: the primary confirmed domain (+ how many more), what waits as a suggestion under it.
export function withDomains(facts, data) {
  const confirmed = (data?.domains || []).filter(d => d.confirmed);
  const first = confirmed.find(d => d.is_primary) || confirmed[0];
  const waiting = data?.suggestions?.length || 0;
  const fact = ['Domains', !data ? '…' : first ? `${first.domain}${confirmed.length > 1 ? ` +${confirmed.length - 1}` : ''}` : 'None confirmed', !first, waiting ? `${waiting} suggested` : null];
  const at = facts.findIndex(([label]) => label === 'Vertical');
  return at < 0 ? [...facts, fact] : [...facts.slice(0, at), fact, ...facts.slice(at)];
}

function Options({ options, value, busy, onPick }) {
  return (
    <div className="cw-pop">
      {options.map(o => (
        <button key={o.value} type="button" role="option" aria-selected={o.value === value} className="cw-mi" disabled={busy} onClick={() => onPick(o.value)}>
          <b style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 400 }}>{o.dot && <i className="cw-dot" aria-hidden="true" style={{ background: o.dot }} />}{o.label}</b>
          {o.value === value && <span>✓ now</span>}
        </button>
      ))}
    </div>
  );
}

function NumberForm({ draftKey, fields, record, found, busy, onSave }) {
  const [text, setText, clear] = usePopoverDraft(draftKey, '');
  // one stored line per form: "k=v;k=v" of the fields typed so far
  const typed = Object.fromEntries(String(text).split(';').filter(Boolean).map(p => p.split('=')));
  const value = k => (k in typed ? typed[k] : record?.[k] ?? '');
  const set = (k, v) => setText(Object.entries({ ...typed, [k]: v }).map(([a, b]) => `${a}=${b}`).join(';'));
  const submit = async e => {
    e.preventDefault();
    const body = Object.fromEntries(fields.filter(([k]) => k in typed).map(([k]) => [k, num(typed[k])]));
    if (await onSave(Object.keys(body).length ? body : null, Object.fromEntries(Object.keys(body).map(k => [k, record?.[k] ?? null])))) clear();
  };
  return (
    <form onSubmit={submit} className="cw-form" style={{ gap: 10, padding: 6 }}>
      {fields.map(([k, lb]) => {
        const use = found[k] != null && found[k] !== record?.[k] ? found[k] : null;
        return (
          <label key={k} className="cw-fld">
            <span className="cw-eb">{lb}{record?.[`${k}_source`] ? ` · ${SOURCE_WORD[record[`${k}_source`]] || record[`${k}_source`]}` : ''}</span>
            <input aria-label={lb} inputMode="numeric" className="cw-in" value={value(k)} onChange={e => set(k, e.target.value)} />
            {use != null && <span className="cw-mono">from research: {fmt(use)} · <button type="button" className="cw-lnk" onClick={() => set(k, String(use))}>Use</button></span>}
          </label>
        );
      })}
      <K2Button shape="round" type="submit" disabled={busy} style={{ alignSelf: 'flex-end' }}>{busy ? 'Saving…' : 'Save'}</K2Button>
    </form>
  );
}

function NextStepForm({ draftKey, before, busy, onSave }) {
  const [text, setText, clear] = usePopoverDraft(draftKey, before || '');
  return (
    <form onSubmit={async e => { e.preventDefault(); if (await onSave(text, before)) clear(); }} className="cw-form" style={{ gap: 10, padding: 6 }}>
      <label className="cw-fld"><span className="cw-eb">Next step</span>
        <input aria-label="Next step" className="cw-in" maxLength={200} placeholder="e.g. Send the one-pager" value={text} onChange={e => setText(e.target.value)} />
      </label>
      <K2Button shape="round" type="submit" disabled={busy} style={{ alignSelf: 'flex-end' }}>{busy ? 'Saving…' : 'Save'}</K2Button>
    </form>
  );
}

export default function CompanyFacts({ businessId, row, record, detail, steps, facts, canEdit, members, phone = false, factRef = null, onPatch, onChanged, onToast }) {
  const [open, setOpen] = useState(null);
  const [vBusy, setVBusy] = useState(false);
  const anchor = useRef(null);
  const edits = useCompanyEdits({ businessId, row, members, onPatch, onChanged, onToast });
  const editable = canEdit ? editableFacts(row, record) : [];
  const busy = w => edits.busy === w;
  const close = () => setOpen(null);
  const done = ok => { if (ok) close(); return ok; };
  const need = readinessOf(steps);
  const people = members.filter(m => m.role !== 'viewer');
  const colorOf = m => m.color || memberColor(members.indexOf(m));
  const owner = row.owner_user_id ? members.find(m => m.user_id === row.owner_user_id) : null;
  const found = researchNumbers(detail);
  const key = `${row.type}:${row.id}`;
  const vertical = record?.vertical || null;
  // A partner's Domains fact (Dec 10 rulings): the confirmed domains Apollo and Outlook matching key on; the Popover
  // is the domains editor, and its reply is this fact.
  const isPartner = row.type === 'partner';
  const [domains, setDomains] = useState(null);
  useEffect(() => {
    if (!isPartner) return undefined;
    let on = true;
    setDomains(null);
    goalsApi.partnerDomains(businessId, row.id).then(d => on && setDomains(d)).catch(() => on && setDomains({ domains: [], suggestions: [] }));
    return () => { on = false; };
  }, [businessId, row.id, isPartner]);
  const domainApi = {
    add: (id, body) => goalsApi.addPartnerDomain(businessId, id, body),
    update: (id, domainId, body) => goalsApi.updatePartnerDomain(businessId, id, domainId, body),
    remove: (id, domainId) => goalsApi.deletePartnerDomain(businessId, id, domainId),
  };
  const shown = isPartner ? withDomains(facts, domains) : facts;
  const saveNumbers = async (body, before) => (body ? done(await edits.saveNumbers(body, before)) : (close(), true));
  const pickVertical = async value => {
    if ((value || null) === (vertical.typed || null)) { close(); return; }
    setVBusy(true);
    try {
      const r = await goalsApi.setVertical(businessId, { type: row.type, id: row.id, vertical: value || null, expect: vertical.typed });
      close(); onChanged();
      onToast({ text: `${row.name}: vertical ${value ? verticalWord(vertical, value) : 'back to derived'}.`, ...(r.event ? { undo: async () => { await goalsApi.undoFlow(businessId, r.event.id); onChanged(); } } : {}) });
    } catch (e) { onToast({ text: e.message, tone: 'bad' }); } finally { setVBusy(false); }
  };
  const control = label => {
    if (label === 'Owner') return <Options value={row.owner_user_id || ''} busy={busy('owner')} onPick={async v => done(await edits.changeOwner(v))} options={[...people.map(m => ({ value: m.user_id, label: m.name, dot: colorOf(m) })), { value: '', label: 'Unassigned' }]} />;
    if (label === 'Team') return <Options value={row.owner_team || ''} busy={busy('team')} onPick={async v => done(await edits.changeTeam(v))} options={[...OWNER_TEAMS.map(t => ({ value: t, label: TEAM_LABEL[t] })), { value: '', label: 'None' }]} />;
    if (label === 'Type') return <Options value={record?.org_type || row.org_type || ''} busy={busy('type')} onPick={async v => done(await edits.changeType(v))} options={ORG_TYPE_ENUM.map(t => ({ value: t, label: ORG_TYPE_LABELS[t] }))} />;
    if (label === 'Vertical') return <Options value={vertical.typed || ''} busy={vBusy} onPick={pickVertical} options={[{ value: '', label: vertical.derived ? `${verticalWord(vertical, vertical.derived)} (derived)` : 'Unclassified (derived)' }, ...verticalOptions(vertical)]} />;
    if (label === 'Employees') return <NumberForm draftKey={`employees:${key}`} fields={[['employees', 'Employees']]} record={record} found={found} busy={busy('numbers')} onSave={saveNumbers} />;
    if (label === 'Reach') return <NumberForm draftKey={`reach:${key}`} fields={[['reach_employees', 'Covers (employees)'], ['reach_clients', 'Clients']]} record={record} found={found} busy={busy('numbers')} onSave={saveNumbers} />;
    if (label === 'Domains') return <div className="ui-theme-dark" style={{ padding: 6 }}><PartnerDomains partner={{ id: row.id }} canEdit api={domainApi} data={domains} onData={d => { setDomains(d); onChanged(); }} /></div>;
    return <NextStepForm draftKey={`next:${key}`} before={record?.next_step ?? row.next_step ?? null} busy={busy('next')} onSave={async (text, before) => done(await edits.saveNextStep(text, before))} />;
  };
  // short facts keep their words whole; the long ones (Source, Touches, Next step) share what is left and clip
  const cols = shown.map(([label]) => (['Source', 'Touches', 'Next step'].includes(label) ? 'minmax(0, 1.5fr)' : ['Page views', 'Reach', 'Vertical', 'Category', 'Domains'].includes(label) ? 'minmax(0, 1.25fr)' : 'minmax(max-content, 1fr)')).join(' ');
  return (
    <div data-facts-row className="cw-facts" style={{ gridTemplateColumns: cols }}>
      {shown.map(([label, value, muted, sub]) => {
        const ed = editable.includes(label);
        const nd = muted && need[label] ? need[label] : null;
        const title = nd ? nd.title : label === 'Vertical' && vertical ? (vertical.typed ? `typed · the derivation says ${vertical.derived ? `${verticalWord(vertical, vertical.derived)} · from its ${VIA_WORD[vertical.derived_via]}` : 'nothing stored says'}` : undefined) : typeof value === 'string' ? value : undefined;
        const dot = label === 'Owner' && owner && !nd ? colorOf(owner) : null;
        const body = (
          <>
            <div className="cw-eb">{label}{label === 'Page views' && <> <VisitorMetricsNote businessId={businessId} icon /></>}</div>
            <div className="cw-v" data-need={nd ? 'true' : undefined} style={muted && !nd ? { color: 'var(--k2-muted, #A8B2C0)' } : undefined}>
              <span>{dot && <i className="cw-dot" aria-hidden="true" style={{ background: dot, marginRight: 6 }} />}{nd ? nd.word : value}</span>
              {ed && <i aria-hidden="true">▾</i>}
            </div>
            <div className="cw-s" data-fact-sub>{sub || ' '}</div>
          </>
        );
        return (
          <div key={label} className="cw-f" data-fact={label} data-need={nd ? 'true' : undefined} title={title}>
            {ed
              ? <button type="button" data-fact-button ref={el => { if (factRef && el) factRef.current[label] = el; }} aria-label={`${label}: ${nd ? nd.word : value}. Change`} aria-haspopup={LISTS.includes(label) ? 'listbox' : 'dialog'} aria-expanded={open === label}
                  onClick={e => { anchor.current = e.currentTarget; setOpen(o => (o === label ? null : label)); }}>{body}</button>
              : body}
            {open === label && (
              <Popover anchorRef={anchor} label={label} role={LISTS.includes(label) ? 'listbox' : 'dialog'} roving={LISTS.includes(label) ? '[role=option]' : null} compact={phone} width={label === 'Next step' ? 320 : label === 'Domains' ? 440 : 250} onClose={close} data-fact-pop={label}>
                {control(label)}
              </Popover>
            )}
          </div>
        );
      })}
      {edits.error && <div className="cw-err" role="alert" style={{ gridColumn: '1 / -1', padding: '6px 22px' }}>{edits.error}</div>}
    </div>
  );
}
