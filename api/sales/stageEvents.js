// The one rule every reader of sales_opportunity_events applies before it reads a stage move (facade-v1 Stage 3,
// Jack's ruling of Dec 9): a move that an Undo took back never happened.
// The log has no "undone" marker and no actor column - the DB trigger writes business_id · opportunity_id ·
// event_type · from_stage · to_stage · changed_at and nothing else - so an Undo is read off the rows themselves: a
// stage_change A → B whose NEXT stage_change on the same opportunity is B → A inside the Undo window is a move and
// its reverse. Both rows are skipped. ("Same actor" cannot be checked: there is no column to check it against.)
// Pure. rows need event_type, from_stage, to_stage, changed_at (and opportunity_id when they span opportunities);
// the order they came in is kept.
export const UNDO_PAIR_MS = 2 * 60 * 1000;

export function liveStageEvents(rows = []) {
  const byOpp = new Map();
  rows.forEach((r, i) => {
    if (r.event_type !== 'stage_change') return;
    const k = r.opportunity_id ?? '';
    if (!byOpp.has(k)) byOpp.set(k, []);
    byOpp.get(k).push(i);
  });
  const dead = new Set();
  for (const idx of byOpp.values()) {
    idx.sort((a, b) => Date.parse(rows[a].changed_at) - Date.parse(rows[b].changed_at) || a - b);
    for (let k = 0; k + 1 < idx.length; k++) {
      const a = rows[idx[k]], b = rows[idx[k + 1]];
      if (a.from_stage == null || a.from_stage !== b.to_stage || a.to_stage !== b.from_stage) continue;
      if (Date.parse(b.changed_at) - Date.parse(a.changed_at) > UNDO_PAIR_MS) continue;
      dead.add(idx[k]); dead.add(idx[k + 1]); k++;
    }
  }
  return dead.size ? rows.filter((r, i) => !dead.has(i)) : rows;
}
