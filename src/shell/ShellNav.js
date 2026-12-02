import { useState, useRef } from 'react';
import Icon from './icons';
import Popover from '../ui/overlay/Popover';

// app-shell-v2 - the left nav: sections only. 232 px, or the 60 px rail (icons with tooltips). The workspace card on
// top opens the switcher - a listbox of the workspaces this member belongs to; the active item carries the
// workspace's own hue (a 2 px bar and a wash), never neon. facade-v1 P10: the Kit v2 nav - words alone when wide
// (icons only on the rail), a faded line under the workspace, the switcher on the one Popover.
//   items: [{ id, label, icon | glyph, group?, badge? (number), soon? }]   footer: [{ same }]   active: item id
export function WorkspaceList({ workspaces, activeId, onPick, onAll }) {
  return (
    <>
      {workspaces.map(w => (
        <button key={w.id} type="button" role="option" aria-selected={w.id === activeId} className="sh-row" onClick={() => onPick(w)}>
          <span className="sh-av" style={{ background: w.color || undefined, width: 20, height: 20, fontSize: 11, borderRadius: 6 }}>{(w.name || '?')[0].toUpperCase()}</span>
          <span className="sh-ttl">{w.name}</span>
        </button>
      ))}
      {workspaces.length > 0 && <div className="sh-sep" />}
      <button type="button" role="option" aria-selected={!activeId} className="sh-row" onClick={onAll}><span className="sh-ico"><Icon name="grid" size={13} /></span><span className="sh-ttl">All workspaces</span></button>
    </>
  );
}

export function NavItem({ item, active, rail, onGo }) {
  return (
    <button type="button" className="sh-ni" aria-current={active ? 'page' : undefined} title={rail ? item.label : undefined} aria-label={rail ? `${item.label}${item.badge ? `, ${item.badge}` : ''}${item.soon ? ', coming soon' : ''}` : undefined} onClick={() => onGo(item)} data-nav-item={item.id}>
      {rail && (item.icon ? <Icon name={item.icon} /> : <span className="sh-glyph" aria-hidden="true">{item.glyph || '•'}</span>)}
      {!rail && item.label}
      {item.badge > 0 && <span className="sh-bd sh-num" aria-label={rail ? undefined : `${item.badge} open`}>{item.badge}</span>}
      {!rail && item.soon && <span className="sh-soon">Soon</span>}
    </button>
  );
}

export default function ShellNav({ workspace, role, workspaces, items, footer = [], active, rail, onRail, onGo, onPickWorkspace, onAllWorkspaces }) {
  const [switching, setSwitching] = useState(false);
  const wsRef = useRef(null);
  const groups = [];
  for (const it of items) { const g = groups.find(x => x.name === (it.group || null)); if (g) g.items.push(it); else groups.push({ name: it.group || null, items: [it] }); }
  return (
    <nav className={`sh-nav${rail ? ' sh-nav--rail' : ''}`} aria-label="Main" data-shell-nav={rail ? 'rail' : 'wide'}>
      <button ref={wsRef} type="button" className="sh-ws" aria-haspopup="listbox" aria-expanded={switching} aria-label={`Workspace: ${workspace?.name || 'All workspaces'}`} title={rail ? workspace?.name || 'All workspaces' : undefined} onClick={() => setSwitching(o => !o)}>
        <span className="sh-av">{workspace ? (workspace.name || '?')[0].toUpperCase() : <Icon name="grid" size={13} />}</span>
        {!rail && <span style={{ display: 'flex', flexDirection: 'column', gap: 3, lineHeight: 1.2, flex: 1, minWidth: 0 }}>
          <span style={{ fontWeight: 600, fontSize: 17, letterSpacing: '-.01em', color: 'var(--sh-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{workspace?.name || 'All workspaces'}</span>
          <span className="sh-wssub">{['Prospector', role].filter(Boolean).join(' · ')}</span>
        </span>}
        {!rail && <span style={{ color: 'var(--sh-dim)', display: 'inline-flex' }}><Icon name="switch" size={14} /></span>}
      </button>
      {switching && (
        <Popover anchorRef={wsRef} role="listbox" label="Switch workspace" roving="[role=option]" className="sh-menu" onClose={() => setSwitching(false)} data-shell-switcher>
          <WorkspaceList workspaces={workspaces} activeId={workspace?.id || null} onPick={w => { setSwitching(false); onPickWorkspace(w); }} onAll={() => { setSwitching(false); onAllWorkspaces(); }} />
        </Popover>
      )}
      <div className="sh-wsline" aria-hidden="true" />
      {groups.map((g, i) => (
        <div key={g.name || 'main'} style={{ paddingTop: i || g.name ? 0 : 14 }}>
          {g.name && (rail ? <div className="sh-sep" style={{ margin: '8px 14px' }} /> : <div className="sh-grp sh-lbl">{g.name}</div>)}
          <div className="sh-items">{g.items.map(it => <NavItem key={it.id} item={it} active={active === it.id} rail={rail} onGo={onGo} />)}</div>
        </div>
      ))}
      <div className="sh-navfoot">
        {footer.map(it => <NavItem key={it.id} item={it} active={active === it.id} rail={rail} onGo={onGo} />)}
        <div className="sh-brand">
          {!rail && <span>PROSPECTOR</span>}
          <button type="button" className="sh-icon" aria-label={rail ? 'Expand menu' : 'Collapse menu'} aria-pressed={rail} onClick={() => onRail(!rail)}><Icon name={rail ? 'expand' : 'collapse'} size={14} /></button>
        </div>
      </div>
    </nav>
  );
}
