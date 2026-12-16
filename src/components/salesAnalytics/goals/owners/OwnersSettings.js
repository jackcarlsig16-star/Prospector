import { useState, useEffect, useCallback, useRef } from 'react';
import { KIT2 } from '../../../../ui/tokens';
import { KitPage, K2Button, K2Tag, FadedLine } from '../../../../ui/kit2';
import Modal from '../../../../ui/overlay/Modal';
import Popover from '../../../../ui/overlay/Popover';
import ConfirmCard from '../../../../ui/overlay/ConfirmCard';
import { say } from '../../../../ui/overlay/Toast';
import { goalsApi } from '../goalsApi';
import { PageHead, Section, MemberDot, num } from './ownersUi';

// owners-and-verticals-v1 V2 - Settings › Owners (board Owners.dc.html, O9-O18; rulings Q2-Q4): who leads what.
// Columns are the members, whatever their role, with Unassigned first; two sections on the same columns - Verticals,
// then the eight Responsibilities. A DROP ON A MEMBER ALWAYS MEANS LEAD ("Drop to make <name> lead"); support comes
// only from the chip's menu, which is also the keyboard and phone path (no drag on a phone). Every move is plan -> the
// confirm card -> act on the server, then a done line with Undo. Initials map a sequence name's OWNER to a member.
// Hygiene is a list of counts, each opening its rows. Only the workspace owner opens this page.
const UNDO_MS = 8000;
const SUBJECT_WORD = { vertical: 'vertical', responsibility: 'responsibility' };

function Chip({ item, role, ghost, canDrag, onDragStart, onDragEnd, onMenu }) {
  const ref = useRef(null);
  return (
    <button ref={ref} type="button" className={`ov-chip${role === 'support' ? ' ov-chip--sup' : ''}${ghost ? ' ov-chip--ghost' : ''}`} draggable={canDrag} aria-haspopup="menu"
      aria-label={`${item.label}${role ? `, ${role}` : ', no lead'}. Open its menu`} data-owner-chip={item.key} data-role={role || 'none'}
      onDragStart={canDrag ? e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', item.key); onDragStart(); } : undefined} onDragEnd={onDragEnd} onClick={() => onMenu(ref)}>
      <span className="g" aria-hidden="true">⋮⋮</span><span className="ov-clip">{item.label}</span>{role && <span className="ov-chiptag">{role === 'lead' ? 'Lead' : 'Support'}</span>}
    </button>
  );
}

// The same moves without dragging (O14): Make lead ▸ · Add support ▸ · Open vertical ▸ · Unassign.
function ChipMenu({ anchorRef, subject, item, member, members, compact, onMove, onOpen, onRename, onClose }) {
  const [pick, setPick] = useState(null); // 'set_lead' | 'add_support'
  const on = [item.lead?.id, ...item.support.map(s => s.id)].filter(Boolean);
  const offer = pick === 'set_lead' ? members.filter(m => m.user_id !== item.lead?.id) : members.filter(m => !on.includes(m.user_id));
  const names = list => list.map(m => m.name).join(' · ') || 'nobody left';
  return (
    <Popover anchorRef={anchorRef} role="menu" label={`${item.label}: moves`} roving="[role=menuitem]" compact={compact} width={250} onClose={onClose} data-owner-menu={item.key}>
      <div className="k2-eb" style={{ padding: '6px 10px' }}>{item.label}</div>
      {pick ? <>
        <button type="button" role="menuitem" className="ov-mi" onClick={() => setPick(null)}>‹ {pick === 'set_lead' ? 'Make lead' : 'Add support'}</button>
        {offer.length ? offer.map(m => <button key={m.user_id} type="button" role="menuitem" className="ov-mi" onClick={() => onMove(pick, m.user_id)}>{m.name}</button>) : <div className="ov-mono" style={{ padding: '6px 10px' }}>Nobody left to pick.</div>}
      </> : <>
        <button type="button" role="menuitem" className="ov-mi" onClick={() => setPick('set_lead')}>Make lead<small>{names(members.filter(m => m.user_id !== item.lead?.id))} ▸</small></button>
        <button type="button" role="menuitem" className="ov-mi" onClick={() => setPick('add_support')}>Add support<small>{names(members.filter(m => !on.includes(m.user_id)))} ▸</small></button>
        {subject === 'vertical' ? <button type="button" role="menuitem" className="ov-mi" onClick={onOpen}>Open vertical<small>▸</small></button>
          : <button type="button" role="menuitem" className="ov-mi" onClick={onRename}>Rename<small>▸</small></button>}
        <div style={{ height: 1, background: KIT2.hairline, margin: '4px 0' }} />
        <button type="button" role="menuitem" className="ov-mi" disabled={!member} onClick={() => onMove('unassign', member.user_id)}>{member ? `Unassign ${member.name}` : 'Unassign'}</button>
      </>}
    </Popover>
  );
}

function Board({ subject, items, members, lookup, compact, drag, setDrag, onDrop, onMove, onOpen, onRename, emptyHint }) {
  const [menu, setMenu] = useState(null); // { key, member, ref }
  const dragging = drag?.subject === subject ? drag : null;
  const open = menu && items.find(i => i.key === menu.key);
  const column = (member, list) => {
    const id = member?.user_id || 'unassigned', over = dragging?.over === id;
    const leads = member ? list.filter(x => x.role === 'lead').length : 0, supports = member ? list.filter(x => x.role === 'support').length : 0;
    const dropWords = member ? `Drop to make ${member.name} lead` : `Drop to leave ${dragging?.label || 'it'} with no lead`;
    const canDrop = dragging && (member ? dragging.lead !== member.user_id : !!dragging.lead);
    return (
      <div key={id} className="ov-col" data-owner-column={id} role="group" aria-label={member ? `${member.name}: ${subject === 'vertical' ? 'verticals' : 'responsibilities'}` : `Unassigned ${subject === 'vertical' ? 'verticals' : 'responsibilities'}`}
        onDragOver={canDrop ? e => { e.preventDefault(); if (!over) setDrag({ ...dragging, over: id }); } : undefined}
        onDrop={canDrop ? e => { e.preventDefault(); onDrop(dragging, member); } : undefined}>
        <div className="ov-colhead">
          <b>{member ? <MemberDot color={lookup(member.user_id).color} name={member.name} /> : 'Unassigned'}</b>
          <span className="ov-mono">{member ? [`${num(leads)} lead`, supports ? `${num(supports)} support` : null].filter(Boolean).join(' · ') : `${num(list.length)} · no lead`}</span>
        </div>
        <div className="ov-colbody">
          {list.map(({ item, role }) => <Chip key={`${item.key}:${role}`} item={item} role={role} ghost={dragging?.key === item.key && dragging.from === id} canDrag={!compact && role !== 'support'}
            onDragStart={() => setDrag({ subject, key: item.key, label: item.label, lead: item.lead?.id || null, from: id, over: null })} onDragEnd={() => setDrag(null)} onMenu={ref => setMenu({ key: item.key, member, ref })} />)}
          {canDrop && over && <div className="ov-drop" data-owner-drop={id}>{dropWords}</div>}
          {!list.length && !(canDrop && over) && member && <span className="ov-mono">{emptyHint}</span>}
        </div>
      </div>
    );
  };
  const of = member => items.flatMap(item => (item.lead?.id === member.user_id ? [{ item, role: 'lead' }] : item.support.some(s => s.id === member.user_id) ? [{ item, role: 'support' }] : []));
  return (
    <div className="ov-cols" data-owner-board={subject}>
      {column(null, items.filter(i => !i.lead).map(item => ({ item, role: null })))}
      {members.map(m => column(m, of(m)))}
      {open && <ChipMenu anchorRef={menu.ref} subject={subject} item={open} member={menu.member} members={members} compact={compact} onClose={() => setMenu(null)}
        onOpen={() => { setMenu(null); onOpen(open); }} onRename={() => { setMenu(null); onRename(open); }} onMove={(move, user) => { setMenu(null); onMove({ subject, key: open.key, move, user_id: user }); }} />}
    </div>
  );
}

// A responsibility's label (its key never changes): the one Modal. A save is a settings write; the done line carries
// the settings Undo. "Use its own word" puts the code table's word back.
function RenameModal({ item, compact, busy, onSave, onClose }) {
  const [text, setText] = useState(item.label);
  const clean = text.trim().replace(/\s+/g, ' '), dirty = clean !== item.label;
  return (
    <Modal label={`Rename “${item.label}”`} sub="the responsibility and who leads it stay; only its name changes" width={420} compact={compact} dirty={dirty} onSave={() => onSave(clean)} saving={busy} onClose={onClose} footRule data-owner-rename={item.key}
      footer={<>
        {item.label !== item.own_word && <K2Button disabled={busy} onClick={() => onSave(null)}>Use “{item.own_word}”</K2Button>}
        <span style={{ flex: 1 }} />
        <K2Button onClick={onClose}>Discard</K2Button>
        <K2Button shape="round" disabled={busy || !clean || !dirty} onClick={() => onSave(clean)}>{busy ? 'Saving…' : 'Save'}</K2Button>
      </>}>
      <label className="ov-fld"><span className="k2-eb">Label</span><input className="ov-in" value={text} maxLength={40} autoFocus onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && clean && dirty && !busy) onSave(clean); }} /></label>
    </Modal>
  );
}

// Initials: a mapped pair with Change ▸, the unmapped ones seen in sequence names with Map ▸, and a way to type one.
function InitialsPick({ anchorRef, title, initials, members, current, compact, onPick, onClose }) {
  const [text, setText] = useState(initials || '');
  const ok = /^[A-Za-z]{2,4}$/.test(text.trim());
  return (
    <Popover anchorRef={anchorRef} label={title} compact={compact} width={250} align="end" onClose={onClose} data-initials-pick>
      <div className="k2-eb" style={{ padding: '6px 10px' }}>{title}</div>
      {!initials && <div style={{ padding: '0 10px 6px' }}><input className="ov-in" aria-label="Initials, 2 to 4 letters" placeholder="Initials" maxLength={4} value={text} onChange={e => setText(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} style={{ fontFamily: "'Geist Mono', monospace" }} /></div>}
      {members.map(m => <button key={m.user_id} type="button" className="ov-mi" disabled={!ok || m.user_id === current} onClick={() => onPick(text.trim().toUpperCase(), m)}>{m.name}{m.user_id === current && <small>now</small>}</button>)}
      {current && <><div style={{ height: 1, background: KIT2.hairline, margin: '4px 0' }} /><button type="button" className="ov-mi" onClick={() => onPick(text.trim().toUpperCase(), null)}>Unmap {initials}</button></>}
    </Popover>
  );
}

export default function OwnersSettings({ businessId, isOwner, lookup, compact = false, onNav }) {
  const [data, setData] = useState(null);
  const [hygiene, setHygiene] = useState(null);
  const [error, setError] = useState('');
  const [drag, setDrag] = useState(null);
  const [card, setCard] = useState(null); // { title, body, confirm, run } - the one confirm card
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState(null); // { ref, initials, current }
  const [opened, setOpened] = useState(null);
  const [rename, setRename] = useState(null); // the responsibility whose label is being typed
  const addRef = useRef(null), mapRef = useRef(null);
  const loadHygiene = useCallback(() => goalsApi.ownersHygiene(businessId).then(d => setHygiene(d.hygiene)).catch(() => setHygiene([])), [businessId]);
  const load = useCallback(() => goalsApi.owners(businessId).then(d => { setData(d); setError(''); }).catch(e => setError(e.message)), [businessId]);
  useEffect(() => { if (isOwner) { load(); loadHygiene(); } }, [isOwner, load, loadHygiene]);

  if (!isOwner) return <KitPage><section className="ov-page" data-owners-settings="closed"><PageHead crumb="Settings › Owners" title="Owners" compact={compact} sub="Only the workspace owner opens this page. Your own verticals and responsibilities are on your hub." /></section></KitPage>;
  if (!data) return error ? <p role="alert" style={{ color: KIT2.bad }}>Owners: {error}</p> : <p className="ov-mono" style={{ padding: 8 }}>Reading who leads what…</p>;

  const reload = () => Promise.all([load(), loadHygiene()]);
  const fail = e => { setCard(null); setError(e.message); reload(); };
  // One move: the server's plan says what it would do; the card asks once; the done line carries the Undo.
  const move = async body => {
    setError('');
    try {
      const plan = await goalsApi.planOwner(businessId, body);
      if (plan.unchanged) { say({ text: `${plan.label}: nothing to change.` }); return; }
      const name = data.members.find(m => m.user_id === body.user_id)?.name || 'that member';
      const lines = body.move === 'set_lead' ? [plan.from.lead ? `${plan.from.lead.name} leads ${plan.label} today.` : `${plan.label} has no lead today.`, `${name}’s hub, “Next for ${name}” and the plan lines read it from here.`]
        : body.move === 'add_support' ? [`${plan.label} keeps its lead${plan.from.lead ? `, ${plan.from.lead.name}` : ' (none yet)'}.`, `${name}’s hub lists it as support.`]
          : [plan.to.lead ? `${plan.to.lead.name} still leads ${plan.label}.` : `${plan.label} goes back to Unassigned.`];
      setCard({ title: `${plan.text}?`, lines: [...lines, 'You can undo it.'], confirm: body.move === 'set_lead' ? 'Move' : body.move === 'add_support' ? 'Add' : 'Unassign',
        run: async () => {
          const r = await goalsApi.actOwner(businessId, plan.confirm);
          await reload();
          if (r.unchanged) return;
          const text = body.move === 'set_lead' ? `${r.label}: ${name} leads.` : body.move === 'add_support' ? `${r.label}: ${name} supports.` : `${r.label}: ${name} is off it.`;
          say({ text, ms: UNDO_MS, undo: async () => { await goalsApi.undoOwner(businessId, r.event.id); await reload(); } });
        } });
    } catch (e) { fail(e); }
  };
  const mapInitials = (initials, member, was) => setCard({
    title: member ? `Map ${initials} to ${member.name}?` : `Unmap ${initials}?`, confirm: member ? 'Map' : 'Unmap',
    lines: [member ? `A sequence named “CODE | ${initials} | …” files with ${member.name} as its owner from the next sync.` : `Sequences named with ${initials} file as “owner unknown” from the next sync.`, 'You can undo it.'],
    run: async () => {
      await goalsApi.saveInitials(businessId, { initials, user_id: member?.user_id || null });
      await reload();
      say({ text: member ? `${initials} → ${member.name}.` : `${initials} unmapped.`, ms: UNDO_MS, undo: async () => { await goalsApi.saveInitials(businessId, { initials, user_id: was || null }); await reload(); } });
    } });
  const useLead = row => setCard({
    title: `Make ${row.plan_goal.lead.name} the owner of “${row.name}”?`, confirm: 'Use lead', lines: [row.note, 'The plan line’s typed owner changes; nothing else does. You can undo it.'],
    run: async () => {
      await goalsApi.updatePlanGoal(businessId, row.plan_goal.id, { owner_user_id: row.plan_goal.lead.id, expect_updated_at: row.plan_goal.stamp });
      await reload();
      say({ text: `“${row.name}”: ${row.plan_goal.lead.name} owns it.`, ms: UNDO_MS, undo: async () => { await goalsApi.updatePlanGoal(businessId, row.plan_goal.id, { owner_user_id: row.plan_goal.owner?.id || null }); await reload(); } });
    } });
  const saveLabel = async label => {
    setBusy(true);
    try {
      const r = await goalsApi.saveOwnerLabel(businessId, { key: rename.key, label });
      setRename(null);
      await reload();
      if (r.unchanged) say({ text: `${r.label}: nothing to change.` });
      else say({ text: `“${rename.label}” is now “${r.label}”.`, ms: UNDO_MS, undo: async () => { await goalsApi.undoOwnerLabel(businessId, r.event.id); await reload(); } });
    } catch (e) { setRename(null); fail(e); } finally { setBusy(false); }
  };
  const confirm = async () => { setBusy(true); try { await card.run(); setCard(null); } catch (e) { fail(e); } finally { setBusy(false); } };
  const onDrop = (d, member) => { setDrag(null); move({ subject: d.subject, key: d.key, move: member ? 'set_lead' : 'unassign', user_id: member ? member.user_id : d.lead }); };

  const unknown = hygiene?.find(h => h.id === 'initials')?.rows.map(r => r.name) || [];
  const board = (subject, items, hint) => <Board subject={subject} items={items} members={data.members} lookup={lookup} compact={compact} drag={drag} setDrag={setDrag} onDrop={onDrop} onMove={move} onOpen={() => onNav('settings', 'verticals')} onRename={setRename} emptyHint={hint} />;
  return (
    <KitPage>
      <section className="ov-page" aria-labelledby="h-owners" data-owners-settings>
        <PageHead crumb="Settings › Owners" title={<span id="h-owners">Owners</span>} compact={compact}
          sub="Who leads what. Each vertical and each responsibility has one lead; anyone else can support. The hub, the plan lines and the suggestions read this page. Only the workspace owner can change it." />
        {error && <p role="alert" style={{ color: KIT2.bad, fontSize: 13, margin: '0 0 8px' }}>{error}</p>}

        <Section id="h-owners-verticals" title="Verticals" scope={compact ? 'one lead each · use a chip’s menu' : 'one lead each · drag, or use the chip’s menu'} />
        <FadedLine />
        {board('vertical', data.verticals, 'Drag a vertical here')}

        <Section id="h-owners-resp" title="Responsibilities" scope="the plan’s engines and channels · rename one from its menu" />
        <FadedLine />
        {board('responsibility', data.responsibilities, 'Drag a responsibility here')}

        <div className="ov-half">
          <div data-owner-initials>
            <Section id="h-owners-initials" title="Initials" scope="the Apollo naming standard’s owner codes"><button ref={addRef} type="button" className="ov-link" aria-haspopup="dialog" onClick={() => setPick({ ref: addRef, initials: null, current: null, title: 'Map initials' })}>Add ▸</button></Section>
            <FadedLine />
            {data.initials.map((x, i) => <InitialsRow key={x.initials} first={!i} row={x} lookup={lookup} onChange={ref => setPick({ ref, initials: x.initials, current: x.member?.id || null, title: `${x.initials} is` })} />)}
            {!data.initials.length && !unknown.length && <div className="ov-tr" style={{ gridTemplateColumns: '1fr', color: KIT2.muted, borderTop: 0 }}>No initials mapped yet. A sequence named “CODE | JC | …” files as “owner unknown” until JC is mapped.</div>}
            {unknown.length > 0 && (
              <div className="ov-tr" style={{ gridTemplateColumns: 'auto 1fr auto', color: KIT2.muted, ...(data.initials.length ? null : { borderTop: 0 }) }} data-initials-unknown>
                <span style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>{unknown.map(i => <K2Tag key={i}>{i}</K2Tag>)}</span>
                <span>Not a member yet. Their sequences file as “owner unknown”.</span>
                <button ref={mapRef} type="button" className="ov-link" aria-haspopup="dialog" onClick={() => setPick({ ref: mapRef, initials: unknown.length === 1 ? unknown[0] : null, current: null, title: unknown.length === 1 ? `${unknown[0]} is` : 'Map initials' })}>Map ▸</button>
              </div>
            )}
          </div>
          <div data-owner-hygiene>
            <Section id="h-owners-hygiene" title="Hygiene" scope="counts with their lists" />
            <FadedLine />
            {!hygiene ? <div className="ov-tr ov-mono" style={{ gridTemplateColumns: '1fr', borderTop: 0 }}>Counting…</div> : hygiene.map((h, i) => (
              <div key={h.id} data-hygiene={h.id}>
                <div className="ov-tr" style={{ gridTemplateColumns: '1fr auto auto', ...(i ? null : { borderTop: 0 }) }}>
                  <span>{h.label}</span>
                  <b className={h.n ? 'ov-gap' : undefined} style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600, color: h.n ? undefined : KIT2.muted }}>{num(h.n)}{h.id === 'initials' && h.note ? ` · ${h.note}` : ''}</b>
                  <button type="button" className="ov-link" disabled={!h.n} aria-expanded={opened === h.id} aria-label={`${opened === h.id ? 'Close' : 'Open'} the list: ${h.label}`} onClick={() => setOpened(o => (o === h.id ? null : h.id))}>{opened === h.id ? 'Close ▾' : 'Open ▸'}</button>
                </div>
                {opened === h.id && (
                  <ul className="ov-sublist">
                    {h.rows.map((r, j) => <li key={`${r.name}:${j}`}><span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{r.name}{r.note && <span className="ov-mono"> · {r.note}</span>}</span>{r.plan_goal?.lead && <button type="button" className="ov-link" onClick={() => useLead(r)}>Use lead</button>}</li>)}
                    {h.more > 0 && <li className="ov-mono">and {num(h.more)} more</li>}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>
      {pick && <InitialsPick anchorRef={pick.ref} title={pick.title} initials={pick.initials} current={pick.current} members={data.members} compact={compact} onClose={() => setPick(null)} onPick={(initials, member) => { const was = pick.current; setPick(null); mapInitials(initials, member, was); }} />}
      {rename && <RenameModal item={rename} compact={compact} busy={busy} onSave={saveLabel} onClose={() => setRename(null)} />}
      {card && (
        <Modal bare label="Confirm the change" width={420} compact={compact} onClose={() => setCard(null)}>
          <ConfirmCard title={card.title} busy={busy} confirm={card.confirm} onConfirm={confirm} onCancel={() => setCard(null)} data-owner-confirm>
            <ul>{card.lines.filter(Boolean).map(l => <li key={l}><span>{l}</span></li>)}</ul>
          </ConfirmCard>
        </Modal>
      )}
    </KitPage>
  );
}

function InitialsRow({ row, first, lookup, onChange }) {
  const ref = useRef(null);
  return (
    <div className="ov-tr" style={{ gridTemplateColumns: '60px 1fr auto', ...(first ? { borderTop: 0 } : null) }} data-initials={row.initials}>
      <span><K2Tag>{row.initials}</K2Tag></span>
      {row.member ? <MemberDot color={lookup(row.member.id).color} name={row.member.name} /> : <span className="ov-mono">nobody</span>}
      <button ref={ref} type="button" className="ov-link" aria-haspopup="dialog" aria-label={`Change who ${row.initials} is`} onClick={() => onChange(ref)}>Change ▸</button>
    </div>
  );
}
