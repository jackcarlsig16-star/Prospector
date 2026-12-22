import { selectAllPages } from '../lib/selectAllPages.js';
import { channelTable } from '../../src/utils/categoryScorecard.js';

// category-scorecard-v1 Stage 4b - the ONE loader of a workspace's channels (sales_channels): the rows the owner typed
// on Settings › Plan › Channels, in their order. Nothing is ever written here and nothing is seeded: a workspace with
// no row has no channel, and every company reports under Uncategorised.
export const CHANNELS_PENDING_ERROR = 'Run supabase/migrations/20261224_category_scorecard_v1_stage4.sql first (the channel tables are not set up)';
export const channelsMissing = e => /sales_channel|channel_key/.test(String(e?.message || '')) && (['42P01', 'PGRST205', '42703'].includes(e?.code) || /does not exist|schema cache/.test(String(e?.message || '')));
const num = v => (v == null ? null : Number(v));
export const channelRow = r => ({
  id: r.id, key: r.key, name: r.name, kind: r.kind, headcount_min: r.headcount_min ?? null, headcount_max: r.headcount_max ?? null, default_band: !!r.default_band,
  lives_via_channel: num(r.lives_via_channel), lives_basis: r.lives_basis || null, sort: r.sort ?? 0, archived: !!r.archived_at,
  lives_target: num(r.lives_target), share: num(r.share), deal_size: num(r.deal_size), meetings_per_week: num(r.meetings_per_week), owner_user_id: r.owner_user_id || null, counts_as: r.counts_as || null,
  eoy_goal_count: num(r.eoy_goal_count), eoy_goal_label: r.eoy_goal_label || null, status: r.status || 'planned', parent_key: r.parent_key || null,
  updated_at: r.updated_at || null,
});

export async function loadChannels(supabase, businessId) {
  try { return channelTable((await selectAllPages(() => supabase.from('sales_channels').select('*').eq('business_id', businessId).order('sort').order('key'))).map(channelRow)); }
  catch (e) { if (channelsMissing(e)) return channelTable([]); throw e; }
}
