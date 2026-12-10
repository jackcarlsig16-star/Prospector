import React from 'react';
import './overlayCss';

// facade-v1 P2d - THE confirm card: what is about to change, as rows, then Confirm ↵ / Cancel esc. No ✕ - Cancel is
// the way out. Nothing is written before Confirm. Scout's action cards, Today's and Needs attention's send cards and
// the account card's stage move all render this one; over a window it sits in a bare Modal (which owns Esc and the
// focus). rows = [{ key, title, kind?, from?, to?, skipped?, note?, attrs? }] - a skipped row is listed dimmed with its
// reason; children = a body in the rows' place or under them (a task's fields, an error). onCancel = null: one button
// (a card that only tells you something moved). confirmProps / editProps / attrs carry a caller's own data attributes.
export default function ConfirmCard({ title, rows = null, children = null, warn = null, note = null, busy = false, canConfirm = true, confirm = 'Confirm', cancel = 'Cancel', onConfirm, onCancel = null, onEdit = null, confirmProps = {}, editProps = {}, ...rest }) {
  return (
    <div className="ov-confirm" role="group" aria-label={title} data-ui-confirm {...rest}>
      <b className="ov-confirm__title">{title}</b>
      {rows && (
        <ul>
          {rows.map(r => (
            <li key={r.key} className={r.skipped ? 'is-skipped' : undefined} {...r.attrs}>
              <span>{r.title}{r.kind && <small> · {r.kind}</small>}</span>
              <span>{r.skipped ? `${r.skipped} · skipped` : <>{r.from != null && <>{r.from} → </>}<b>{r.to}</b></>}</span>
              {r.note && !r.skipped && <small className="ov-confirm__note">{r.note}</small>}
            </li>
          ))}
        </ul>
      )}
      {children}
      {warn}
      <div className="ov-confirm__foot">
        <button type="button" className="ov-cbtn ov-cbtn--accent" onClick={onConfirm} disabled={busy || !canConfirm} {...confirmProps}>{confirm} <kbd>↵</kbd></button>
        {onEdit && <button type="button" className="ov-cbtn" onClick={onEdit} disabled={busy} {...editProps}>Edit</button>}
        {onCancel && <button type="button" className="ov-cbtn" onClick={onCancel} disabled={busy}>{cancel} <kbd>esc</kbd></button>}
        {note}
      </div>
    </div>
  );
}
