import React from 'react';
import { ui } from './kitTheme';
import { KIT_RADIUS, KIT_TYPE, KIT2 } from './tokens';
import { useKitVersion } from './kit2';

export default function Card({ title, subtitle, actions, footer, children }) {
  const hasHead = title || subtitle || actions;
  // On a kit v2 page the default card is the outlined box (no fill); a v1 page keeps the filled surface.
  const v2 = useKitVersion() === 2;
  return (
    <section className="ui-card" data-kit-card={v2 ? 2 : 1} style={{ background: v2 ? 'transparent' : ui.surface, border: `1px solid ${v2 ? KIT2.line : ui.border}`, borderRadius: v2 ? KIT2.radius.box : KIT_RADIUS.card, ...KIT_TYPE.body, color: ui.text }}>
      {hasHead && (
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: children ? 16 : 0 }}>
          <div style={{ minWidth: 0 }}>
            {title && <h2 style={{ ...KIT_TYPE.cardTitle, color: ui.text, margin: 0 }}>{title}</h2>}
            {subtitle && <div style={{ ...KIT_TYPE.small, color: ui.muted, marginTop: 4 }}>{subtitle}</div>}
          </div>
          {actions && <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>{actions}</div>}
        </div>
      )}
      {children}
      {footer && <div style={{ borderTop: `1px solid ${ui.divider}`, marginTop: 16, paddingTop: 16 }}>{footer}</div>}
    </section>
  );
}
