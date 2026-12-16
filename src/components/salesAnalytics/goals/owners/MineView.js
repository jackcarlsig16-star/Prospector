import { useState, useEffect, useCallback, useRef } from 'react';
import { KIT2 } from '../../../../ui/tokens';
import { KitPage, K2Button, K2Pill, FadedLine, Eyebrow } from '../../../../ui/kit2';
import Modal from '../../../../ui/overlay/Modal';
import Popover from '../../../../ui/overlay/Popover';
import { say } from '../../../../ui/overlay/Toast';
import { goalsApi, TODOS_CHANGED, OPEN_PIPELINE_RECORD } from '../goalsApi';
import { PageHead, Section, MemberDot, num } from './ownersUi';
import { writeStageFocus } from '../../salesNav';

// owners-and-verticals-v1 V3 - the hub (boards Mine.dc.html + MinePhone.dc.html, O19-O30; rulings Q5, Q6): one member's
// verticals and responsibilities, their week, their campaigns by family, what is suggested next for them, their queue,
// the companies visiting in their verticals, their pipeline and their hygiene - ONE read (goals/mine), each panel a
// list another page already shows, narrowed to them. A member sees their own hub; the workspace owner gets a member
// switch. The header is the page's one filled card (K4); the rest is faded lines and hairline rows. Content
// (Stage 3: rules C1 + C2, between Next and Hygiene) is rules over stored rows. No AI runs here: "Draft a brief" copies
// a text pack.
const VERDICT_INK = { scale: KIT2.good, stop_or_rewrite: '#FF7878' };
const LISTS = [['queue', 'Today’s queue'], ['campaigns', 'Campaigns'], ['next', 'Next'], ['content', 'Content'], ['visiting', 'Visiting companies'], ['pipeline', 'Pipeline'], ['hygiene', 'Hygiene']];
const role = r => (r === 'lead' ? 'Lead' : 'Support');
const figures = r => [r.page_views == null ? 'page views —' : `${num(r.page_views)} page ${r.page_views === 1 ? 'view' : 'views'}`, `identified people: ${num(r.identified)}`, r.active_weeks ? `active ${num(r.active_weeks)} ${r.active_weeks === 1 ? 'week' : 'weeks'}` : null].filter(Boolean).join(' · ');
const none = text => <div className="ov-tr ov-mono" style={{ gridTemplateColumns: '1fr', borderTop: 0 }}>{text}</div>;
const top = i => (i ? null : { borderTop: 0 });

function Hygiene({ rows }) {
  const [opened, setOpened] = useState(null);
  return rows.map((h, i) => (
    <div key={h.id} data-hygiene={h.id}>
      <div className="ov-tr" style={{ gridTemplateColumns: '1fr auto auto', ...top(i) }}>
        <span>{h.label}{h.note && <span className="ov-mono"> · {h.note}</span>}</span>
        <b className={h.n ? 'ov-gap' : undefined} style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600, color: h.n ? undefined : KIT2.muted }}>{num(h.n)}</b>
        <button type="button" className="ov-link" disabled={!h.rows.length} aria-expanded={opened === h.id} aria-label={`${opened === h.id ? 'Close' : 'Open'} the list: ${h.label}`} onClick={() => setOpened(o => (o === h.id ? null : h.id))}>{opened === h.id ? 'Close ▾' : 'Open ▸'}</button>
      </div>
      {opened === h.id && <ul className="ov-sublist">{h.rows.map((r, j) => <li key={`${r.name}:${j}`}><span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{r.name}{r.note && <span className="ov-mono"> · {r.note}</span>}</span></li>)}{h.more > 0 && <li className="ov-mono">and {num(h.more)} more</li>}</ul>}
    </div>
  ));
}

export default function MineView({ businessId, lookup, canEdit, compact = false, onNav }) {
  const [member, setMember] = useState(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [switching, setSwitching] = useState(false);
  const [sheet, setSheet] = useState(null);
  const [busy, setBusy] = useState(null);
  const switchRef = useRef(null);
  const load = useCallback(() => goalsApi.mine(businessId, member).then(d => { setData(d); setError(''); }).catch(e => { setError(e.message); setData(null); }), [businessId, member]);
  useEffect(() => { load(); }, [load]);

  if (!data) return error ? <p role="alert" style={{ color: KIT2.bad }}>The hub: {error}</p> : <p className="ov-mono" style={{ padding: 8 }}>Reading the hub…</p>;
  const pickMember = (
    <>
      <K2Button ref={switchRef} aria-haspopup="listbox" aria-expanded={switching} aria-label={`Whose hub: ${data.member?.name || 'pick a member'}`} style={compact ? { height: 44 } : undefined} onClick={() => setSwitching(o => !o)} data-mine-switch>
        {data.member ? <MemberDot color={lookup(data.member.user_id).color} name={data.member.name} /> : 'Pick a member'} <span aria-hidden="true">▾</span>
      </K2Button>
      {switching && (
        <Popover anchorRef={switchRef} role="listbox" label="Whose hub" roving="[role=option]" align="end" width={220} compact={compact} onClose={() => setSwitching(false)}>
          {data.members.map(m => <button key={m.user_id} type="button" role="option" aria-selected={m.user_id === data.member?.user_id} className="ov-mi" onClick={() => { setSwitching(false); setMember(m.user_id); }}><MemberDot color={lookup(m.user_id).color} name={m.name} /></button>)}
        </Popover>
      )}
    </>
  );
  if (!data.member) return <KitPage><section className="ov-page" data-mine="none"><PageHead crumb="Home › Mine" title="Mine" compact={compact} sub="You are not a member of this workspace, so there is no hub of your own. Pick a member to open theirs.">{pickMember}</PageHead></section></KitPage>;

  const name = data.member.name, own = !data.viewing_as_owner;
  const openCompany = c => window.dispatchEvent(new CustomEvent(OPEN_PIPELINE_RECORD, { detail: { key: `${c.type}-${c.id}` } }));
  const copy = async r => { try { await navigator.clipboard.writeText(r.brief); say({ text: 'Brief copied. Paste it into Claude.' }); } catch { say({ text: 'The browser blocked the copy.', tone: 'bad' }); } };
  const plan = async r => {
    setBusy(r.suggestion);
    try { const d = await goalsApi.planRecommendation(businessId, { rule: r.rule, vertical: r.vertical, campaign_id: r.campaign_id }); window.dispatchEvent(new Event(TODOS_CHANGED)); say({ text: `Added to Today: “${d.todo.text}”${d.serves ? `, counting toward ${d.serves.name}` : ''}.` }); }
    catch (e) { say({ text: e.message, tone: 'bad' }); } finally { setBusy(null); }
  };
  const chips = (list, words) => (list.length
    ? <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>{list.map(x => (data.can_switch
      ? <button key={x.key} type="button" className={`ov-chip ov-chip--plain${x.role === 'support' ? ' ov-chip--sup' : ''}`} aria-label={`${x.label}, ${x.role}. Open Settings › Owners`} onClick={() => onNav('settings', 'owners')}>{x.label}<span className="ov-chiptag">{role(x.role)}</span></button>
      : <span key={x.key} className={`ov-chip ov-chip--plain${x.role === 'support' ? ' ov-chip--sup' : ''}`}>{x.label}<span className="ov-chiptag">{role(x.role)}</span></span>))}</div>
    : <span className="ov-mono">{words}</span>);
  const stat = (label, value, note) => <div className="ov-stat"><Eyebrow style={{ fontSize: 10 }}>{label}</Eyebrow><b>{value}</b><span className="ov-mono">{note}</span></div>;
  const h = data.header;

  const panels = {
    campaigns: {
      title: 'Campaigns', scope: `by family · versions side by side · ${data.campaigns.measure}`, count: data.campaigns.total, line: data.campaigns.rows[0] ? [data.campaigns.rows[0].family || data.campaigns.rows[0].name, data.campaigns.rows[0].verdict_word].join(' · ') : 'none yet',
      body: <>
        {!data.campaigns.rows.length && !data.campaigns.outlook && none(`No campaign has ${name} as its owner yet.`)}
        {data.campaigns.rows.map((c, i) => { const [a, b] = c.versions.length > 1 ? c.versions.slice(-2) : [c.versions[0], null]; const v = x => (x.version ? `v${x.version} · ` : '');
          return (
            <div key={c.key} className="ov-tr" data-mine-campaign={c.key} style={{ gridTemplateColumns: compact ? '1fr auto' : 'minmax(0,1.4fr) minmax(0,120px) minmax(0,110px) auto', ...top(i) }}>
              <span className="ov-clip"><b style={{ fontWeight: 600 }}>{c.family || c.name}</b> <span className="ov-mono">{[c.vertical_word, c.engine_word?.toLowerCase(), c.family ? null : c.code || 'no code'].filter(Boolean).join(' · ')}</span></span>
              {!compact && <span className="ov-mono ov-clip">{v(a)}{a.measure}</span>}
              {!compact && (b ? <span className="ov-mono ov-clip" style={{ color: KIT2.text }}>{v(b)}{b.measure}</span> : <span className="ov-mono">—</span>)}
              <K2Pill color={VERDICT_INK[c.verdict] || KIT2.body}>{c.verdict_word}</K2Pill>
            </div>
          ); })}
        {data.campaigns.outlook && (
          <div className="ov-tr" data-mine-outlook style={{ gridTemplateColumns: compact ? '1fr auto' : 'minmax(0,1.4fr) minmax(0,120px) minmax(0,110px) auto', ...top(data.campaigns.rows.length) }}>
            <span style={{ color: KIT2.muted }}>{data.campaigns.outlook.name} <span className="ov-mono">touches in no campaign</span></span>
            {!compact && <span className="ov-mono">{num(data.campaigns.outlook.companies)} {data.campaigns.outlook.companies === 1 ? 'company' : 'companies'}</span>}{!compact && <span />}
            <button type="button" className="ov-link" onClick={() => onNav('pipeline', 'campaigns')}>Open ▸</button>
          </div>
        )}
      </>,
    },
    next: {
      title: `Next for ${name}`, scope: `the suggestions, filtered to ${own ? 'your' : 'their'} verticals`, count: data.next.length, line: data.next[0]?.suggestion || 'no rule fires',
      body: data.next.length ? data.next.map((r, i) => (
        <div key={`${r.rule}:${r.vertical}:${r.campaign_id}`} className="ov-tr" data-mine-next={r.rule} style={{ gridTemplateColumns: compact ? '1fr' : '1fr auto auto', padding: '8px 0', ...top(i) }}>
          <span style={{ minWidth: 0 }}>{r.suggestion}<div className="ov-mono" style={{ lineHeight: 1.5, whiteSpace: 'normal' }}>why: {r.why}</div></span>
          {canEdit && r.plannable ? <button type="button" className="ov-link" disabled={busy === r.suggestion} aria-label={`Plan it: ${r.suggestion}`} onClick={() => plan(r)}>{busy === r.suggestion ? 'Planning…' : 'Plan it ▸'}</button> : !compact && <span />}
          <button type="button" className="ov-link" aria-label={`Draft a brief: ${r.suggestion}`} onClick={() => copy(r)}>Draft a brief ▸</button>
        </div>
      )) : none(data.verticals.length || data.responsibilities.length ? 'No rule fires on today’s rows for these verticals.' : `${name} leads or supports no vertical yet, so nothing is suggested.`),
    },
    hygiene: { title: 'Hygiene', scope: own ? 'your rows only' : `${name}’s rows only`, count: data.hygiene.reduce((s, x) => s + x.n, 0), line: `${num(data.hygiene.find(x => x.id === 'no_code')?.n)} sequences with no code`, body: <Hygiene rows={data.hygiene} /> },
    queue: {
      title: 'Today’s queue', scope: `Today’s rows in ${own ? 'your' : 'their'} verticals`, count: data.queue.n, line: `${num(data.queue.flagged)} flagged: another owner, or ${num(data.rules.people_per_week)} people this week`,
      body: <>
        {data.queue.rows.length ? data.queue.rows.map((r, i) => (
          <div key={r.key} className="ov-tr" data-mine-queue={r.key} style={{ gridTemplateColumns: '1fr auto', padding: '6px 0', ...top(i) }}>
            <span style={{ minWidth: 0 }}><b style={{ fontWeight: 600 }}>{r.company.name}</b> <span className="ov-mono">{r.vertical_word} · {r.kind_word}</span>{r.text && <div className="ov-mono ov-clip">{r.text}</div>}{r.flags.length > 0 && <div className="ov-gap" style={{ fontSize: 12.5 }}>{r.flags.join(' · ')}</div>}</span>
            <button type="button" className="ov-link" aria-label={`Open ${r.company.name}`} onClick={() => openCompany(r.company)}>Open ▸</button>
          </div>
        )) : none(data.verticals.length ? 'Nothing on Today stands in these verticals.' : 'No vertical yet, so no queue.')}
        {data.queue.n > data.queue.rows.length && <div className="ov-tr" style={{ gridTemplateColumns: '1fr auto' }}><span className="ov-mono">and {num(data.queue.n - data.queue.rows.length)} more</span><button type="button" className="ov-link" onClick={() => onNav('actions', null)}>Open Today ▸</button></div>}
      </>,
    },
    content: {
      title: `Content for ${name}`, scope: 'rules over stored rows · no model', count: data.content.length, line: data.content[0]?.suggestion || 'no rule fires',
      body: data.content.length ? data.content.map((r, i) => (
        <div key={r.key} className="ov-tr" data-mine-content={r.rule} style={{ gridTemplateColumns: compact ? '1fr' : '1fr auto auto', padding: '8px 0', ...top(i) }}>
          <span style={{ minWidth: 0 }}>{r.suggestion}<div className="ov-mono" style={{ lineHeight: 1.5, whiteSpace: 'normal' }}>why: {r.why}</div></span>
          <button type="button" className="ov-link" aria-label={`Draft a brief: ${r.suggestion}`} onClick={() => copy(r)}>Draft a brief ▸</button>
          <button type="button" className="ov-link" aria-label={`Open the company context: ${r.vertical_word || 'All'}`} onClick={() => onNav('settings', 'company-context')}>Open context ▸</button>
        </div>
      )) : none(data.verticals.some(v => v.role === 'lead') || data.campaigns.total ? 'No content rule fires on today’s rows.' : `${name} leads no vertical and owns no campaign yet, so nothing is suggested.`),
    },
    visiting: {
      title: 'Visiting companies', scope: `in ${own ? 'your' : 'their'} verticals · last ${num(data.visiting.window_days)} days`, count: data.visiting.n, line: `${num(data.visiting.untouched)} untouched`,
      body: <>
        {data.visiting.rows.length ? data.visiting.rows.map((r, i) => (
          <div key={r.key} className="ov-tr" data-mine-visiting={r.key} style={{ gridTemplateColumns: compact ? '1fr auto' : 'minmax(0,1fr) auto minmax(0,110px)', padding: '6px 0', ...top(i) }}>
            <span style={{ minWidth: 0 }}><button type="button" className="ov-quiet" style={{ color: KIT2.text, fontWeight: 600, fontSize: 13.5 }} aria-label={`Open ${r.name}`} onClick={() => openCompany(r)}>{r.name}</button> <span className="ov-mono">{r.vertical_word}</span>{compact && <div className="ov-mono" style={{ whiteSpace: 'normal' }}>{figures(r)}</div>}</span>
            {!compact && <span className="ov-mono">{figures(r)}</span>}
            <span className={r.untouched ? 'ov-gap' : undefined} style={{ fontSize: 12.5, color: r.untouched ? undefined : KIT2.muted }}>{r.state}</span>
          </div>
        )) : none(data.verticals.length ? 'No company in these verticals visited in the window.' : 'No vertical yet, so no visitors.')}
        {data.visiting.n > data.visiting.rows.length && <div className="ov-tr ov-mono" style={{ gridTemplateColumns: '1fr' }}>and {num(data.visiting.n - data.visiting.rows.length)} more</div>}
        <p className="ov-mono" style={{ margin: '8px 0 0', lineHeight: 1.5 }} data-mine-footnote>{data.visiting.footnote}</p>
      </>,
    },
    pipeline: {
      title: 'Pipeline', scope: `owner ${name} · click a stage`, count: data.pipeline.total, line: data.pipeline.stages.filter(s => s.n).slice(0, 3).map(s => `${s.word} ${num(s.n)}`).join(' · ') || 'no employer owned',
      body: <div className="ov-stages" data-mine-pipeline>{data.pipeline.stages.map(s => <button key={s.id} type="button" className="ov-stage" title={s.word} aria-label={`${s.word}: ${num(s.n)}. Open Pipeline`} onClick={() => { writeStageFocus(name, s.id); onNav('pipeline', 'companies'); }}><Eyebrow style={{ fontSize: 9.5 }}>{s.word}</Eyebrow><b>{num(s.n)}</b></button>)}</div>,
    },
  };
  const block = id => <div data-mine-panel={id}><Section title={panels[id].title} scope={panels[id].scope} /><FadedLine />{panels[id].body}</div>;
  const header = (
    <div className="ov-k4" data-mine-header data-k2="card">
      <div style={{ flex: 1, minWidth: 0, paddingRight: compact ? 0 : 20 }}>
        <Eyebrow style={{ fontSize: 10, display: 'block', marginBottom: 8 }}>Verticals</Eyebrow>
        {chips(data.verticals, `${name} leads or supports no vertical yet.`)}
        <Eyebrow style={{ fontSize: 10, display: 'block', margin: '12px 0 8px' }}>Responsibilities</Eyebrow>
        {chips(data.responsibilities, 'None yet.')}
      </div>
      <div className="ov-stats" style={compact ? undefined : { display: 'flex' }}>
        {stat('Meetings this week', h.meetings.n == null ? '—' : <>{num(h.meetings.n)}{h.meetings.goal != null && <small> of {num(h.meetings.goal)}</small>}</>, h.meetings.goal == null ? 'no goal per member yet' : 'Scorecard goal')}
        {stat('Active opportunities', num(h.opportunities.n), `owner ${name}`)}
        {stat('Signed', num(h.signed.n), 'this year')}
        {stat('Lives', num(h.lives.n), h.lives.unknown ? `signed headcount · ${num(h.lives.unknown)} unknown` : 'signed headcount')}
      </div>
      {!compact && <span style={{ width: 22 }} />}
    </div>
  );

  return (
    <KitPage>
      <section className="ov-page" aria-labelledby="h-mine" data-mine={data.member.user_id}>
        <PageHead crumb={`Home › Mine${data.viewing_as_owner ? ' · viewing as owner' : ''}`} title={<span id="h-mine">{name}</span>} compact={compact}
          sub={`Everything here is an existing list with owner = ${name} or a vertical ${own ? 'you lead or support' : 'they lead or support'}. Nothing is computed only for this page.`}>
          {data.can_switch && pickMember}
        </PageHead>
        {header}
        {compact ? (
          <>
            <Section title={`${name}’s lists`} />
            <FadedLine />
            {LISTS.map(([id, label], i) => (
              <button key={id} type="button" className="ov-row56" style={top(i)} aria-haspopup="dialog" onClick={() => setSheet(id)} data-mine-row={id}>
                <span style={{ flex: 1, minWidth: 0 }}><span style={{ fontWeight: 600, fontSize: 14.5, display: 'block' }}>{id === 'next' ? `Next for ${name}` : id === 'content' ? `Content for ${name}` : label} <span className="ov-mono">{num(panels[id].count)}</span></span><span className="ov-mono ov-clip" style={{ display: 'block' }}>{panels[id].line}</span></span>
                <span className="ov-link" aria-hidden="true">▸</span>
              </button>
            ))}
          </>
        ) : (
          <div className="ov-two">
            <div>{block('campaigns')}{block('next')}{block('content')}{block('hygiene')}</div>
            <div>{block('queue')}{block('visiting')}{block('pipeline')}</div>
          </div>
        )}
      </section>
      {sheet && <Modal label={panels[sheet].title} sub={panels[sheet].scope} compact onClose={() => setSheet(null)} data-mine-sheet={sheet}>{panels[sheet].body}</Modal>}
    </KitPage>
  );
}
