import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { goalsApi, TODOS_CHANGED, OPEN_TASKS } from '../goalsApi';
import { ErrorNote } from '../goalsUi';
import { ConfirmCard } from '../../../scout/ScoutActionCard';
import WriteEmail from '../compose/WriteEmail';
import WorkPanel from './WorkPanel';
import NoteReview from './NoteReview';
import { acceptSummary } from '../../tasks/intakeBody';
import { useShellTodayBadge } from '../../shellReads';
import { dayTitle } from '../todayModel';
import { useTodayActions } from './useTodayActions';
import { TODAY_CSS } from './todayStyles';
import { SOURCE, SOURCE_IDS, scoutRow, todayQuery, bulkDates, dayWords, companyRow, TODAY_WORK, takeWork, isDraftVerb } from './todayRows';
import { Five, CompanyCell, PersonCell, OwnerCell, DueCell, FromCell, Verb, Check, MoreButton, RowMenu, Toast, Icon, CHECK } from './TodayParts';
import { KitPage, K2Seg, K2Tag, Eyebrow, DotGrid, OutlinedBox } from '../../../../ui/kit2';
import Popover from '../../../../ui/overlay/Popover';
import { say } from '../../../../ui/overlay/Toast';
import { readOpenKey, onScoutOpen, openKeyOf, clearUrlParam } from '../../../scout/scoutOpen';

// actions-v2 Stage 2 - Actions is "Today": ONE ranked list (GET goals/today - the server groups and ranks; this
// screen never sorts). A Member's check circle and ⋯ menu go through Scout's plan -> act -> undo (useTodayActions); a
// Viewer gets the same list with no Done, no ⋯ and no verb.
// facade-v1 Stage 2 (specs/design/facade-v1/today/Today · TodayPhone) - Kit v2: the K11 header (eyebrow + tag, the day,
// the count line with "How this is ranked ⓘ", Tasks ▸ n, the one dot grid), the filter group in an outlined box, the
// five as one line, the list as a K16 table with no card. A row's Draft email / Draft reply opens the ONE Write email
// modal (T1); Prep call and Next steps open Scout's work panel under the row; Extract / Review open the Review modal.
// localStorage (per viewer): prospector_today_strip - '0' when This week's five is folded.
const STRIP_KEY = 'prospector_today_strip';
const stored = () => { try { return localStorage.getItem(STRIP_KEY) !== '0'; } catch { return true; } };
const COLS = [42, 30, null, 220, 186, 96, 104, 42, 150, 44];
const openTasks = () => window.dispatchEvent(new CustomEvent(OPEN_TASKS, { detail: { link: null, filter: 'me' } }));

// owner = whose to-dos, held by the header's Me | Team switch (goals-loop-v1 D7): 'me', 'team', or a member's id
// when the workspace owner picks one.
export default function TodayList({ businessId, canEdit, lookup, owner, onOwner: setOwner, compact = false }) {
  const whose = owner === 'me' ? 'Mine' : owner === 'team' ? 'Team' : lookup(owner).first;
  const [chip, setChip] = useState(null);
  const [source, setSource] = useState('');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [allOverdue, setAllOverdue] = useState(false);
  const [restOpen, setRestOpen] = useState(false);
  const [stripOpen, setStripOpen] = useState(stored);
  const [menu, setMenu] = useState(null); // { key, anchor }
  const [work, setWork] = useState(null); // { key, verb, person, state: 'working' | 'ready' | 'failed', data, error }
  const [copied, setCopied] = useState(null); // { text, onDone? } - the line after a copy from the work panel
  const [draft, setDraft] = useState(null); // the Write email modal's target - it keeps its own copy of the row
  // Scout asked for a verb on a row ({ key, verb }), or a link asked to show one ({ key, show }: ?open=todo:<id>, the
  // Tasks fixture's "Open in Today ▸")
  const [wanted, setWanted] = useState(() => { const id = readOpenKey('todo'); return id ? { key: `todo:${id}`, show: true } : takeWork(); });
  const [review, setReview] = useState(null); // { noteId, extractNow } - the Review modal on a stored call note
  const [pop, setPop] = useState(null); // 'rank' | 'source' | 'filters'
  const seq = useRef(0), wseq = useRef(0);
  const rankRef = useRef(null), srcRef = useRef(null), filtRef = useRef(null);
  const shellBadge = useShellTodayBadge(businessId);

  useEffect(() => { const t = setTimeout(() => setQ(search.trim()), 250); return () => clearTimeout(t); }, [search]);
  const load = useCallback(() => {
    const mine = ++seq.current;
    return goalsApi.today(businessId, todayQuery({ owner, chip, source, q }))
      .then(d => { if (mine === seq.current) { setData({ ...d, shown_for: owner }); setError(''); } })
      .catch(e => { if (mine === seq.current) setError(e.message); });
  }, [businessId, owner, chip, source, q]);
  useEffect(() => { load(); }, [load]);
  // company-plan-v1 Q6: the plan's lines a to-do can count toward (none = no menu item).
  const [planLines, setPlanLines] = useState([]);
  useEffect(() => { let on = true; goalsApi.planLines(businessId).then(l => on && setPlanLines(l || [])).catch(() => {}); return () => { on = false; }; }, [businessId]);
  useEffect(() => { window.addEventListener(TODOS_CHANGED, load); return () => window.removeEventListener(TODOS_CHANGED, load); }, [load]);
  const actions = useTodayActions({ businessId, onChanged: load });
  const closeMenu = useCallback(() => setMenu(null), []);

  const startWork = useCallback(async (row, { verb = row.verb, tone = null } = {}) => {
    const mine = ++wseq.current;
    setWork(w => ({ key: row.key, verb, state: 'working', data: w?.key === row.key && w.data?.prompt_pack ? { prompt_pack: w.data.prompt_pack, grounds: w.data.grounds } : null, error: '' }));
    let d;
    try { d = await goalsApi.todayWork(businessId, row.key, { verb, ...(tone ? { tone } : {}) }); }
    catch (e) { d = { failed: { status: 0, error: e.message } }; }
    if (mine !== wseq.current) return;
    setWork(w => (w ? { ...w, verb: d.verb || verb, state: d.failed ? 'failed' : 'ready', data: d, error: d.failed?.error || '' } : w));
  }, [businessId]);
  const closeWork = useCallback(() => {
    wseq.current++;
    setWork(w => { if (w) setTimeout(() => document.querySelector(`[data-today-row="${w.key}"] [data-today-verb]`)?.focus(), 0); return null; });
  }, []);
  // Done on a lever's virtual row makes the to-do already done (one act, its own route); every other Done is Scout's verb.
  const leverDone = useCallback(async row => {
    try {
      const r = await goalsApi.leverDone(businessId, row.key);
      say({ text: r.done, undo: async () => { await goalsApi.undoTodoEvent(businessId, r.event_id); window.dispatchEvent(new Event(TODOS_CHANGED)); } });
      window.dispatchEvent(new Event(TODOS_CHANGED));
    } catch (e) { setCopied({ text: e.message }); load(); }
  }, [businessId, load]);
  const done = useCallback(row => { setMenu(null); setCopied(null); if (row.kind === 'lever') { leverDone(row); return; } actions.run({ verb: 'task_done', rows: [scoutRow(row)], args: {}, instant: true, say: {} }); }, [actions, leverDone]);
  // The verb on a row: a draft opens the Write email modal, a call note the Review modal, the rest the work panel.
  const openVerb = useCallback((row, verb = row.verb) => {
    if (row.kind === 'review') { setReview({ noteId: row.note_id, extractNow: row.verb === 'extract' }); return; }
    if (isDraftVerb(verb)) {
      if (work) closeWork();
      setDraft({ kind: 'today', key: row.key, verb, title: row.text, company: row.company?.name || null, onDone: canEdit && row.kind === 'todo' ? () => done(row) : null });
      return;
    }
    if (work?.key === row.key && work.verb === verb) closeWork(); else startWork(row, { verb });
  }, [work, closeWork, startWork, canEdit, done]);
  useEffect(() => { const h = e => { takeWork(); setWanted(e.detail); }; window.addEventListener(TODAY_WORK, h); return () => window.removeEventListener(TODAY_WORK, h); }, []);
  useEffect(() => onScoutOpen(p => { const id = openKeyOf('todo', p.open); if (id) setWanted({ key: `todo:${id}`, show: true }); }), []);
  // a row that left the list (done, dropped, re-ranked away) takes its work panel with it - never the Write email modal
  useEffect(() => { if (work && data && !data.groups.some(g => g.rows.some(r => r.key === work.key))) { wseq.current++; setWork(null); } }, [work, data]);
  useEffect(() => {
    if (!wanted || !data || data.shown_for !== owner) return;
    const row = data.groups.flatMap(g => g.rows).find(r => r.key === wanted.key);
    if (row) {
      setWanted(null); if (row.folded) setAllOverdue(true); if (row.group === 'rest') setRestOpen(true);
      if (!wanted.show) { openVerb(row, wanted.verb || row.verb); return; }
      clearUrlParam('open');
      setTimeout(() => { const el = document.querySelector(`[data-today-row="${row.key}"]`); el?.scrollIntoView({ block: 'center' }); el?.querySelector('button, a')?.focus(); }, 0);
    }
    else if (owner === 'me') setOwner('team');
    else { setWanted(null); if (wanted.show) clearUrlParam('open'); setCopied({ text: 'That to-do is not on the list any more.' }); }
  }, [wanted, data, owner, openVerb]);

  if (!data) return <div className="td"><style>{TODAY_CSS}</style>{error ? <ErrorNote message={error} /> : <p className="td-note" role="status">Loading today…</p>}</div>;

  const { groups, counts, today } = data;
  const members = data.members || [];
  const rows = groups.flatMap(g => g.rows);
  const badge = shellBadge ?? data.badge ?? 0;
  const run = a => { setCopied(null); return actions.run(a); };
  const pick = (row, p, instant = true) => { setMenu(null); run({ verb: p.verb, rows: [scoutRow(row)], args: p.args, instant, say: p.say }); };
  const canFive = canEdit && !!data.five.can_add;
  const workRow = work ? rows.find(r => r.key === work.key) || null : null;
  const copyOut = async (text, what) => {
    try { await navigator.clipboard.writeText(text); } catch { setCopied({ text: 'Not copied: the browser blocked the clipboard.' }); return false; }
    actions.dismiss();
    const row = workRow;
    setCopied(what === 'Prompt' ? { text: `Prompt copied · ${text.length.toLocaleString('en-US')} characters.` } : { text: `${what} copied. Mark it done when it’s sent.`, onDone: canEdit && row?.kind === 'todo' ? () => { setCopied(null); done(row); } : null });
    return true;
  };
  const addTodo = (row, words) => run({ verb: 'add_task', text: `add a task to ${words}`, rows: [companyRow(row.company)].filter(Boolean) });
  const stale = groups.find(g => g.id === 'rest').rows.filter(r => r.stale);
  const toggleStrip = () => setStripOpen(o => { try { localStorage.setItem(STRIP_KEY, o ? '0' : '1'); } catch { /* private mode */ } return !o; });
  const filtered = !!(chip || source || q);
  const clear = () => { setChip(null); setSource(''); setSearch(''); };
  const undated = rows.filter(r => r.kind === 'todo' && !r.due);
  const dateAll = date => run({ verb: 'task_due', rows: undated.slice(0, 25).map(scoutRow), args: { date }, say: { date } });
  const ranked = groups.filter(g => g.id !== 'rest').reduce((n, g) => n + g.n, 0);
  const openMenu = (row, e) => { const anchor = e.currentTarget; setMenu(m => (m?.key === row.key ? null : { key: row.key, anchor })); };
  const setDate = (row, e) => setMenu({ key: row.key, anchor: e.currentTarget, sub: 'due' });
  const menuRow = menu ? rows.find(r => r.key === menu.key) : null;
  const visible = g => g.rows.filter(r => !(g.id === 'due' && r.folded && !allOverdue && g.fold));
  const groupOpen = g => g.id !== 'rest' || restOpen || filtered;
  const editable = row => canEdit && (row.kind === 'todo' || row.kind === 'reply');
  const toggleChip = id => setChip(c => (c === id ? null : id));
  const closePop = () => setPop(null);

  const chipBtn = (id, label, n, bad = false) => (
    <button key={id} type="button" className="k2-btn td-f" aria-pressed={chip === id} onClick={() => toggleChip(id)} data-today-chip={id}>{label} <b className={`td-num${bad && n ? ' td-gap' : ''}`}>{n}</b></button>
  );
  const mineN = owner === 'me' ? counts.mine : '·';
  const sourceBtn = (
    <button ref={srcRef} type="button" className="k2-btn td-f" aria-haspopup="listbox" aria-expanded={pop === 'source'} onClick={() => setPop(p => (p === 'source' ? null : 'source'))} data-today-source>
      Source: {source ? SOURCE[source][0] : 'All'} ▾
    </button>
  );
  const searchBox = <input className="td-search" type="search" aria-label="Search to-dos" placeholder="Search to-dos" value={search} onChange={e => setSearch(e.target.value)} />;
  const sourceList = (
    <div role="listbox" aria-label="Source" style={{ display: 'flex', flexDirection: 'column' }}>
      {[['', 'All'], ...SOURCE_IDS.map(id => [id, SOURCE[id][0]])].map(([id, label]) => (
        <button key={id || 'all'} type="button" role="option" aria-selected={source === id} className="td-mi" onClick={() => { setSource(id); if (pop === 'source') closePop(); }} data-today-source-pick={id || 'all'}>{label}{source === id && <em>now</em>}</button>
      ))}
    </div>
  );
  const bar = compact ? (
    <div className="td-bar" role="group" aria-label="Filter the list">
      <button type="button" className="k2-btn td-f" aria-pressed={owner === 'me'} onClick={() => setOwner(owner === 'me' ? 'team' : 'me')} data-today-chip={owner}>{whose} <b className="td-num">{owner === 'team' ? counts.team : counts.shown}</b></button>
      {chipBtn('overdue', 'Overdue', counts.overdue, true)}
      <button ref={filtRef} type="button" className="k2-btn td-f" aria-haspopup="dialog" aria-expanded={pop === 'filters'} onClick={() => setPop('filters')} data-today-filters>Filters ▾</button>
      <button type="button" className="k2-btn td-f" onClick={openTasks} data-today-tasks>Tasks ▸</button>
    </div>
  ) : (
    <OutlinedBox label="Filter the list" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', flexWrap: 'wrap', overflow: 'visible' }}>
      <K2Seg label="Whose to-dos" items={[['me', <>Mine <b className="td-num td-segn">{mineN}</b></>], ['team', <>Team <b className="td-num td-segn">{counts.team}</b></>]]} value={owner} onChange={setOwner} />
      <span className="td-sep" aria-hidden="true" />
      {chipBtn('overdue', 'Overdue', counts.overdue, true)}
      {chipBtn('undated', 'Undated', counts.undated)}
      {chipBtn('snoozed', 'Snoozed', counts.snoozed)}
      <span className="td-sep" aria-hidden="true" />
      {sourceBtn}
      <span style={{ flex: 1 }} />
      {searchBox}
    </OutlinedBox>
  );
  const head = (
    <div className="td-head" data-today-head>
      {!compact && <DotGrid style={{ top: -18, right: 0, width: 240, height: 110 }} />}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, position: 'relative', minWidth: 0 }}>
        <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Eyebrow color="var(--sh-ink, #EE6FA8)">Today</Eyebrow><K2Tag data-today-whose>{whose}</K2Tag></span>
        <h1 className="td-h1">{dayTitle(today, compact)}</h1>
        <span className="k2-mono td-num" data-today-count>
          {compact ? <>{counts.shown} of {counts.team} open · ranked for you</> : <>Showing {counts.shown} of {counts.team} open · ranked for you, not sortable · </>}
          <button ref={rankRef} type="button" className="ov-link" style={{ fontFamily: 'Geist, ui-sans-serif, system-ui, sans-serif', marginLeft: compact ? 6 : 0 }} aria-expanded={pop === 'rank'} aria-label={compact ? 'How this is ranked' : undefined} onClick={() => setPop(p => (p === 'rank' ? null : 'rank'))} data-today-rank>{compact ? 'ⓘ' : 'How this is ranked ⓘ'}</button>
        </span>
      </div>
      {!compact && <button type="button" className="k2-btn" style={{ height: 34, position: 'relative' }} onClick={openTasks} data-today-tasks>Tasks ▸ <span className="k2-mono td-num" style={{ color: 'var(--td-text)' }}>{badge}</span></button>}
    </div>
  );
  const foldLine = g => (g.id === 'due' && g.fold && !allOverdue
    ? <button type="button" className="td-link td-fold" onClick={() => setAllOverdue(true)} data-today-fold>Show all <span className="td-num">{g.fold.overdue}</span> overdue · oldest is <span className="td-num">{g.fold.oldest_days}</span> d late</button>
    : null);
  const empty = !rows.length
    ? <div className="td-card td-empty" data-today-empty="none"><b>{filtered ? 'No to-dos match.' : 'Nothing on the list.'}</b>{filtered && <button type="button" className="k2-btn" onClick={clear}>Clear filters</button>}</div>
    : !ranked && !filtered
      ? <div className="td-card td-empty" data-today-empty="ranked"><b>Nothing due, nothing ranked.</b><span className="td-note">You have <span className="td-num">{undated.length}</span> undated to-do{undated.length === 1 ? '' : 's'} in Everything else.</span></div>
      : null;
  const dateCard = canEdit && chip === 'undated' && undated.length > 0 && actions.state?.kind !== 'card' && (
    <div className="td-card td-confirm" data-today-datecard style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <span className="td-gen">Scout</span><span>Set a date on {Math.min(undated.length, 25)} of these{undated.length > 25 ? ` (${undated.length} undated - 25 at a time)` : ''}:</span>
      {bulkDates(today).map(d => <button key={d} type="button" className="k2-btn" onClick={() => dateAll(d)}>{dayWords(d)}</button>)}
      <input type="date" className="td-date" aria-label="Pick a date" style={{ margin: 0 }} onChange={e => e.target.value && dateAll(e.target.value)} />
    </div>
  );
  const cardUp = actions.state?.kind === 'card';
  const card = cardUp && (
    <div className="td-card td-confirm" data-today-card><ConfirmCard card={actions.state.card} onConfirm={actions.confirm} onCancel={actions.dismiss} /><p className="td-note" style={{ margin: '8px 0 0' }}>One batch. Undo puts every row back.</p></div>
  );

  const num = row => (allOverdue ? row.rank_open : row.rank ?? row.rank_open);
  const dropLine = canEdit && stale.length > 0 && (
    <span data-today-stale><span className="td-num">{stale.length}</span> here {stale.length === 1 ? 'has' : 'have'} not been touched in 30 days or more · <button type="button" className="td-link" onClick={() => run({ verb: 'task_drop', rows: stale.slice(0, 25).map(scoutRow) })} data-today-bulkdrop>Drop {stale.length > 25 ? 'the first 25' : stale.length === 1 ? 'it' : `all ${stale.length}`} with Scout</button></span>
  );
  const tail = g => (g.id === 'rest' ? dropLine : foldLine(g));
  const panel = workRow && (
    <WorkPanel work={work} row={workRow} canEdit={canEdit} phone={compact} notice={card || null}
      onClose={closeWork} onRetry={o => startWork(workRow, { verb: work.verb, ...o })} onCopy={copyOut}
      onFull={() => goalsApi.copyBundle(businessId, workRow.company.type, workRow.company.id, { person: workRow.person?.key || null, full: true })}
      onDone={() => done(workRow)} onFinish={() => pick(workRow, { verb: 'task_finish', args: {}, say: {} })} onAddReply={() => pick(workRow, { verb: 'reply_todos', args: {}, say: {} })}
      onAddTodo={words => addTodo(workRow, words)} />
  );
  const table = (
    <table className="td-t" data-today-table>
      <colgroup>{COLS.filter((_, i) => canEdit || ![1, 8, 9].includes(i)).map((w, i) => <col key={i} style={w ? { width: w } : undefined} />)}</colgroup>
      <thead><tr>
        <th scope="col">#</th>
        {canEdit && <th><span className="ui-sr-only k2-sr">Done</span></th>}
        {['Task', 'Company', 'Person', 'Owner', 'Due', 'From'].map(h => <th key={h} scope="col">{h}</th>)}
        {canEdit && <th scope="col">Scout can</th>}
        {canEdit && <th><span className="k2-sr">More</span></th>}
      </tr></thead>
      <tbody>
        {groups.filter(g => g.n > 0 || g.id !== 'visited').map(g => (
          <GroupRows key={g.id} g={g} span={canEdit ? 10 : 7} open={groupOpen(g)} onToggle={g.id === 'rest' ? () => setRestOpen(o => !o) : null} fold={tail(g)}>
            {groupOpen(g) && visible(g).map(row => (<Fragment key={row.key}>
              <tr data-today-row={row.key} data-kind={row.kind} className={work?.key === row.key ? 'td-on' : undefined}>
                <td className="td-rk td-num">{num(row)}</td>
                {canEdit && <td style={{ padding: '0 4px' }}>{(row.kind === 'todo' || row.kind === 'lever') && <Check row={row} onDone={() => done(row)} />}</td>}
                {/* a call to review has no company or person of its own: its line takes their room */}
                <td title={row.text} colSpan={row.kind === 'review' ? 3 : 1}><span className="td-task">{row.text}</span>{row.why && <span className="td-note" style={{ display: 'block' }} data-today-why>{row.why}</span>}</td>
                {row.kind !== 'review' && <td><CompanyCell company={row.company} /></td>}
                {row.kind !== 'review' && <td><PersonCell person={row.person} /></td>}
                <td><OwnerCell row={row} lookup={lookup} /></td>
                <td><DueCell row={row} today={today} canEdit={canEdit && row.kind !== 'lever'} onSetDate={e => setDate(row, e)} /></td>
                <td><FromCell source={row.source} /></td>
                {canEdit && <td style={{ padding: '0 4px 0 0' }}>{row.kind !== 'lever' && <Verb row={row} open={work?.key === row.key} onClick={() => openVerb(row)} />}</td>}
                {canEdit && <td style={{ padding: '0 8px' }}>{editable(row) && <MoreButton row={row} open={menu?.key === row.key} onClick={e => openMenu(row, e)} />}</td>}
              </tr>
              {work?.key === row.key && <tr data-today-work={row.key}><td colSpan={10} className="td-wk">{panel}</td></tr>}
            </Fragment>))}
          </GroupRows>
        ))}
      </tbody>
    </table>
  );
  const phone = groups.filter(g => g.n > 0).map(g => (
    <section key={g.id} aria-label={g.label} data-today-group={g.id} style={{ display: 'flex', flexDirection: 'column' }}>
      <h2 className="td-gh">
        {g.id === 'rest' ? <button type="button" className="td-link" aria-expanded={groupOpen(g)} onClick={() => setRestOpen(o => !o)} style={{ color: 'inherit' }}>{groupOpen(g) ? '▾' : '▸'} {g.label}</button> : g.label} <span className="k2-mono td-num">{g.n}</span>
      </h2>
      <hr className="k2-fade" aria-hidden="true" />
      {groupOpen(g) && visible(g).map(row => (
        <article key={row.key} className="td-pcard" data-today-row={row.key} data-kind={row.kind}>
          <div style={{ display: 'flex', gap: 10 }}><span className="k2-mono td-num" style={{ marginTop: 2 }}>{num(row)}</span><div className="td-task">{row.text}{row.why && <span className="td-note" style={{ display: 'block' }} data-today-why>{row.why}</span>}</div></div>
          <div className="td-pline"><span className="co">{row.company ? <CompanyCell company={row.company} /> : <span className="td-dash">—</span>}</span>{row.person && <span><PersonCell person={row.person} /></span>}<OwnerCell row={row} lookup={lookup} /><DueCell row={row} today={today} canEdit={canEdit && row.kind !== 'lever'} onSetDate={e => setDate(row, e)} /></div>
          {canEdit && (
            <div className="td-pact">
              {row.kind !== 'lever' && <Verb row={row} open={work?.key === row.key} onClick={() => openVerb(row)} />}
              {(row.kind === 'todo' || row.kind === 'lever') && <button type="button" className="k2-btn td-dn" onClick={() => done(row)} aria-label={`Done: ${row.text}`} data-today-done><Icon d={CHECK} />Done</button>}
              {editable(row) && <MoreButton row={row} open={menu?.key === row.key} onClick={e => openMenu(row, e)} />}
            </div>
          )}
        </article>
      ))}
      {groupOpen(g) && tail(g)}
    </section>
  ));

  return (
    <KitPage style={{ minWidth: 0 }}>
      <div className={`td${compact ? ' td-ph' : ''}`} data-today={owner} data-today-viewer={canEdit ? undefined : ''}>
        <style>{TODAY_CSS}</style>
        {head}
        {error && <ErrorNote message={error} />}
        {bar}
        <Five strip={data.strip} five={data.five} open={stripOpen} onToggle={toggleStrip} onRemove={canFive ? s => run({ verb: 'five_remove', rows: [{ entity: 'todos', id: s.todo_id, title: s.text }], instant: true }) : null} />
        {dateCard}
        {!workRow && card}
        {empty}
        {rows.length > 0 && (compact ? phone : table)}
        {menuRow && <RowMenu key={`${menu.key}:${menu.sub || ''}`} row={menuRow} anchor={menu.anchor} today={today} members={members} initial={menu.sub} canFive={canFive} lines={canEdit ? planLines : []} onPick={p => pick(menuRow, p)} onClose={closeMenu} />}
        {compact && panel}
        {pop === 'rank' && <Popover anchorRef={rankRef} label="How this is ranked" compact={compact} width={380} onClose={closePop}><div style={{ padding: '6px 8px', fontSize: 13, lineHeight: 1.5 }} data-today-rule><span className="k2-eb">How this is ranked</span><p style={{ margin: '6px 0 0' }}>{data.rule}</p></div></Popover>}
        {pop === 'source' && <Popover anchorRef={srcRef} label="Source" role="dialog" width={220} roving="[role=option]" onClose={closePop}>{sourceList}</Popover>}
        {pop === 'filters' && (
          <Popover anchorRef={filtRef} label="Filters" compact width={360} onClose={closePop}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} data-today-filter-sheet>
              <K2Seg label="Whose to-dos" items={[['me', <>Mine <b className="td-num td-segn">{mineN}</b></>], ['team', <>Team <b className="td-num td-segn">{counts.team}</b></>]]} value={owner} onChange={setOwner} />
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{chipBtn('undated', 'Undated', counts.undated)}{chipBtn('snoozed', 'Snoozed', counts.snoozed)}</div>
              {searchBox}
              <span className="k2-eb">Source</span>
              {sourceList}
            </div>
          </Popover>
        )}
        {review && canEdit && <NoteReview businessId={businessId} noteId={review.noteId} extractNow={review.extractNow} compact={compact} onClose={() => setReview(null)}
          onAccepted={(n, note, out) => { setReview(null); setCopied({ text: `From ${note.title ? `“${note.title}”` : 'the notes'}: ${acceptSummary(n, out)}` }); load(); }} />}
        {draft && <WriteEmail businessId={businessId} target={draft} compact={compact} onClose={() => setDraft(null)} />}
        <Toast state={actions.state} copied={copied} onUndo={actions.undo} onClose={actions.dismiss} onCopiedClose={() => setCopied(null)} />
      </div>
    </KitPage>
  );
}

function GroupRows({ g, span, open, onToggle, fold, children }) {
  return (
    <>
      <tr className="td-g" data-today-group={g.id}>
        <td colSpan={span}>
          {onToggle ? <button type="button" className="td-link" aria-expanded={open} onClick={onToggle} style={{ color: 'inherit', fontWeight: 600 }}>{open ? '▾' : '▸'} {g.label}</button> : g.label}
          <span className="c td-num">{g.n}</span><span className="c">{g.note}{g.collapsed && !open ? ' · collapsed' : ''}</span>
        </td>
      </tr>
      {children}
      {open && fold && <tr className="td-more"><td colSpan={span}>{fold}</td></tr>}
    </>
  );
}
