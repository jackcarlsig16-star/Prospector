import { apolloPaginate, CallCapError } from '../apolloClient.js';
import { cohortForSequenceName } from '../cohort.js';

// sync.js runs this adapter FIRST and always - accounts.js and prospects.js
// both read ctx.sequenceCohortById / ctx.activeSequenceIds that sync.js
// derives from this adapter's own records after it returns. This is a real
// cross-adapter dependency, not adapter independence - the array order in
// sync.js matters for that reason alone.
export const name = 'sequences';

// The archived read: one call a page, and at most this many with a failing answer's retries (the step: 2 calls, cap 4).
export const ARCHIVED_READ_MAX_CALLS = 3;

function isNumeric(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

// Trimmed to exactly what Stage 2 metrics + the Stage 3 leaderboard widget
// need: id/name/active/cohort plus every real unique_* field the sequence
// carries (detected dynamically, not a hand-picked subset - Apollo's own
// field list for this isn't fully documented, see the audit A6b).
export async function fetchRecords(ctx) {
  const search = (body, on) => apolloPaginate({
    method: 'POST',
    path: '/emailer_campaigns/search',
    body,
    ctx: on,
    extractRecords: json => { if (!Array.isArray(json?.emailer_campaigns)) throw new Error('no emailer_campaigns list in the answer'); return json.emailer_campaigns; },
    extractPagination: json => json.pagination,
  });
  const live = await search({}, ctx);

  // Apollo's search drops archived sequences unless asked for them alone, and the only filter it honours is this one
  // as a STRING (an array answers HTTP 500; every other filter name is ignored - Apollo agent test, Dec 22 2026).
  // The read has its own cap so a failing answer's retries cannot spend the run's calls; a failure is reported on
  // ctx.sequenceRead and the run goes on with the first set, where nothing is archived and nothing is un-archived.
  const sub = { callCounter: { count: 0, max: Math.min(ARCHIVED_READ_MAX_CALLS, ctx.callCounter.max - ctx.callCounter.count) }, endpointCounts: ctx.endpointCounts };
  let archived = [], archivedError = null;
  try {
    archived = await search({ emailer_campaign_status: 'archived' }, sub);
    // Apollo ignores a filter it does not know: were this one ever dropped, the answer would be the open list again
    // and every campaign would be marked archived.
    const got = new Set(archived.map(r => r.id));
    if (live.length > 1 && live.every(r => got.has(r.id))) throw new Error('the archived filter was ignored: the answer holds every open sequence');
  }
  catch (err) { archivedError = String(err.message || err).slice(0, 300); }
  ctx.callCounter.count += sub.callCounter.count;
  if (archivedError && ctx.callCounter.count >= ctx.callCounter.max) throw new CallCapError('/emailer_campaigns/search');
  const archivedIds = new Set(archivedError ? [] : archived.map(r => r.id));
  const records = [...live.filter(r => !archivedIds.has(r.id)), ...(archivedError ? [] : archived)];
  ctx.sequenceRead = { unarchived: records.length - archivedIds.size, archived: archivedError ? null : archivedIds.size, ...(archivedError ? { archived_error: archivedError } : {}) };

  return records.map(r => {
    const uniqueFields = {};
    for (const key of Object.keys(r)) {
      if (key.startsWith('unique_')) uniqueFields[key] = r[key];
    }
    return {
      id: r.id,
      name: r.name,
      active: !!r.active,
      archived: archivedIds.has(r.id),
      cohort: cohortForSequenceName(r.name),
      num_steps: typeof r.num_steps === 'number' ? r.num_steps : null,
      is_performing_poorly: !!r.is_performing_poorly,
      created_at: r.created_at || null,
      ...uniqueFields,
    };
  });
}

// toMetrics(records, date, ctx) - ctx is unused here (kept for interface
// consistency with accounts.js, which does need it). Returns {rows,
// missing} rather than a bare array: a real, confirmed data quirk (one
// live sequence returned the literal string "loading" for unique_opened,
// loaded_stats:true notwithstanding - audit A6b) means non-numeric unique_*
// values are real and must be tracked, not coerced to 0 or silently
// dropped (landmine).
export function toMetrics(all) {
  // An archived sequence keeps its place in the snapshot (names, campaigns) and has none in the day's metric rows,
  // which stay what Apollo's own list of open sequences gives.
  const records = all.filter(r => !r.archived);
  const rows = [];
  const missing = [];

  rows.push({ metric_key: 'sequences_total', dim_type: 'all', dim_value: 'all', value: records.length });
  rows.push({ metric_key: 'sequences_active', dim_type: 'all', dim_value: 'all', value: records.filter(r => r.active).length });

  const uniqueKeys = new Set();
  records.forEach(r => Object.keys(r).forEach(k => { if (k.startsWith('unique_')) uniqueKeys.add(k); }));

  for (const key of uniqueKeys) {
    let allSum = 0;
    const cohortSums = {};
    for (const r of records) {
      const value = r[key];
      if (!isNumeric(value)) {
        missing.push(`sequence ${r.id} (${r.name}): ${key} = ${JSON.stringify(value)}`);
        continue;
      }
      allSum += value;
      cohortSums[r.cohort] = (cohortSums[r.cohort] || 0) + value;
      rows.push({ metric_key: key, dim_type: 'sequence', dim_value: r.id, value });
    }
    rows.push({ metric_key: key, dim_type: 'all', dim_value: 'all', value: allSum });
    for (const [cohort, sum] of Object.entries(cohortSums)) {
      rows.push({ metric_key: key, dim_type: 'cohort', dim_value: cohort, value: sum });
    }
  }

  return { rows, missing };
}
