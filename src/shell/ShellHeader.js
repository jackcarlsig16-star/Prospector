import { useState, useRef } from 'react';
import Icon from './icons';
import Popover from '../ui/overlay/Popover';
import Modal from '../ui/overlay/Modal';

// app-shell-v2 - the 56 px header: the one field (a slot), then "Needs attention" (a slot - the workspace's own drawer
// button), "+ To-do" (absent for a Viewer; the one inverted, round primary) and the account menu. The 2 px rule under
// it is the workspace's hue. facade-v1 P2: the menu is the one Popover, Keyboard shortcuts the one Modal.
//   menu: [{ id, label, onClick, danger? } | 'sep']
export function AccountMenuRows({ name, sub, items, onPick }) {
  return (
    <>
      <div className="sh-menuhead"><div style={{ fontWeight: 600 }}>{name}</div>{sub && <div className="sh-note">{sub}</div>}</div>
      {items.map((it, i) => (it === 'sep' ? <div key={`sep-${i}`} className="sh-sep" style={{ margin: '4px 0' }} />
        : <button key={it.id} type="button" role="menuitem" className="sh-row" onClick={() => { onPick(); it.onClick(); }} data-account-item={it.id}>{it.label}</button>))}
    </>
  );
}

export const SHORTCUTS = [['/', 'Search or ask Scout'], ['⌘K / Ctrl K', 'Search or ask Scout'], ['↑ ↓', 'Move through the results'], ['Tab', 'Next group of results'], ['↵', 'Open the selected row'], ['⌘↵ / Ctrl ↵', 'Ask Scout'], ['Esc', 'Clear, then close and go back to where you were']];
export function ShortcutsDialog({ onClose }) {
  return (
    <Modal label="Keyboard shortcuts" width={400} onClose={onClose} data-shell-shortcuts>
      <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '8px 14px', alignItems: 'center' }}>
        {SHORTCUTS.map(([k, v]) => [<dt key={`k-${k}`}><span className="sh-kbd">{k}</span></dt>, <dd key={`v-${k}`} style={{ margin: 0, color: 'var(--sh-mut)', fontSize: 13 }}>{v}</dd>])}
      </dl>
    </Modal>
  );
}

export default function ShellHeader({ search, attention, onAddTodo, user, menu }) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef(null);
  return (
    <header className="sh-hdr" data-shell-header>
      {search}
      <span style={{ flex: 1 }} />
      {attention}
      {onAddTodo && <button type="button" className="sh-btn sh-btn--pri" onClick={onAddTodo} data-add-todo><Icon name="plus" size={13} />To-do</button>}
      <button ref={btnRef} type="button" className="sh-ua" aria-label={`Account menu: ${user.first}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)} style={user.color ? { background: user.color } : undefined}>{user.initials}</button>
      {open && (
        <Popover anchorRef={btnRef} role="menu" label="Account" align="end" roving="[role=menuitem]" className="sh-menu" onClose={() => setOpen(false)} data-shell-account>
          <AccountMenuRows name={user.name} sub={user.sub} items={menu} onPick={() => setOpen(false)} />
        </Popover>
      )}
    </header>
  );
}
