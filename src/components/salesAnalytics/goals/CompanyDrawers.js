import { useState, useEffect } from 'react';
import { SignalsCard, TodosCard, WaitingCard, NotesCard, PeopleCard, notesRows, notesText } from './CompanyPanelSections';
import { ClientCard, FilesCard } from './ClientParts';
import { md, TIMELINE_KIND, signalText } from './companyPanelFacts';
import { readDrawers, writeDrawer } from '../../../utils/companyDrawers';
import { goalsApi } from './goalsApi';
import CampaignsFact from './CampaignsFact';
import MeetingSourceFact, { useMeetingSources, meetingsOf } from './MeetingSourceFact';
import { pageViews7d } from '../../../utils/visitorMetrics';
import { FadedLine } from '../../../ui/kit2';
import { SECTION_COLORS, sectionInk } from '../../../ui/tokens';
import './cardCss';

// facade-v1 A16 - Activity: the seven rows under one faded line, in this order - Signals · People · Open to-dos ·
// Waiting on them · Notes & touches · Client · Files - each a hairline row: label · count · a one-line preview · ONE
// link. The link opens the same modal as the actions row ("Add ▸" on People, Open to-dos, Waiting on them, Notes &
// touches; "Make client ▸" on Client) or the row itself ("Open ▸" on Signals, "Files ▸"). Clicking the row opens its
// list in place. Open state per viewer per company (src/utils/companyDrawers.js); Signals opens itself while the
// Interest band is live. Viewers get rows without the modal links. Client and Files are an employer's.
const RECORD = ['partner', 'employer', 'target'];
const when = at => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const titleCase = s => String(s || '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

// -> [{ id, label, count, preview, link: [label, what] | null }] (pure). what = the modal the link opens
// ('contact' | 'todo' | 'waiting' | 'note' | 'client') or 'open' (the row itself).
export function drawerRows(row, detail, { files = null, flow = [], lookup = () => null, canEdit = false } = {}) {
  const isRecord = RECORD.includes(row.type);
  const t = detail.timeline[0];
  const word = t ? (TIMELINE_KIND[t.kind] || ['Signal'])[0] : null;
  const people = detail.people;
  const todo = detail.todos[0], wait = detail.waiting[0];
  const notes = notesRows(detail, flow);
  const c = detail.record?.client || {};
  // the rolling 7-day figure is printed here once; a Signals row inside prints what its own pull added
  const week = Number(detail.visits?.[0]?.visits_7d) || 0;
  const add = what => (canEdit ? ['Add ▸', what] : null);
  return [
    { id: 'signals', label: 'Signals', count: detail.timeline.length, preview: [t ? `${[word, signalText(t)].filter(Boolean).join(' · ')} · ${md(t.at)}` : week ? null : 'No signals yet', week ? pageViews7d(week) : null].filter(Boolean).join(' · '), link: ['Open ▸', 'open'] },
    (isRecord || people.length > 0) && { id: 'people', label: 'People', count: people.length, preview: people.length ? [...people.slice(0, 2).map(p => p.name), people.length > 2 ? `+${people.length - 2}` : null].filter(Boolean).join(' · ') : 'None identified yet',
      link: row.type === 'employer' || row.type === 'partner' ? add('contact') : null },
    { id: 'todos', label: 'Open to-dos', count: detail.todos.length, preview: todo ? `${todo.text}${todo.due_date ? ` · due ${md(todo.due_date)}` : ''}` : 'None open', link: add('todo') },
    { id: 'waiting', label: 'Waiting on them', count: detail.waiting.length, preview: wait ? `${wait.waiting_on ? `${wait.waiting_on} · ` : ''}${wait.text}` : 'Nothing owed', link: isRecord ? add('waiting') : null },
    { id: 'notes', label: 'Notes & touches', count: notes.length, preview: notes.length ? notes.slice(0, 2).map(e => `${when(e.at)} · ${notesText(e, lookup)}`).join(' · ') : 'Nothing yet', link: add('note') },
    row.type === 'employer' && { id: 'client', label: 'Client', count: '—', preview: c.client_status ? `${titleCase(c.client_status)}${c.client_since ? ` · since ${md(c.client_since)}` : ''}` : 'Not a client yet', link: canEdit ? [c.client_status ? 'Edit ▸' : 'Make client ▸', 'client'] : null },
    row.type === 'employer' && { id: 'files', label: 'Files', count: files ? files.length : '…', preview: files?.length ? `${files[0].title} · ${md(files[0].uploaded_at)}` : 'No agreements or financials yet', link: ['Files ▸', 'open'] },
  ].filter(Boolean);
}

export default function CompanyDrawers({ businessId, row, detail, canEdit, members = [], lookup, flow = [], files = null, version = 0, onModal, onChanged, onToast, initialSection = null }) {
  const key = `${row.type}-${row.id}`;
  const live = !!detail.interest?.show;
  const initial = () => ({ ...readDrawers(key), ...(live ? { signals: true } : {}), ...(initialSection === 'people' ? { people: true } : {}) });
  const [open, setOpen] = useState(initial);
  useEffect(() => { setOpen(initial); }, [key, live]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (initialSection !== 'people') return;
    const el = document.querySelector('[data-company-drawers] [data-drawer="people"]');
    if (el?.scrollIntoView) el.scrollIntoView({ block: 'start' });
  }, [initialSection]);
  const toggle = (id, next) => { setOpen(o => ({ ...o, [id]: next })); writeDrawer(key, id, next); };
  const cardProps = { businessId, row, detail, canEdit, onChanged, onToast, bare: true };
  // rulings 2115 Q3: Campaigns and Meetings live in the previews - "in n campaigns" on Signals, "n meetings · source: …"
  // on Notes & touches - and their lines (a meeting's source stays editable) inside those rows.
  const isRecord = RECORD.includes(row.type);
  const [campaigns, setCampaigns] = useState(0);
  useEffect(() => {
    if (!isRecord) return undefined;
    let on = true;
    goalsApi.companyCampaigns(businessId, row.type, row.id).then(l => on && setCampaigns(l.length)).catch(() => on && setCampaigns(0));
    return () => { on = false; };
  }, [businessId, row.type, row.id, isRecord]);
  const meetingData = useMeetingSources(businessId, isRecord);
  const meetings = meetingsOf(meetingData.data, row);
  const more = { signals: campaigns ? `in ${campaigns} campaign${campaigns === 1 ? '' : 's'}` : null, notes: meetings.length ? `${meetings.length} meeting${meetings.length === 1 ? '' : 's'} · ${meetings[0].says}` : null };
  const rows = drawerRows(row, detail, { files, flow, lookup, canEdit }).map(r => (more[r.id] ? { ...r, preview: `${r.preview} · ${more[r.id]}` } : r));
  const body = id => {
    if (id === 'signals') return <><SignalsCard {...cardProps} />{isRecord && <CampaignsFact businessId={businessId} row={row} />}</>;
    if (id === 'people') return <PeopleCard {...cardProps} members={members} />;
    if (id === 'todos') return <TodosCard {...cardProps} />;
    if (id === 'waiting') return <WaitingCard {...cardProps} />;
    if (id === 'notes') return <><NotesCard {...cardProps} lookup={lookup} flow={flow} />{meetings.length > 0 && <MeetingSourceFact businessId={businessId} row={row} canEdit={canEdit} shared={meetingData} />}</>;
    if (id === 'client') return <ClientCard {...cardProps} onMake={() => onModal('client')} />;
    return <FilesCard businessId={businessId} row={row} canEdit={canEdit} version={version} onToast={onToast} bare />;
  };
  return (
    <section aria-label="Activity" data-company-drawers style={{ minWidth: 0 }}>
      <div className="cw-sec"><h3>Activity</h3></div>
      <FadedLine />
      {rows.map(r => (
        <div key={r.id} className="cw-dr" data-drawer={r.id} data-open={open[r.id] ? 'true' : 'false'}>
          <div className="cw-drrow">
            <button type="button" aria-expanded={!!open[r.id]} onClick={() => toggle(r.id, !open[r.id])}>
              <i className="cw-bar" aria-hidden="true" data-bar style={{ background: SECTION_COLORS[r.id] }} />
              <b>{r.label}</b>
              <span className="cw-mono" data-count style={{ color: sectionInk(r.id, r.count) }}>{r.count}</span>
              <span className="cw-p" data-preview>{r.preview}</span>
            </button>
            {r.link && <button type="button" className="cw-lnk" data-row-link={r.link[1]} aria-label={`${r.link[0].replace(' ▸', '')}: ${r.label}`} onClick={() => (r.link[1] === 'open' ? toggle(r.id, true) : onModal(r.link[1]))}>{r.link[0]}</button>}
          </div>
          {open[r.id] && <div className="cw-drbody">{body(r.id)}</div>}
        </div>
      ))}
    </section>
  );
}
