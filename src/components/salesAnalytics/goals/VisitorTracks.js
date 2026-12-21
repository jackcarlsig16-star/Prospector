import { useState, useEffect, useCallback, Fragment } from 'react';
import { SA } from '../theme';
import { goalsApi } from './goalsApi';
import { linkBtn } from '../tasks/TaskRow';
import { cardStyle, labelStyle, h3Style, subStyle, numStyle, inputStyle, Chip, Btn, ErrorNote } from './goalsUi';
import { SeenPersonModal } from './CompanyModals';
import { InfoNote, INFO_CSS } from './attention/attentionUi';
import { K2Pill } from '../../../ui/kit2';
import { KIT2 } from '../../../ui/tokens';
import { PAGE_VIEWS_HEAD, ACTIVE_WEEKS_HEAD, IDENTIFIED_HEAD, mdWord } from '../../../utils/visitorMetrics';
import { TRACK_SHORT, CANNOT_PLACE_WORD, LIVES_UNKNOWN, ROLE_CLASS_WORD, INTENT_LEVEL_WORD, PERSON_SOURCE_WORD, livesWord } from '../../../utils/visitorTracks';

// qualification-score-v2 Stage 3 - Pipeline › Web visitors by track: A · Review · B · C · Partner · NQ, each by score
// then employees, with "cannot place" as its own line inside NQ (lives unknown). A row opens its score parts and the
// people history (names and titles only - the table holds no email and no phone); Members reach "+ Seen visitor" there.
// One read for the page (goals/visits/tracks); a company's people are read when its row is opened.
// Stage 4b: a row whose tier in Apollo differs from ours carries "Apollo: <tier>" (agreeing rows carry nothing). The
// tiers come from the last "Compare with Apollo" read - a Member's button, at most 7 Apollo calls, never scheduled.
// Which Apollo lists and fields it reads is typed by the workspace owner under "Apollo names"; saving looks the nine
// names up at once (2 Apollo calls) and says how many were found. Until all are found the button is off and says so.
export const COLUMNS = ['Track', 'Company', 'Size band', 'Employees', ACTIVE_WEEKS_HEAD, 'Last seen', PAGE_VIEWS_HEAD, IDENTIFIED_HEAD, 'Buyer / influencer titles', 'Score', 'Outreach'];
export const OPEN_AT_START = ['A', 'review', 'B'];
const TONE = { A: SA.accent, review: SA.warn, B: SA.text, C: SA.soft, partner: SA.soft, NQ: SA.muted };
const num = n => (n == null ? '—' : Number(n).toLocaleString('en-US'));
const md = d => (d ? mdWord(String(d).slice(0, 10)) : '—');
const cos = n => `${num(n)} ${n === 1 ? 'company' : 'companies'}`;
const groupBtn = { background: 'none', border: 0, padding: 0, font: 'inherit', textAlign: 'left', cursor: 'pointer', display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap', minHeight: 28 };
const cell = { padding: '8px 8px', borderTop: `1px solid ${SA.track}`, verticalAlign: 'top', fontSize: 12.5, color: SA.text };
export const outreachWord = t => (t?.count ? `${t.count} · last ${[md(t.at), t.what].filter(Boolean).join(' ')}${t.by ? ` · ${t.by}` : ''}` : 'None yet');
export const titlesOf = r => [...r.buyer_titles.map(t => `Buyer: ${t}`), ...r.influencer_titles.map(t => `Influencer: ${t}`)];
export const groupLine = (g, summary) => { const s = summary.rows.find(x => x.track === g.track); return `${cos(g.rows.length)} · ${s?.known ? `${livesWord(s.lives)} lives` : g.rows.length ? LIVES_UNKNOWN : '0 lives'}`; };
// In the head, not the section: the page's text holds no stylesheet.
if (typeof document !== 'undefined' && !document.getElementById('na-info-css')) {
  const el = document.createElement('style');
  el.id = 'na-info-css';
  el.textContent = INFO_CSS;
  document.head.appendChild(el);
}
const FIELDS_OFF = 'Fields not readable — review agreement off';
export const apolloNote = a => `Apollo’s tier is the other job’s grade of the same company; shown where it differs. ${a?.read_on ? `Read ${md(a.read_on)}.` : 'Not read yet.'}${a?.ready && a.found?.fields_readable === false ? ` ${FIELDS_OFF}.` : ''}`;
export const namesNotice = r => {
  if (!r.names_set) return 'Apollo names saved. Compare with Apollo stays off until all nine are typed.';
  const head = `Apollo names saved: found ${r.found.n} of ${r.found.of} · ${r.calls} Apollo calls, 0 credits.`;
  const fields = r.found.fields_readable ? '' : ` ${FIELDS_OFF}: the compare reads the four lists alone.`;
  return r.ready ? `${head}${fields}` : `${head} Not found: ${r.found.missing.join(' · ')}. Compare with Apollo stays off.${fields}`;
};
const offWord = a => (!a.names_set ? 'names not set' : a.found ? `found ${a.found.n} of ${a.found.of}` : 'names not looked up');
export const compareNotice = r => (r.ran ? `Apollo read ${md(r.read_on)}: ${num(r.counts.matched)} of our companies are in its tier lists · ${num(r.counts.agree)} agree · ${num(r.counts.differ)} differ · ${r.calls} Apollo calls, ${r.credits == null ? 'credits not re-read' : `${r.credits} credits`}` : `${r.reason}.`);
export const COMPARE_TITLE = a => (a.ready ? `Reads Apollo’s four tier lists: at most ${a.max_calls} Apollo calls, 0 credits, once a day. Nothing is written to Apollo.` : a.names_set ? 'Apollo’s names are not all found: the workspace owner saves them again under “Apollo names”. Nothing is spent until then.' : 'The workspace owner types the names of Apollo’s four tier lists and five fields first. Nothing is spent until then.');
const ApolloPill = ({ r }) => (r.apollo && !r.apollo.agrees ? <K2Pill color={KIT2.muted} title="The other job’s tier for this company in Apollo" data-apollo-tier={r.apollo.tier}>Apollo: {r.apollo.tier}</K2Pill> : null);
const cardRow = r => (r.record ? { type: r.record.type, id: r.record.id, name: r.name } : { type: 'visitor', id: r.company_key, name: r.name });

const namesFull = names => Object.values(names).every(g => Object.values(g).every(v => String(v).trim()));
function NamesForm({ businessId, apollo, onSaved, onNotice }) {
  const [names, setNames] = useState(apollo.names);
  const [saving, setSaving] = useState(false);
  const save = async e => {
    e.preventDefault(); setSaving(true);
    try { const r = await goalsApi.saveApolloNames(businessId, names); onNotice({ text: namesNotice(r) }); } catch (err) { onNotice({ text: err.message }); } finally { await onSaved(); setSaving(false); }
  };
  return (
    <form data-apollo-names onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 10, borderTop: `1px solid ${SA.border}`, paddingTop: 12 }}>
      <span style={{ ...subStyle, fontSize: 13 }}>The names of the four account lists and five account fields in Apollo, exactly as Apollo shows them. Saving all nine looks them up in Apollo at once: {apollo.lookup_calls} Apollo calls a save, 0 credits, {apollo.lookups_left_today} of today’s saves left.</span>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
        {apollo.name_slots.map(([group, key, what]) => (
          <label key={`${group}.${key}`} style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
            <span style={labelStyle}>{what}</span>
            <input type="text" maxLength={120} autoComplete="off" style={{ ...inputStyle, width: '100%' }} value={names[group][key]} onChange={e => setNames(n => ({ ...n, [group]: { ...n[group], [key]: e.target.value } }))} />
          </label>
        ))}
      </div>
      <div><Btn primary type="submit" disabled={saving || (apollo.lookups_left_today <= 0 && namesFull(names))}>{saving ? 'Saving…' : 'Save names'}</Btn></div>
    </form>
  );
}

function Detail({ businessId, r, canEdit, narrow, onNotice }) {
  const [people, setPeople] = useState(null);
  const [error, setError] = useState('');
  const [typing, setTyping] = useState(false);
  const load = useCallback(() => goalsApi.visitTrackPeople(businessId, r.company_key).then(d => { setPeople(d.people); setError(''); }).catch(e => setError(e.message)), [businessId, r.company_key]);
  useEffect(() => { load(); }, [load]);
  const p = r.points;
  return (
    <div data-track-detail={r.company_key} style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '10px 0 14px' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
        <span style={labelStyle}>Score</span>
        <span style={{ color: SA.text, ...numStyle }}>{num(r.score)} of 9 = size {p.fit} + active weeks {p.weeks} + identified people {p.people} + buyer or influencer {p.role}</span>
        {r.intent_level && <span style={{ color: SA.soft }}>{INTENT_LEVEL_WORD[r.intent_level]}</span>}
        {r.why && <span style={{ color: SA.soft, overflowWrap: 'anywhere' }}>{r.why}</span>}
        {r.override_note && <span style={{ color: SA.soft }}>{r.override_note}</span>}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={labelStyle}>People history</span>
          {canEdit && <Btn onClick={() => setTyping(true)} title="A visitor you saw in Apollo: name, title, the day seen">+ Seen visitor</Btn>}
        </div>
        {error && <ErrorNote message={error} />}
        {!people && !error && <span style={subStyle}>Loading people…</span>}
        {people && !people.length && <span style={subStyle}>None identified yet.</span>}
        {people && people.length > 0 && (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {people.map(x => (
              <li key={x.id} data-track-person={x.role_class} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <b style={{ fontWeight: 600, color: SA.text }}>{x.first_name}{x.last_name_initial ? ` ${x.last_name_initial}.` : ''}</b>
                <span style={{ color: SA.soft, overflowWrap: 'anywhere' }}>{x.title || 'no title'}</span>
                <Chip style={{ height: 20, fontSize: 11 }}>{ROLE_CLASS_WORD[x.role_class] || x.role_class}</Chip>
                <span style={{ color: SA.muted, fontSize: 12, ...numStyle }}>{x.first_seen === x.last_seen ? `seen ${md(x.last_seen)}` : `seen ${md(x.first_seen)} – ${md(x.last_seen)}`}{narrow ? '' : ` · ${PERSON_SOURCE_WORD[x.source] || x.source}`}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {typing && <SeenPersonModal businessId={businessId} row={cardRow(r)} compact={narrow} onClose={() => setTyping(false)} onChanged={load} onToast={onNotice} />}
    </div>
  );
}

function Rows({ rows, narrow, open, onToggle, detailProps }) {
  const nameBtn = r => <button type="button" style={{ ...linkBtn, fontWeight: 600, color: SA.text, textAlign: 'left', overflowWrap: 'anywhere' }} aria-expanded={open === r.company_key} onClick={() => onToggle(r.company_key)}>{r.name}</button>;
  const track = r => <Chip color={TONE[r.track]} style={{ height: 22, fontWeight: 600 }}>{TRACK_SHORT[r.track]}</Chip>;
  if (narrow) return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {rows.map(r => (
        <li key={r.company_key} data-track-row={r.track} style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '10px 0', borderTop: `1px solid ${SA.track}`, fontSize: 13, minWidth: 0 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>{track(r)}{nameBtn(r)}<ApolloPill r={r} /><span style={{ color: SA.soft, ...numStyle }}>score {num(r.score)}</span></div>
          <span style={{ color: SA.muted, ...numStyle }}>{r.size_band === 'unknown' ? 'size unknown' : `${r.size_band} staff`}{r.employees != null ? ` · ${num(r.employees)} employees` : ''} · {num(r.active_weeks)} active {r.active_weeks === 1 ? 'week' : 'weeks'} · last seen {md(r.last_seen)}</span>
          <span style={{ color: SA.muted, ...numStyle }}>{num(r.page_views)} page {r.page_views === 1 ? 'view' : 'views'} · identified people: {num(r.identified)}</span>
          {titlesOf(r).length > 0 && <span style={{ color: SA.soft, overflowWrap: 'anywhere' }}>{titlesOf(r).join(' · ')}</span>}
          <span style={{ color: SA.muted }}>Outreach: {outreachWord(r.touches)}</span>
          {open === r.company_key && <Detail r={r} narrow {...detailProps} />}
        </li>
      ))}
    </ul>
  );
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr>{COLUMNS.map(h => <th key={h} scope="col" style={{ ...labelStyle, textAlign: 'left', padding: '6px 8px', verticalAlign: 'bottom' }}>{h}</th>)}</tr></thead>
        <tbody>
          {rows.map(r => (
            <Fragment key={r.company_key}>
              <tr data-track-row={r.track}>
                <td style={cell}>{track(r)}</td>
                <td style={{ ...cell, maxWidth: 190 }}><span style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>{nameBtn(r)}<ApolloPill r={r} /></span></td>
                <td style={{ ...cell, whiteSpace: 'nowrap', color: r.size_band === 'unknown' ? SA.muted : SA.text }}>{r.size_band}</td>
                <td style={{ ...cell, ...numStyle, color: r.employees == null ? SA.muted : SA.text }}>{r.employees == null ? 'unknown' : num(r.employees)}</td>
                <td style={{ ...cell, ...numStyle }}>{num(r.active_weeks)}</td>
                <td style={{ ...cell, whiteSpace: 'nowrap' }}>{md(r.last_seen)}</td>
                <td style={{ ...cell, ...numStyle }}>{num(r.page_views)}</td>
                <td style={{ ...cell, ...numStyle }}>{num(r.identified)}</td>
                <td style={{ ...cell, color: SA.soft, maxWidth: 200, overflowWrap: 'anywhere' }}>{titlesOf(r).join(' · ') || '—'}</td>
                <td style={{ ...cell, ...numStyle, fontWeight: 600 }}>{num(r.score)}</td>
                <td style={{ ...cell, color: r.touches.count ? SA.text : SA.muted, maxWidth: 150 }}>{outreachWord(r.touches)}</td>
              </tr>
              {open === r.company_key && <tr><td colSpan={COLUMNS.length} style={{ padding: '0 8px', borderTop: `1px solid ${SA.track}` }}><Detail r={r} {...detailProps} /></td></tr>}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function VisitorTracks({ businessId, canEdit, narrow, actions = null }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [shown, setShown] = useState(OPEN_AT_START);
  const [cannotOpen, setCannotOpen] = useState(false);
  const [open, setOpen] = useState(null);
  const [notice, setNotice] = useState(null);
  const [comparing, setComparing] = useState(false);
  const [naming, setNaming] = useState(false);
  const load = useCallback(() => goalsApi.visitTracks(businessId).then(d => { setData(d); setError(''); }).catch(e => setError(e.message)), [businessId]);
  useEffect(() => { load(); }, [load]);
  const compare = async () => {
    setComparing(true); setNotice(null);
    try { const r = await goalsApi.compareWithApollo(businessId); setNotice({ text: compareNotice(r) }); if (r.ran) await load(); } catch (e) { setNotice({ text: e.message }); } finally { setComparing(false); }
  };
  const toggle = t => setShown(s => (s.includes(t) ? s.filter(x => x !== t) : [...s, t]));
  const rowsProps = { narrow, open, onToggle: k => setOpen(o => (o === k ? null : k)), detailProps: { businessId, canEdit, onNotice: setNotice } };
  return (
    <section aria-label="Visiting companies by track" data-visitor-tracks style={{ ...cardStyle, display: 'flex', flexDirection: 'column', gap: 14, padding: narrow ? 16 : 24, minWidth: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 320px', minWidth: 0 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <h3 style={h3Style}>Visiting companies by track</h3>
            {data && <InfoNote text={apolloNote(data.apollo)} label="About Apollo’s tier" compact={narrow} />}
          </div>
          {data && <span style={{ ...subStyle, fontSize: 13 }}>{cos(data.summary.companies)} with a stored tier{data.tiers_as_of ? `, as of ${md(data.tiers_as_of)}` : ''}. The title decides the track; inside a track the order is score, then employees. Page views count since {md(data.page_views_since)}.</span>}
        </div>
        <div data-track-actions className="no-print" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {canEdit && data && <Btn disabled={comparing || !data.apollo.ready} onClick={compare} title={COMPARE_TITLE(data.apollo)}>{comparing ? 'Reading Apollo…' : data.apollo.ready ? 'Compare with Apollo' : `Compare with Apollo: ${offWord(data.apollo)}`}</Btn>}
          {data?.apollo.can_set_names && <Btn aria-expanded={naming} onClick={() => setNaming(v => !v)}>Apollo names</Btn>}
          {data?.apollo.read_on && <a className="ui-btn ui-btn--secondary" href={goalsApi.tracksApolloCsvUrl(businessId)} download title="Every company beside Apollo’s tier: names, tiers, weeks, people counts">Tracks vs Apollo (.csv)</a>}
          {actions}
        </div>
      </div>
      {error && <ErrorNote message={error} />}
      {!data && !error && <span style={subStyle}>Loading tracks…</span>}
      {naming && data?.apollo.can_set_names && <NamesForm businessId={businessId} apollo={data.apollo} onNotice={setNotice} onSaved={load} />}
      {notice && (
        <span role="status" style={{ fontSize: 13, color: SA.soft, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          {notice.text}
          {notice.undo && <button type="button" style={linkBtn} onClick={async () => { const u = notice.undo; setNotice(null); try { await u(); } catch (e) { setNotice({ text: e.message }); } }}>Undo</button>}
        </span>
      )}
      {data && data.groups.map(g => {
        const isOpen = shown.includes(g.track);
        const placed = g.rows.filter(r => !r.cannot_place), cannot = g.rows.filter(r => r.cannot_place);
        return (
          <div key={g.track} data-track-group={g.track} data-track-count={g.rows.length} style={{ display: 'flex', flexDirection: 'column', gap: 8, borderTop: `1px solid ${SA.border}`, paddingTop: 12, minWidth: 0 }}>
            <button type="button" aria-expanded={isOpen} onClick={() => toggle(g.track)} style={groupBtn}>
              <span style={{ fontSize: 14, fontWeight: 600, color: TONE[g.track] }}>{g.word}</span>
              <span style={{ fontSize: 13, color: SA.soft, ...numStyle }}>{groupLine({ ...g, rows: placed }, data.summary)}</span>
              <span style={{ fontSize: 12, color: SA.muted }}>{isOpen ? 'Hide' : 'Show'}</span>
            </button>
            {isOpen && !g.rows.length && <span style={{ ...subStyle, fontSize: 13 }}>No company on this track.</span>}
            {isOpen && placed.length > 0 && <Rows rows={placed} {...rowsProps} />}
            {cannot.length > 0 && (
              <div data-track-cannot-place={cannot.length} style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
                <button type="button" aria-expanded={cannotOpen} onClick={() => setCannotOpen(o => !o)} style={groupBtn}>
                  <span style={{ fontSize: 13, fontWeight: 600, color: SA.soft }}>{CANNOT_PLACE_WORD}</span>
                  <span style={{ fontSize: 13, color: SA.soft, ...numStyle }}>{cos(cannot.length)} · {LIVES_UNKNOWN}</span>
                  <span style={{ fontSize: 12, color: SA.muted }}>{cannotOpen ? 'Hide' : 'Show'}</span>
                </button>
                {!cannotOpen && <span style={{ ...subStyle, fontSize: 12 }}>No headcount or no HQ country on file, so the 20+ staff and US tests cannot be read. Not graded on intent.</span>}
                {cannotOpen && <Rows rows={cannot} {...rowsProps} />}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
