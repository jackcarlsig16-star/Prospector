import { useState } from 'react';
import Popover from '../../../ui/overlay/Popover';
import { K2Seg, K2Button } from '../../../ui/kit2';
import { LAYERS, LAYER_IDS, SHOWS, BY, HEIGHTS, BREAKDOWNS } from '../../../constants/explorerLayers';
import { chipGlyph, canSplit } from './explorerModel';
import './explorerCss';

// explorer-card-rev-v1 X1 / X2 - the Explorer's two Popovers. View ▾ = how the chart is drawn, not what it shows:
// Show · By · Height · Break down the team by (a table, never lines) · Saved views · Save this view… · Download (the
// last two are Members'). Measure ▾ = the Members view's one pick; a measure that cannot split is listed "team only".
export const Glyph = ({ id, color }) => <i aria-hidden="true" style={{ display: 'inline-block', flex: 'none', borderRadius: 2, background: color, ...(chipGlyph(id) === 'square' ? { width: 10, height: 10 } : { width: 12, height: 2 }) }} />;

export function ViewMenu({ anchorRef, onClose, phone, state, set, views, canEdit, canDownload, busy, onApply, onDelete, onSave, onDownload }) {
  const [open, setOpen] = useState(null);
  const [name, setName] = useState('');
  const head = text => <span className="ex-gl ex-mh">{text}</span>;
  return (
    <Popover anchorRef={anchorRef} label="View" onClose={onClose} compact={phone} align="end" width={290} data-explorer-view-menu>
      {head('Show')}<div className="ex-mb"><K2Seg label="Show" items={SHOWS} value={state.show} onChange={v => set({ show: v })} /></div>
      {head('By')}<div className="ex-mb"><K2Seg label="By" items={BY} value={state.by} onChange={v => set({ by: v })} /></div>
      {head('Height')}<div className="ex-mb"><K2Seg label="Chart height" items={HEIGHTS} value={state.height} onChange={v => set({ height: v })} /></div>
      <div className="ex-hr" />
      <div role="group" aria-label="Break down the team by">
        {head('Break down the team by')}
        {BREAKDOWNS.map(([id, label]) => <button key={id} type="button" className="ex-mi" aria-pressed={state.split === id} onClick={() => { set({ split: state.split === id ? 'team' : id }); onClose(true); }}>{label}<span className="ex-mi__s">{state.split === id ? 'on · back to the chart' : 'table ▸'}</span></button>)}
      </div>
      {(views.length > 0 || canEdit) && <div className="ex-hr" />}
      {views.length > 0 && <button type="button" className="ex-mi" aria-expanded={open === 'views'} onClick={() => setOpen(o => (o === 'views' ? null : 'views'))}>Saved views<span className="ex-mi__s">{views.length} {open === 'views' ? '▾' : '▸'}</span></button>}
      {open === 'views' && views.map(v => (
        <div key={v.id} style={{ display: 'flex', alignItems: 'center', gap: 2, paddingLeft: 10 }}>
          <button type="button" className="ex-mi" data-saved-view={v.id} onClick={() => { onApply(v); onClose(true); }}>{v.name}</button>
          {canEdit && <button type="button" className="ex-mi" style={{ width: 32, justifyContent: 'center', padding: 0 }} aria-label={`Delete view ${v.name}`} onClick={() => onDelete(v)}>×</button>}
        </div>
      ))}
      {canEdit && <button type="button" className="ex-mi" aria-expanded={open === 'save'} onClick={() => setOpen(o => (o === 'save' ? null : 'save'))}>Save this view…</button>}
      {canEdit && open === 'save' && (
        <form data-save-form onSubmit={e => { e.preventDefault(); onSave(name.trim()).then(ok => { if (ok) onClose(true); }); }} style={{ display: 'flex', gap: 6, padding: '2px 10px 8px' }}>
          <input className="ui-input ui-input--sm" aria-label="View name" placeholder="Name this view" value={name} onChange={e => setName(e.target.value)} maxLength={60} style={{ flex: 1, minWidth: 0 }} />
          <K2Button type="submit" disabled={busy === 'save'}>{busy === 'save' ? 'Saving…' : 'Save'}</K2Button>
        </form>
      )}
      {canEdit && <button type="button" className="ex-mi" disabled={!canDownload || busy === 'download'} aria-disabled={!canDownload || undefined} title="This chart as a PNG and its numbers as a CSV" onClick={() => { onDownload(); onClose(true); }}>{busy === 'download' ? 'Downloading…' : 'Download'}</button>}
    </Popover>
  );
}

export function MeasureMenu({ anchorRef, onClose, phone, value, onPick, notes }) {
  const ids = [...LAYER_IDS.filter(canSplit), ...LAYER_IDS.filter(id => !canSplit(id))];
  return (
    <Popover anchorRef={anchorRef} label="Measure" role="listbox" onClose={onClose} compact={phone} width={250} roving="[role=option]:not([aria-disabled=true])" data-explorer-measure-menu>
      {ids.map(id => {
        const off = !canSplit(id);
        return (
          <button key={id} type="button" role="option" className="ex-mi" aria-selected={id === value} aria-disabled={off || undefined} data-measure={id} onClick={off ? undefined : () => { onPick(id); onClose(true); }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><Glyph id={id} color="#A8B2C0" />{LAYERS[id].label}</span>
            <span className="ex-mi__s" style={off ? { color: 'inherit' } : undefined}>{off ? 'team only' : id === value ? '✓' : notes?.[id] || ''}</span>
          </button>
        );
      })}
    </Popover>
  );
}
