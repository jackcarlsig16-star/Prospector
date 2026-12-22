import { useState, useEffect, useCallback } from 'react';
import { KIT2 } from '../../../../ui/tokens';
import { KitPage, K2Button, K2Seg, K2Tag, K2Pill, FadedLine } from '../../../../ui/kit2';
import Modal from '../../../../ui/overlay/Modal';
import ConfirmCard from '../../../../ui/overlay/ConfirmCard';
import { toast } from '../../../../ui/overlay/Toast';
import { goalsApi, OPEN_PIPELINE_RECORD } from '../goalsApi';
import { PageHead, MemberDot } from '../owners/ownersUi';
import { DialInfo } from '../Dial';
import TierChip from '../topTargets/TierChip';
import PeopleCompanyPanel from '../../PeopleCompanyPanel';
import { COLOUR_WORD } from '../../../../utils/weeklyTargets';
import { NO_CATEGORY_TARGET, NO_LIST_WORD, UNCATEGORISED } from '../../../../utils/categoryScorecard';
import { VIEW_WINDOWS, VIEW_WORD } from '../../../../utils/goalViews';
import MondayCard from './MondayCard';
import CompanyChannelsModal from './CompanyChannelsModal';
import { TargetEdit, HeadFields } from './GoalEdits';
import GoalViews from './GoalViews';


// category-scorecard-v1 Stage 3 + 4c (D13, REVISION 4) - Home › Goals: the scorecard by channel, one page. Header
// (since · last synced), the six measures as column heads (each definition behind its info mark and nowhere else),
// one row per channel - "actual / target" for the window, the to-date pair under it in the Week window, one colour
// word. A channel opens in place to its verticals (how the work is split: the same six figures, no target), and a
// vertical opens to its companies. Every figure is GET goals/category-scorecard's; this file only formats.
// A row says ONE state word, as one grey pill: "no verticals mapped", else "no target"; a vertical, "no list".
// goals-loop-v1 Stage 3: the Monday card sits above the table; a sub-channel prints under its parent; in the Week
// window the owner types a channel's target in place and, on an open row, its plan fields (GoalEdits); a company line
// opens "Channels for <company>" (M4).
// Stage 4 (D6, D7): the window switch is week | month | quarter | year - the week is this table under the Monday card,
// the other three are GoalViews; owner = the member the header's Me | Team switch stands on (their channels only, and
// no Monday card: its rows are the business's).
const MONO = "'Geist Mono', ui-monospace, monospace";
const DRAWER_SHOWN = 25;
const INK = { green: KIT2.good, amber: KIT2.gap, red: KIT2.bad };
const CSS = `
.cg-meta{display:flex;align-items:center;gap:6px 10px;flex-wrap:wrap;font:400 12.5px ${MONO};color:${KIT2.muted};margin:0 0 16px}
.cg-tr{display:grid;grid-template-columns:minmax(200px,1.7fr) repeat(6,minmax(0,1fr));gap:0 12px;align-items:start;border-top:1px solid ${KIT2.hairline};padding:9px 0;min-width:0}
.cg-tr > *{min-width:0}
.cg-th{border-top:0;padding:0 0 8px;align-items:end;font:500 10.5px ${MONO};letter-spacing:.1em;text-transform:uppercase;color:${KIT2.muted}}
.cg-th > span{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap}
.cg-th .dl-info{text-transform:none;letter-spacing:0}
.cg-sub{display:block;text-transform:none;letter-spacing:0;font:400 11.5px ${MONO};margin-top:2px}
.cg-open{all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:baseline;gap:6px;font:600 14px 'Geist',ui-sans-serif,system-ui,sans-serif;color:${KIT2.text};max-width:100%;overflow-wrap:anywhere}
.cg-open:focus-visible,.cg-line:focus-visible,.cg-more:focus-visible{outline:2px solid ${KIT2.accent};outline-offset:2px}
.cg-head{display:flex;align-items:center;gap:6px 8px;flex-wrap:wrap}
.cg-grey{font:400 12px ${MONO};color:${KIT2.muted};white-space:nowrap}
.cg-cell{display:flex;flex-direction:column;gap:1px;font-variant-numeric:tabular-nums}
.cg-n{font:600 14.5px 'Geist',ui-sans-serif,system-ui,sans-serif;color:${KIT2.text};white-space:nowrap}
.cg-n i,.cg-td i{font-style:normal;color:${KIT2.muted};margin:0 3px;font-weight:400}
.cg-td{font:400 12px ${MONO};color:${KIT2.muted};white-space:nowrap}
.cg-w{font:500 11.5px ${MONO};white-space:nowrap}
.cg-drawer{list-style:none;margin:0;padding:0 0 6px 18px;border-top:1px solid ${KIT2.hairline}}
.cg-drawrow{display:block}
.cg-vrow{padding:6px 0;border-top:1px dashed ${KIT2.hairline}}
.cg-vrow .cg-head{padding-left:18px}
.cg-vrow .cg-open{font-weight:500;font-size:13.5px;color:${KIT2.body}}
.cg-vn{font:500 13.5px 'Geist',ui-sans-serif,system-ui,sans-serif;color:${KIT2.body};white-space:nowrap}
.cg-drawer{margin-left:18px}
.cg-drawer li{border-top:1px solid ${KIT2.hairline}}
.cg-drawer li:first-child{border-top:0}
.cg-line{all:unset;box-sizing:border-box;cursor:pointer;display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1.2fr) minmax(0,.8fr) 56px 76px;gap:0 12px;align-items:center;width:100%;min-height:36px;font-size:13.5px;color:${KIT2.body}}
.cg-line b{font-weight:600;color:${KIT2.text};overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cg-line:hover b{text-decoration:underline}
.cg-more{all:unset;cursor:pointer;color:${KIT2.link};font-size:13px;font-weight:500;padding:8px 0}
.cg-sub-row .cg-head{padding-left:18px}
.cg-fields{display:flex;gap:6px 18px;flex-wrap:wrap;align-items:center;padding:8px 0 8px 18px;font:400 12.5px ${MONO};color:${KIT2.muted}}
.cg-li{display:flex;align-items:center;gap:8px}
.cg-li .cg-line{flex:1 1 auto;min-width:0;width:auto}
.cg-foot{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:16px}
.gv-tr{grid-template-columns:minmax(150px,1.3fr) repeat(var(--gv-n),minmax(0,1fr))}
.gv-note{flex-basis:100%;font:400 12.5px ${MONO};color:${KIT2.muted};overflow-wrap:anywhere}
.gv-tr .cg-n,.gv-tr .cg-td{white-space:normal;overflow-wrap:anywhere}
@media (max-width:899px){
  .cg-tr{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px 10px}
  .cg-tr > :first-child{grid-column:1 / -1}
  .gv-tr{grid-template-columns:repeat(3,minmax(0,1fr))}
  .gv-th{display:none}
  .cg-cell::before{content:attr(data-label);font:500 10px ${MONO};letter-spacing:.08em;text-transform:uppercase;color:${KIT2.muted}}
  .cg-drawer{padding-left:0;margin-left:0}
  .cg-vrow .cg-head,.cg-sub-row .cg-head,.cg-fields{padding-left:0}
  .cg-line{grid-template-columns:minmax(0,1fr) auto;gap:2px 10px;padding:8px 0;min-height:44px}
  .cg-line > :nth-child(n+3){grid-column:auto}
  .cg-open{min-height:44px;align-items:center}
}
`;
if (typeof document !== 'undefined' && !document.getElementById('category-goals-css')) {
  const el = document.createElement('style');
  el.id = 'category-goals-css';
  el.textContent = CSS;
  document.head.appendChild(el);
}

const n = v => Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 1 });
const dayWord = d => new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const whenWord = iso => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const said = (a, t) => (t == null ? n(a) : `${n(a)} of ${n(t)}`);
export const cellWord = (c, rowHasTarget) => (c.colour === 'grey' ? (rowHasTarget ? NO_CATEGORY_TARGET : null) : COLOUR_WORD[c.colour]);
const Pair = ({ a, t }) => <>{n(a)}{t != null && <><i aria-hidden="true">/</i>{n(t)}</>}</>;

function Cell({ measure, c, window, rowHasTarget, basis, edit = null }) {
  const word = cellWord(c, rowHasTarget), under = window === 'week' && c.to_date ? c.to_date : null;
  const label = `${measure.label}: ${said(c.actual, c.target)}${under ? `, to date ${said(under.actual, under.target)}` : ''}${word ? `, ${word}` : ''}${c.modelled ? `, modelled${basis ? `: ${basis}` : ''}` : ''}`;
  return (
    <span role="cell" className="cg-cell" data-cell={measure.key} data-colour={c.colour} data-label={measure.label} aria-label={label}>
      <span className="cg-n" data-modelled={c.modelled || undefined} title={c.modelled ? `Modelled: the lives via channel typed on Settings › Plan › Channels${basis ? ` · ${basis}` : ''}` : undefined} style={c.modelled ? { color: KIT2.gap } : undefined}><Pair a={c.actual} t={c.target} /></span>
      {under && <span className="cg-td" data-to-date><Pair a={under.actual} t={under.target} /></span>}
      {word && <span className="cg-w" style={{ color: INK[c.colour] || KIT2.muted }}>{word}</span>}
      {edit}
    </span>
  );
}

const idOf = (...keys) => `cg-${keys.join('-')}`;
function SubCell({ measure, c, window }) {
  const under = window === 'week' && c.to_date ? c.to_date : null;
  return (
    <span role="cell" className="cg-cell" data-cell={measure.key} data-label={measure.label} aria-label={`${measure.label}: ${n(c.actual)}${under ? `, to date ${n(under.actual)}` : ''}`}>
      <span className="cg-vn">{n(c.actual)}</span>
      {under && <span className="cg-td" data-to-date>{n(under.actual)}</span>}
    </span>
  );
}

function Companies({ id, vertical, lookup, onOpen, onChannels }) {
  const [all, setAll] = useState(false);
  const list = all ? vertical.companies : vertical.companies.slice(0, DRAWER_SHOWN);
  if (!list.length) return <div role="row" className="cg-drawrow" id={id}><p role="cell" className="cg-grey" style={{ margin: 0, padding: '8px 0 10px 36px' }}>No company has reached a stage here yet.</p></div>;
  return (
    <div role="row" className="cg-drawrow" id={id}><div role="cell">
    <ul className="cg-drawer" data-drawer={vertical.vertical_key} aria-label={`${vertical.label}: companies`}>
      {list.map(c => {
        const who = c.owner_user_id ? lookup(c.owner_user_id) : null;
        return (
          <li key={c.key} className="cg-li">
            <button type="button" className="cg-line" data-line={c.key} onClick={() => onOpen(c)} aria-label={`Open ${c.name}`}>
              <b>{c.name}</b>
              <span>{c.stage_word} · {dayWord(c.stage_day)}</span>
              <span data-line-owner={c.owner_user_id || 'none'}>{who ? <MemberDot color={who.color} name={who.first} /> : <span className="cg-grey">no owner</span>}</span>
              <span>{c.tier && <TierChip qual={{ tier: c.tier }} short />}</span>
              <span className="cg-grey">{c.last_touch ? dayWord(c.last_touch) : '—'}</span>
            </button>
            {onChannels && <button type="button" className="ov-link" style={{ fontSize: 12.5, whiteSpace: 'nowrap' }} onClick={() => onChannels(c)} aria-label={`Channels for ${c.name}`} data-line-channels={c.key}>Channels{c.channels.length > 1 ? ` · ${c.channels.length}` : ''}</button>}
          </li>
        );
      })}
      {!all && vertical.companies.length > DRAWER_SHOWN && <li><button type="button" className="cg-more" onClick={() => setAll(true)} data-show-all>Show all {n(vertical.companies.length)}</button></li>}
    </ul>
    </div></div>
  );
}

// An open channel: its verticals as sub-rows, one of them open to its companies.
function Verticals({ row, measures, window, openV, setOpenV, lookup, onOpen, onChannels }) {
  if (!row.verticals.length) return <div role="row" className="cg-drawrow" id={idOf(row.channel_key)}><p role="cell" className="cg-grey" style={{ margin: 0, padding: '8px 0 10px 18px' }}>No vertical points at this channel yet.</p></div>;
  return (
    <div role="presentation" id={idOf(row.channel_key)} data-verticals={row.channel_key}>
      {row.verticals.map(v => {
        const isOpen = openV === v.vertical_key, id = idOf(row.channel_key, v.vertical_key);
        return (
          <div key={v.vertical_key} role="presentation" data-vertical={v.vertical_key}>
            <div role="row" className="cg-tr cg-vrow">
              <span role="rowheader" className="cg-head">
                <button type="button" className="cg-open" aria-expanded={isOpen} aria-controls={id} onClick={() => setOpenV(isOpen ? null : v.vertical_key)}>
                  <span aria-hidden="true" style={{ color: KIT2.muted, fontSize: 10 }}>{isOpen ? '▾' : '▸'}</span>{v.label}
                </button>
                {v.short_code && <K2Tag>{v.short_code}</K2Tag>}
                {v.no_list && <K2Pill data-no-list>{NO_LIST_WORD}</K2Pill>}
              </span>
              {measures.map(m => <SubCell key={m.key} measure={m} c={v.cells[m.key]} window={window} />)}
            </div>
            {isOpen && <Companies id={id} vertical={v} lookup={lookup} onOpen={onOpen} onChannels={onChannels} />}
          </div>
        );
      })}
    </div>
  );
}

export default function CategoryGoalsView({ businessId, canEdit = false, isOwner = false, lookup, members, meId, owner = null, compact = false, onNav }) {
  const [window_, setWindow] = useState('week');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);
  const [openV, setOpenV] = useState(null);
  const [ask, setAsk] = useState(null);
  const [busy, setBusy] = useState(false);
  const [win, setWin] = useState(null);
  const [tag, setTag] = useState(null);
  const load = useCallback(() => goalsApi.categoryScorecard(businessId, 'week', owner).then(d => { setData(d); setError(''); }).catch(e => setError(e.message)), [businessId, owner]);
  useEffect(() => { load(); }, [load]);
  const closeWin = useCallback(() => setWin(null), []);
  const winToast = useCallback(t => toast(t.text), []);

  const writeNow = async (confirm = false) => {
    setBusy(true); setError('');
    try { const d = await goalsApi.writeCategoryActuals(businessId, confirm ? { confirm: true } : {}); setAsk(null); toast(`Actuals written for the week of ${dayWord(d.week_start)}: ${n(d.written)} rows${d.kept_typed ? `, ${n(d.kept_typed)} typed kept` : ''}.`); await load(); }
    catch (e) { if (e.status === 409 && !confirm) setAsk(e.message); else { setAsk(null); setError(e.message); } }
    finally { setBusy(false); }
  };

  if (!data) return error ? <p role="alert" style={{ color: KIT2.bad }}>Goals: {error}</p> : <p className="ov-mono" style={{ padding: 8 }}>Reading the goals…</p>;
  const synced = data.list_read && data.last_write ? data.last_synced : null;
  const syncLines = [
    'Last synced',
    data.list_read ? data.list_read.line || `Apollo lists read ${whenWord(data.list_read.at)}` : 'The Apollo lists have not been read yet.',
    data.last_write ? `Actuals written ${whenWord(data.last_write.at)} · week of ${dayWord(data.last_write.week_start)}` : 'The Monday write has not run yet.',
    data.gaps.sequenced_not_in_prospector ? `Sequenced in Apollo, not in Prospector · ${n(data.gaps.sequenced_not_in_prospector)}` : null,
    data.gaps.approached_with_no_record ? `Approached with no record · ${n(data.gaps.approached_with_no_record)}` : null,
    `Green from ${data.settings.green_pct} % of the target, amber from ${data.settings.amber_pct} %, read to date where a to-date target exists.`,
  ];
  const week = window_ === 'week';

  return (
    <KitPage>
      <section className="ov-page" aria-labelledby="h-category-goals" data-category-goals={window_} data-rows={data.channels.length}>
        <PageHead crumb="Home › Goals" title={<span id="h-category-goals">Goals</span>} compact={compact}>
          <K2Seg label="Window" items={VIEW_WINDOWS.map(w => [w, VIEW_WORD[w]])} value={window_} onChange={setWindow} />
        </PageHead>
        <p className="cg-meta" data-goals-meta>
          {data.start ? <span data-goals-since>since {dayWord(data.start)}</span> : <span data-goals-since="none">no start date{isOwner && <> · <button type="button" className="ov-link" onClick={() => onNav('settings', 'plan')}>Set ▸</button></>}</span>}
          <span aria-hidden="true">·</span>
          <span data-goals-synced={synced ? 'yes' : 'no'}>{synced ? `Last synced ${whenWord(synced)}` : 'not yet synced'}</span>
          <DialInfo label="About the last sync" lines={syncLines} compact={compact} />
        </p>
        {error && <p role="alert" style={{ color: KIT2.bad, fontSize: 13, margin: '0 0 8px' }}>{error}</p>}
        {!week && <GoalViews businessId={businessId} window={window_} owner={owner} isOwner={isOwner} compact={compact} onNav={onNav} />}
        {week && !owner && <MondayCard businessId={businessId} compact={compact} onNav={onNav} onChanged={load} />}
        {week && <FadedLine />}
        {week && <div role="table" aria-label="Goals by channel, week" data-goals-table style={{ marginTop: 12 }}>
          <div role="row" className="cg-tr cg-th">
            <span role="columnheader"><span className="cg-cat">Channel<span className="cg-sub">this week · to date under it</span></span></span>
            {data.measures.map(m => <span key={m.key} role="columnheader" data-head={m.key}>{m.label}<DialInfo label={`About ${m.label}`} lines={[m.label, m.definition]} compact={compact} /></span>)}
          </div>
          {data.channels.map(row => {
            const isOpen = open === row.channel_key, rowHasTarget = row.colour !== 'grey', none = row.channel_key === UNCATEGORISED;
            const typing = isOwner && !none;
            return (
              <div key={row.channel_key} role="rowgroup" data-category={row.channel_key} data-colour={row.colour}>
                <div role="row" className={`cg-tr${row.parent_key ? ' cg-sub-row' : ''}`} data-parent={row.parent_key || undefined}>
                  <span role="rowheader" className="cg-head">
                    <button type="button" className="cg-open" aria-expanded={isOpen} aria-controls={idOf(row.channel_key)} onClick={() => { setOpen(isOpen ? null : row.channel_key); setOpenV(null); }} style={none ? { color: KIT2.muted } : undefined}>
                      <span aria-hidden="true" style={{ color: KIT2.muted, fontSize: 10 }}>{isOpen ? '▾' : '▸'}</span>{row.label}
                    </button>
                    {row.band && <K2Tag data-band>{row.band}</K2Tag>}
                    {none && <DialInfo label="About Uncategorised" lines={['Uncategorised', 'Companies with no vertical, or whose vertical has no channel. It has no target.', `Employers ${n(row.by_kind.employer)} · partners ${n(row.by_kind.partner)} · other ${n(row.by_kind.other)}`]} compact={compact} />}
                    {row.state && <K2Pill data-state>{row.state}</K2Pill>}
                  </span>
                  {data.measures.map(m => <Cell key={m.key} measure={m} c={row.cells[m.key]} window="week" rowHasTarget={rowHasTarget} basis={row.lives_basis}
                    edit={typing ? <TargetEdit businessId={businessId} channel={row} measure={m} week={data.week_start} cell={row.cells[m.key]} compact={compact} onDone={load} /> : null} />)}
                </div>
                {isOpen && isOwner && row.head && <HeadFields businessId={businessId} row={row} members={members} compact={compact} onDone={load} />}
                {isOpen && <Verticals row={row} measures={data.measures} window="week" openV={openV} setOpenV={setOpenV} lookup={lookup} onOpen={c => setWin({ company: c.name, link: { type: c.type, id: c.id } })} onChannels={canEdit || isOwner ? c => setTag({ type: c.type, id: c.id, name: c.name }) : null} />}
              </div>
            );
          })}
          {data.total && data.channels.some(r => r.channel_key !== UNCATEGORISED) && (
            <div role="rowgroup" data-goals-total data-in-two={data.total.in_two}>
              <div role="row" className="cg-tr">
                <span role="rowheader" className="cg-head">
                  <span className="cg-vn" style={{ fontWeight: 600 }}>All companies</span>
                  {(data.total.note || data.total.closed_note) && <DialInfo label="About the total" lines={['All companies', 'Each company once, whatever channels hold it.', data.total.note, data.total.closed_note].filter(Boolean)} compact={compact} />}
                </span>
                {data.measures.map(m => <SubCell key={m.key} measure={m} c={data.total.cells[m.key]} window="week" />)}
              </div>
            </div>
          )}
        </div>}
        {week && data.channels.every(r => r.channel_key === UNCATEGORISED) && <p className="cg-grey" style={{ padding: '14px 0', whiteSpace: 'normal' }} data-goals-empty={owner ? 'owner' : 'none'}>{owner ? 'No channel has this owner yet.' : 'No channel yet.'}{isOwner && <> <button type="button" className="ov-link" onClick={() => onNav('settings', 'plan')}>{owner ? 'Set a channel’s owner ▸' : 'Add channels ▸'}</button></>}</p>}
        <div className="cg-foot" data-goals-foot>
          {canEdit && <K2Button disabled={busy} onClick={() => writeNow(false)} data-write-now>Write now</K2Button>}
          {isOwner && <K2Button onClick={() => onNav('settings', 'plan')} data-import-targets>Import category targets</K2Button>}
          <a className="k2-btn" href={goalsApi.categoryExportUrl(businessId, 'ytd')} target="_blank" rel="noreferrer" data-export>Export</a>
        </div>
      </section>
      {ask && (
        <Modal label="Write last week's actuals by channel" bare compact={compact} onClose={() => setAsk(null)}>
          <ConfirmCard title={ask} confirm="Replace" busy={busy} onConfirm={() => writeNow(true)} onCancel={() => setAsk(null)} data-write-confirm />
        </Modal>
      )}
      {tag && <CompanyChannelsModal businessId={businessId} target={tag} compact={compact} onClose={() => setTag(null)} onSaved={load} />}
      {win && <PeopleCompanyPanel businessId={businessId} person={win} canEdit={canEdit} members={members} meId={meId} onToast={winToast} onClose={closeWin} onOpenFull={() => { const link = win.link; setWin(null); window.dispatchEvent(new CustomEvent(OPEN_PIPELINE_RECORD, { detail: { key: `${link.type}-${link.id}` } })); }} />}
    </KitPage>
  );
}
