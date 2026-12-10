import React, { useEffect, useState } from 'react';
import { goalsApi } from './goalsApi';

// FIX daily-visitor-email-accuracy-v1: the one footnote (GET goals/visitor-metrics, built by visitorMetrics) that sits
// on every page printing a page-view or identified-people figure. compact = one short line with the full text on hover
// and for screen readers, for places with no room for a paragraph; icon = the ⓘ alone, beside a fact's own label.
const cache = new Map();
export default function VisitorMetricsNote({ businessId, compact = false, icon = false, style = null }) {
  const [note, setNote] = useState(cache.get(businessId) || null);
  useEffect(() => {
    if (!businessId || cache.has(businessId)) return undefined;
    let live = true;
    Promise.resolve().then(() => goalsApi.visitorMetrics(businessId)).then(b => { cache.set(businessId, b.footnote); if (live) setNote(b.footnote); }).catch(() => {});
    return () => { live = false; };
  }, [businessId]);
  if (!note) return null;
  if (icon) return <span data-visitor-footnote="icon" role="img" title={note} aria-label={note} tabIndex={0} style={{ cursor: 'help', ...style }}>ⓘ</span>;
  if (compact) return <span data-visitor-footnote="compact" title={note} aria-label={note} tabIndex={0} style={{ fontSize: 11, color: 'var(--sa-muted)', cursor: 'help', ...style }}>ⓘ page views, not people</span>;
  return <p data-visitor-footnote style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: 'var(--sa-muted)', ...style }}>{note}</p>;
}
