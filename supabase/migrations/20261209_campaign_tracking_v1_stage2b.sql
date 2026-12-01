-- campaign-tracking-v1 Stage 2b "plan alignment" (K1-K6, K9) - the ONE migration of the three stages.
-- Supabase SQL editor: paste -> Run. Idempotent. No existing row changes; nothing is seeded (no engine, no bucket code,
-- no verdict, no meeting source, no threshold, no bonus).
-- 1. The vertical checks admit the seven employer verticals K1 adds (fitness, retail, healthcare, tech,
--    financial_services, manufacturing, general) beside the seven they hold today - on sales_opportunities,
--    sales_targets, sales_goals, sales_plan_goals and sales_campaigns. Without this a campaign the new table files
--    under "fitness" could not be stored.
-- 2. The three record tables gain engine + engine_typed (K3a: derived in the funnel's join and stored; a typed value
--    is never overwritten by a sync) and vertical_via (K7, Stage 2: a vertical a FILL wrote says where it came from;
--    a vertical with no via is a member's typed one, as every stored vertical is today - 0 rows hold one).
-- 3. sales_campaigns gains bucket_code (K2: the plan's code a sequence name starts with), engine (K3b), verdict (K4:
--    derived, cached by the sync) and the status 'draft' (K5: a sequence built in Apollo that none of our mailboxes
--    has sent); vertical_via admits 'code'.
-- 4. sales_meeting_sources + sales_meeting_source_events (K3c): ONE typed source per meeting, wherever the meeting
--    lives (a calendar event, a logged partner touch, an employer's stage). source NULL = back to the derived engine;
--    rows are never deleted. Every change is an event (before / after, who, when, undo).
-- 5. sales_flow_events.kind admits 'engine_set' (a record's typed engine) and 'vertical_fill' (K7: a vertical filled
--    from stored data, undone through its event).
-- 6. sales_settings gains ten numbers. NULL = not typed. The three verdict thresholds fall back to the plan's own
--    figures in code and are counted in CONTACTS (people emailed); the five R6 bonuses have NO default anywhere - R6
--    stays silent until the owner types all five; the two Needs-attention numbers fall back to the plan's.
-- RLS: members read the two new tables; every write goes through /api/sales with the service key (no write policy).

-- 1 ── the vertical checks ───────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.sales_opportunities DROP CONSTRAINT IF EXISTS sales_opportunities_vertical_check;
ALTER TABLE public.sales_targets       DROP CONSTRAINT IF EXISTS sales_targets_vertical_check;
ALTER TABLE public.sales_goals         DROP CONSTRAINT IF EXISTS sales_goals_vertical_check;
ALTER TABLE public.sales_plan_goals    DROP CONSTRAINT IF EXISTS sales_plan_goals_vertical_check;
ALTER TABLE public.sales_campaigns     DROP CONSTRAINT IF EXISTS sales_campaigns_vertical_check;
ALTER TABLE public.sales_opportunities ADD CONSTRAINT sales_opportunities_vertical_check CHECK (vertical IS NULL OR vertical IN ('hospitality', 'real_estate', 'wealth_banks_credit_unions', 'government', 'brokers_consultants', 'peo_platforms', 'membership', 'fitness', 'retail', 'healthcare', 'tech', 'financial_services', 'manufacturing', 'general'));
ALTER TABLE public.sales_targets       ADD CONSTRAINT sales_targets_vertical_check       CHECK (vertical IS NULL OR vertical IN ('hospitality', 'real_estate', 'wealth_banks_credit_unions', 'government', 'brokers_consultants', 'peo_platforms', 'membership', 'fitness', 'retail', 'healthcare', 'tech', 'financial_services', 'manufacturing', 'general'));
ALTER TABLE public.sales_goals         ADD CONSTRAINT sales_goals_vertical_check         CHECK (vertical IS NULL OR vertical IN ('hospitality', 'real_estate', 'wealth_banks_credit_unions', 'government', 'brokers_consultants', 'peo_platforms', 'membership', 'fitness', 'retail', 'healthcare', 'tech', 'financial_services', 'manufacturing', 'general'));
ALTER TABLE public.sales_plan_goals    ADD CONSTRAINT sales_plan_goals_vertical_check    CHECK (vertical IS NULL OR vertical IN ('hospitality', 'real_estate', 'wealth_banks_credit_unions', 'government', 'brokers_consultants', 'peo_platforms', 'membership', 'fitness', 'retail', 'healthcare', 'tech', 'financial_services', 'manufacturing', 'general'));
ALTER TABLE public.sales_campaigns     ADD CONSTRAINT sales_campaigns_vertical_check     CHECK (vertical IS NULL OR vertical IN ('hospitality', 'real_estate', 'wealth_banks_credit_unions', 'government', 'brokers_consultants', 'peo_platforms', 'membership', 'fitness', 'retail', 'healthcare', 'tech', 'financial_services', 'manufacturing', 'general'));

-- 2 ── engine + engine_typed + vertical_via on the three record tables ──────────────────────────────────────────────
ALTER TABLE public.sales_opportunities ADD COLUMN IF NOT EXISTS engine       text;
ALTER TABLE public.sales_targets       ADD COLUMN IF NOT EXISTS engine       text;
ALTER TABLE public.sales_goals         ADD COLUMN IF NOT EXISTS engine       text;
ALTER TABLE public.sales_opportunities ADD COLUMN IF NOT EXISTS engine_typed boolean NOT NULL DEFAULT false;
ALTER TABLE public.sales_targets       ADD COLUMN IF NOT EXISTS engine_typed boolean NOT NULL DEFAULT false;
ALTER TABLE public.sales_goals         ADD COLUMN IF NOT EXISTS engine_typed boolean NOT NULL DEFAULT false;
ALTER TABLE public.sales_opportunities ADD COLUMN IF NOT EXISTS vertical_via text;
ALTER TABLE public.sales_targets       ADD COLUMN IF NOT EXISTS vertical_via text;
ALTER TABLE public.sales_goals         ADD COLUMN IF NOT EXISTS vertical_via text;
ALTER TABLE public.sales_opportunities DROP CONSTRAINT IF EXISTS sales_opportunities_engine_check;
ALTER TABLE public.sales_targets       DROP CONSTRAINT IF EXISTS sales_targets_engine_check;
ALTER TABLE public.sales_goals         DROP CONSTRAINT IF EXISTS sales_goals_engine_check;
-- visitor / outbound / partner are derived; friends_family / network / referral are typed only.
ALTER TABLE public.sales_opportunities ADD CONSTRAINT sales_opportunities_engine_check CHECK ((engine IS NULL OR engine IN ('visitor', 'outbound', 'partner', 'friends_family', 'network', 'referral')) AND (engine_typed OR engine IS NULL OR engine IN ('visitor', 'outbound', 'partner')));
ALTER TABLE public.sales_targets       ADD CONSTRAINT sales_targets_engine_check       CHECK ((engine IS NULL OR engine IN ('visitor', 'outbound', 'partner', 'friends_family', 'network', 'referral')) AND (engine_typed OR engine IS NULL OR engine IN ('visitor', 'outbound', 'partner')));
ALTER TABLE public.sales_goals         ADD CONSTRAINT sales_goals_engine_check         CHECK ((engine IS NULL OR engine IN ('visitor', 'outbound', 'partner', 'friends_family', 'network', 'referral')) AND (engine_typed OR engine IS NULL OR engine IN ('visitor', 'outbound', 'partner')));
ALTER TABLE public.sales_opportunities DROP CONSTRAINT IF EXISTS sales_opportunities_vertical_via_check;
ALTER TABLE public.sales_targets       DROP CONSTRAINT IF EXISTS sales_targets_vertical_via_check;
ALTER TABLE public.sales_goals         DROP CONSTRAINT IF EXISTS sales_goals_vertical_via_check;
-- A via only ever stands beside a vertical; a vertical with no via is the member's typed one.
ALTER TABLE public.sales_opportunities ADD CONSTRAINT sales_opportunities_vertical_via_check CHECK (vertical_via IS NULL OR (vertical IS NOT NULL AND vertical_via IN ('industry', 'naics', 'sic', 'cohort', 'campaign')));
ALTER TABLE public.sales_targets       ADD CONSTRAINT sales_targets_vertical_via_check       CHECK (vertical_via IS NULL OR (vertical IS NOT NULL AND vertical_via IN ('industry', 'naics', 'sic', 'cohort', 'campaign')));
ALTER TABLE public.sales_goals         ADD CONSTRAINT sales_goals_vertical_via_check         CHECK (vertical_via IS NULL OR (vertical IS NOT NULL AND vertical_via IN ('industry', 'naics', 'sic', 'cohort', 'campaign')));

-- 3 ── sales_campaigns: bucket code, engine, verdict, drafts ─────────────────────────────────────────────────────────
ALTER TABLE public.sales_campaigns ADD COLUMN IF NOT EXISTS bucket_code text;
ALTER TABLE public.sales_campaigns ADD COLUMN IF NOT EXISTS engine      text;
ALTER TABLE public.sales_campaigns ADD COLUMN IF NOT EXISTS verdict     text;
ALTER TABLE public.sales_campaigns DROP CONSTRAINT IF EXISTS sales_campaigns_bucket_code_check;
ALTER TABLE public.sales_campaigns DROP CONSTRAINT IF EXISTS sales_campaigns_engine_check;
ALTER TABLE public.sales_campaigns DROP CONSTRAINT IF EXISTS sales_campaigns_verdict_check;
ALTER TABLE public.sales_campaigns DROP CONSTRAINT IF EXISTS sales_campaigns_status_check;
ALTER TABLE public.sales_campaigns DROP CONSTRAINT IF EXISTS sales_campaigns_vertical_via_check;
-- The codes themselves are rows of the code table (src/constants/buckets.js); the column holds only their shape.
ALTER TABLE public.sales_campaigns ADD CONSTRAINT sales_campaigns_bucket_code_check  CHECK (bucket_code IS NULL OR bucket_code ~ '^[A-Z]{2,4}(-[A-Z]{2,4})?$');
ALTER TABLE public.sales_campaigns ADD CONSTRAINT sales_campaigns_engine_check       CHECK (engine IS NULL OR engine IN ('visitor', 'outbound', 'partner', 'friends_family', 'network', 'referral'));
ALTER TABLE public.sales_campaigns ADD CONSTRAINT sales_campaigns_verdict_check      CHECK (verdict IS NULL OR verdict IN ('scale', 'keep_testing', 'stop_or_rewrite', 'too_small', 'partial_history', 'draft'));
ALTER TABLE public.sales_campaigns ADD CONSTRAINT sales_campaigns_status_check       CHECK (status IN ('live', 'paused', 'done', 'draft'));
ALTER TABLE public.sales_campaigns ADD CONSTRAINT sales_campaigns_vertical_via_check CHECK (vertical_via IS NULL OR vertical_via IN ('code', 'majority', 'name', 'typed'));
CREATE INDEX IF NOT EXISTS sales_campaigns_bucket_idx ON public.sales_campaigns (business_id, bucket_code) WHERE bucket_code IS NOT NULL;

-- 4 ── a meeting's source ────────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.sales_meeting_sources (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id   uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  -- where the meeting lives: a calendar event (its ical uid, else its graph id), a logged partner touch (the event's
  -- id), or an employer standing at Meeting or later (the employer's id)
  meeting_table text NOT NULL CHECK (meeting_table IN ('microsoft_events', 'sales_partner_events', 'sales_opportunities')),
  meeting_id    text NOT NULL CHECK (length(meeting_id) BETWEEN 1 AND 300),
  source        text CHECK (source IS NULL OR source IN ('visitor', 'outbound', 'partner', 'friends_family', 'network', 'referral')),
  typed_by      uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  typed_at      timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_meeting_sources_meeting_key UNIQUE (business_id, meeting_table, meeting_id)
);
CREATE TABLE IF NOT EXISTS public.sales_meeting_source_events (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id       uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  meeting_source_id uuid NOT NULL REFERENCES public.sales_meeting_sources(id) ON DELETE CASCADE,
  kind              text NOT NULL CHECK (kind IN ('set', 'clear', 'undo')),
  before            jsonb NOT NULL DEFAULT '{}'::jsonb,
  after             jsonb NOT NULL DEFAULT '{}'::jsonb,
  by_user           uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  at                timestamptz NOT NULL DEFAULT now(),
  undone_at         timestamptz,
  undone_by         uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  undo_of           uuid REFERENCES public.sales_meeting_source_events(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS sales_meeting_source_events_source_idx ON public.sales_meeting_source_events (business_id, meeting_source_id, at);

ALTER TABLE public.sales_meeting_sources       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_meeting_source_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS s5_read ON public.sales_meeting_sources;
DROP POLICY IF EXISTS s5_read ON public.sales_meeting_source_events;
CREATE POLICY s5_read ON public.sales_meeting_sources       FOR SELECT TO authenticated USING (public.is_member(business_id));
CREATE POLICY s5_read ON public.sales_meeting_source_events FOR SELECT TO authenticated USING (public.is_member(business_id));
REVOKE ALL ON public.sales_meeting_sources       FROM anon;
REVOKE ALL ON public.sales_meeting_source_events FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.sales_meeting_sources       FROM authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.sales_meeting_source_events FROM authenticated;

-- 5 ── the record events a typed engine and a filled vertical write ─────────────────────────────────────────────────
ALTER TABLE public.sales_flow_events DROP CONSTRAINT IF EXISTS sales_flow_events_kind_check;
ALTER TABLE public.sales_flow_events ADD CONSTRAINT sales_flow_events_kind_check
  CHECK (kind IN ('deprioritize', 'bring_back', 'fit_set', 'assign', 'reply_move', 'meeting_move', 'they_replied', 'pin', 'pin_renew', 'unpin', 'restamp', 'call_link', 'call_unlink', 'funnel_check', 'vertical_set', 'engine_set', 'vertical_fill', 'undo'));

-- 6 ── the numbers the rules read (Settings > Funnel model) ──────────────────────────────────────────────────────────
-- Verdict (K4), unit = CONTACTS (people emailed). NULL = the plan's figure in code: under 100 contacts is too small;
-- 1 reply per 100 contacts or better is scale; 300 contacts or more below that rate is stop or rewrite.
ALTER TABLE public.sales_settings ADD COLUMN IF NOT EXISTS campaign_verdict_min_contacts     int     CHECK (campaign_verdict_min_contacts     IS NULL OR campaign_verdict_min_contacts     BETWEEN 1 AND 100000);
ALTER TABLE public.sales_settings ADD COLUMN IF NOT EXISTS campaign_verdict_replies_per_100  numeric CHECK (campaign_verdict_replies_per_100  IS NULL OR (campaign_verdict_replies_per_100 > 0 AND campaign_verdict_replies_per_100 <= 100));
ALTER TABLE public.sales_settings ADD COLUMN IF NOT EXISTS campaign_verdict_stop_contacts    int     CHECK (campaign_verdict_stop_contacts    IS NULL OR campaign_verdict_stop_contacts    BETWEEN 1 AND 100000);
-- R6's evidence bonuses (K6), in points. NO default: R6 says "bonuses not set" until all five hold a number.
ALTER TABLE public.sales_settings ADD COLUMN IF NOT EXISTS campaign_bonus_proven       int CHECK (campaign_bonus_proven       IS NULL OR campaign_bonus_proven       BETWEEN -100 AND 100);
ALTER TABLE public.sales_settings ADD COLUMN IF NOT EXISTS campaign_bonus_untested     int CHECK (campaign_bonus_untested     IS NULL OR campaign_bonus_untested     BETWEEN -100 AND 100);
ALTER TABLE public.sales_settings ADD COLUMN IF NOT EXISTS campaign_bonus_too_little   int CHECK (campaign_bonus_too_little   IS NULL OR campaign_bonus_too_little   BETWEEN -100 AND 100);
ALTER TABLE public.sales_settings ADD COLUMN IF NOT EXISTS campaign_bonus_keep_testing int CHECK (campaign_bonus_keep_testing IS NULL OR campaign_bonus_keep_testing BETWEEN -100 AND 100);
ALTER TABLE public.sales_settings ADD COLUMN IF NOT EXISTS campaign_bonus_not_working  int CHECK (campaign_bonus_not_working  IS NULL OR campaign_bonus_not_working  BETWEEN -100 AND 100);
-- Needs attention (K9), in days. NULL = the default in code: visitors of the last 7 days; untouched for 2 days (48 h).
ALTER TABLE public.sales_settings ADD COLUMN IF NOT EXISTS visitor_window_days    int CHECK (visitor_window_days    IS NULL OR visitor_window_days    BETWEEN 1 AND 90);
ALTER TABLE public.sales_settings ADD COLUMN IF NOT EXISTS visitor_untouched_days int CHECK (visitor_untouched_days IS NULL OR visitor_untouched_days BETWEEN 1 AND 90);

-- Proof (expected: 1 = 5 · 0 · 2 = 9 · 0 · 3 = 3 · true · true · true · 0 · 4 = 2 · 2 · SELECT · 5 = true · true ·
-- 6 = 10 · 0 · 7 = false · false · 8 = 16 · 0 · 0).
SELECT 1 AS n, 'vertical checks that admit fitness and general · old seven-only checks left behind' AS what, (SELECT count(*)::text FROM pg_constraint WHERE conname IN ('sales_opportunities_vertical_check', 'sales_targets_vertical_check', 'sales_goals_vertical_check', 'sales_plan_goals_vertical_check', 'sales_campaigns_vertical_check') AND pg_get_constraintdef(oid) LIKE '%''fitness''%' AND pg_get_constraintdef(oid) LIKE '%''general''%')
          || ' · ' || (SELECT count(*)::text FROM pg_constraint WHERE contype = 'c' AND conrelid IN ('public.sales_opportunities'::regclass, 'public.sales_targets'::regclass, 'public.sales_goals'::regclass, 'public.sales_plan_goals'::regclass, 'public.sales_campaigns'::regclass) AND pg_get_constraintdef(oid) LIKE '%''peo_platforms''%' AND pg_get_constraintdef(oid) NOT LIKE '%''fitness''%') AS value
UNION ALL
SELECT 2, 'record columns (engine, engine_typed, vertical_via x 3) · values set', (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('sales_opportunities', 'sales_targets', 'sales_goals') AND column_name IN ('engine', 'engine_typed', 'vertical_via'))
          || ' · ' || ((SELECT count(*) FROM public.sales_opportunities WHERE engine IS NOT NULL OR engine_typed OR vertical_via IS NOT NULL) + (SELECT count(*) FROM public.sales_targets WHERE engine IS NOT NULL OR engine_typed OR vertical_via IS NOT NULL) + (SELECT count(*) FROM public.sales_goals WHERE engine IS NOT NULL OR engine_typed OR vertical_via IS NOT NULL))::text
UNION ALL
SELECT 3, 'campaign columns · status admits draft · via admits code · verdict check · old status checks left behind', (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_campaigns' AND column_name IN ('bucket_code', 'engine', 'verdict'))
          || ' · ' || (SELECT (pg_get_constraintdef(oid) LIKE '%''draft''%')::text FROM pg_constraint WHERE conname = 'sales_campaigns_status_check')
          || ' · ' || (SELECT (pg_get_constraintdef(oid) LIKE '%''code''%')::text FROM pg_constraint WHERE conname = 'sales_campaigns_vertical_via_check')
          || ' · ' || (SELECT (pg_get_constraintdef(oid) LIKE '%''stop_or_rewrite''%')::text FROM pg_constraint WHERE conname = 'sales_campaigns_verdict_check')
          || ' · ' || (SELECT count(*)::text FROM pg_constraint WHERE contype = 'c' AND conrelid = 'public.sales_campaigns'::regclass AND pg_get_constraintdef(oid) LIKE '%''paused''%' AND pg_get_constraintdef(oid) NOT LIKE '%''draft''%')
UNION ALL
SELECT 4, 'meeting tables · policies', (SELECT count(*)::text FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('sales_meeting_sources', 'sales_meeting_source_events'))
          || ' · ' || (SELECT count(*) || ' · ' || string_agg(DISTINCT cmd, ',') FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('sales_meeting_sources', 'sales_meeting_source_events'))
UNION ALL
SELECT 5, 'flow events admit engine_set · vertical_fill', (SELECT (pg_get_constraintdef(oid) LIKE '%''engine_set''%')::text || ' · ' || (pg_get_constraintdef(oid) LIKE '%''vertical_fill''%')::text FROM pg_constraint WHERE conname = 'sales_flow_events_kind_check')
UNION ALL
SELECT 6, 'settings columns · rows with one set', (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_settings' AND column_name IN ('campaign_verdict_min_contacts', 'campaign_verdict_replies_per_100', 'campaign_verdict_stop_contacts', 'campaign_bonus_proven', 'campaign_bonus_untested', 'campaign_bonus_too_little', 'campaign_bonus_keep_testing', 'campaign_bonus_not_working', 'visitor_window_days', 'visitor_untouched_days'))
          || ' · ' || (SELECT count(*)::text FROM public.sales_settings WHERE campaign_verdict_min_contacts IS NOT NULL OR campaign_verdict_replies_per_100 IS NOT NULL OR campaign_verdict_stop_contacts IS NOT NULL OR campaign_bonus_proven IS NOT NULL OR campaign_bonus_untested IS NOT NULL OR campaign_bonus_too_little IS NOT NULL OR campaign_bonus_keep_testing IS NOT NULL OR campaign_bonus_not_working IS NOT NULL OR visitor_window_days IS NOT NULL OR visitor_untouched_days IS NOT NULL)
UNION ALL
SELECT 7, 'a member may insert a meeting source · anon may read one', has_table_privilege('authenticated', 'public.sales_meeting_sources', 'INSERT')::text || ' · ' || has_table_privilege('anon', 'public.sales_meeting_sources', 'SELECT')::text
UNION ALL
SELECT 8, 'campaigns · drafts · meeting sources', (SELECT count(*)::text FROM public.sales_campaigns) || ' · ' || (SELECT count(*)::text FROM public.sales_campaigns WHERE status = 'draft') || ' · ' || (SELECT count(*)::text FROM public.sales_meeting_sources)
ORDER BY n;
