import { useRef, useState } from 'react';
import Popover from '../../../ui/overlay/Popover';
import { addDays } from '../goals/goalsUi';
import { nextMonday, dayWords } from '../goals/today/todayRows';
import LinkPicker from './LinkPicker';

// facade-v1 T7 (specs/design/facade-v1/today/TodayTasks B, C) - a to-do's Owner ▾ / Due ▾ / Link ▾: soft buttons that
// open the built Popover (no native select, no date input). The Tasks fixture's rows and the Quick capture modal use
// the same three. Each calls back with the pick; nothing here writes.
function Pick({ label, title, width = 220, children }) {
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button ref={ref} type="button" className="k2-btn" style={{ height: 30, fontSize: 13, padding: '0 10px', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' }} aria-haspopup="dialog" aria-expanded={open} aria-label={`${label}, ${title}`} onClick={() => setOpen(o => !o)} data-todo-pick={label.split(':')[0].toLowerCase()}>{label} ▾</button>
      {open && <Popover anchorRef={ref} label={title} width={width} roving="[role=option]" onClose={() => setOpen(false)}>{children(() => setOpen(false))}</Popover>}
    </>
  );
}
const Option = ({ on, onClick, children }) => <button type="button" role="option" aria-selected={!!on} className="tp-opt" onClick={onClick}>{children}{on && <em>now</em>}</button>;
export const TP_CSS = `.tp-opt{all:unset;box-sizing:border-box;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;min-height:34px;padding:0 10px;border-radius:7px;font-size:13.5px;color:#E9ECF0}
.tp-opt:hover,.tp-opt:focus-visible{background:#2E3540}
.tp-opt em,.tp-sub{font-style:normal;font:11.5px 'Geist Mono',ui-monospace,monospace;color:#A8B2C0}
.tp-sub{margin-left:auto}`;

// members: [{ user_id }] · lookup(id) -> { first } · allowNone: Unassigned is a choice (a flag always has an owner)
export function OwnerPick({ value, members, lookup, meId, onPick, what, allowNone = true }) {
  const name = id => (id ? `${lookup(id).first}${id === meId ? ' (me)' : ''}` : 'Unassigned');
  return (
    <Pick label={`Owner: ${value ? lookup(value).first : 'Unassigned'}`} title={`Owner of ${what}`}>
      {close => <div role="listbox" aria-label="Owner">
        {members.map(m => <Option key={m.user_id} on={value === m.user_id} onClick={() => { close(); onPick(m.user_id); }}>{name(m.user_id)}</Option>)}
        {allowNone && <Option on={!value} onClick={() => { close(); onPick(null); }}>Unassigned</Option>}
      </div>}
    </Pick>
  );
}

export const dueOptions = today => [['Today', today], ['Tomorrow', addDays(today, 1)], ['Next Monday', nextMonday(today)], ['In a week', addDays(today, 7)], ['In two weeks', addDays(today, 14)]];
export function DuePick({ value, today, onPick, what }) {
  return (
    <Pick label={`Due: ${value ? dayWords(value) : 'none'}`} title={`Due date of ${what}`}>
      {close => <div role="listbox" aria-label="Due">
        {dueOptions(today).map(([l, d]) => <Option key={l} on={value === d} onClick={() => { close(); onPick(d); }}>{l}<span className="tp-sub">{dayWords(d)}</span></Option>)}
        <Option on={!value} onClick={() => { close(); onPick(null); }}>No date</Option>
      </div>}
    </Pick>
  );
}

// links: useLinkOptions(); onPick(type, id) - both null clears.
export function LinkPick({ link, links, onPick, what }) {
  return (
    <Pick label={link ? `Link: ${links.labelFor(link.type, link.id)}` : 'Link'} title={link ? `Change link for ${what}` : `Link ${what}`} width={300}>
      {close => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 4 }} onFocus={() => links.load()}>
          <LinkPicker inline link={link} links={links} taskText={what} onCancel={close} onChange={(type, id) => { close(); onPick(type, id); }} />
          {link && <button type="button" className="tp-opt" onClick={() => { close(); onPick(null, null); }}>Remove the link</button>}
        </div>
      )}
    </Pick>
  );
}
