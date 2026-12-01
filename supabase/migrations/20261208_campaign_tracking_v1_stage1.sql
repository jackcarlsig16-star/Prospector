-- campaign-tracking-v1 Stage 1 (K1, K2, K5) - a campaign is an Apollo sequence Prospector has seen in its own data.
-- Supabase SQL editor: paste -> Run. Idempotent. No existing row changes; nothing is seeded (no campaign, no threshold).
-- 1. sales_campaigns: ONE row per sequence per workspace. The name is Apollo's (read from the sequences snapshot the
--    sync already stores - never a new Apollo call). vertical / kind / owner are derived by the sync and may be typed;
--    the *_typed flag says a member set it, and a typed value is never overwritten by a later sync. status is what the
--    last sync saw. Rows are archived, never deleted. No address is stored here: the owner is a member id.
--    NOT sales_outreach_campaigns (seif-campaign-v1: campaigns Prospector itself schedules) - a different thing.
-- 2. sales_campaign_events: every change to a campaign (the todo-events shape: before / after, who, when, undo). The
--    sync's own writes carry by_user NULL.
-- 3. sales_settings gains the four numbers the campaign rules read (K1 "live" window, K5 thresholds). NULL = the
--    shipped default in code; the owner sets them in Settings > Funnel model. No row is written here.
-- RLS: members read both new tables; every write goes through /api/sales with the service key (no write policy).

CREATE TABLE IF NOT EXISTS public.sales_campaigns (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id    uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  sequence_id    text NOT NULL CHECK (length(sequence_id) BETWEEN 1 AND 80),
  name           text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 300),
  vertical       text CHECK (vertical IS NULL OR vertical IN ('hospitality', 'real_estate', 'wealth_banks_credit_unions', 'government', 'brokers_consultants', 'peo_platforms', 'membership')),
  vertical_via   text CHECK (vertical_via IS NULL OR vertical_via IN ('majority', 'name', 'typed')),
  vertical_typed boolean NOT NULL DEFAULT false,
  kind           text CHECK (kind IS NULL OR kind IN ('employer', 'partner', 'mixed')),
  kind_typed     boolean NOT NULL DEFAULT false,
  owner_user_id  uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  owner_typed    boolean NOT NULL DEFAULT false,
  angle          text CHECK (angle IS NULL OR length(angle) <= 140),
  started_on     date,
  last_sent_on   date,
  status         text NOT NULL DEFAULT 'done' CHECK (status IN ('live', 'paused', 'done')),
  status_typed   boolean NOT NULL DEFAULT false,
  goal_id        uuid REFERENCES public.sales_plan_goals(id) ON DELETE SET NULL,
  note           text CHECK (note IS NULL OR length(note) <= 300),
  archived_at    timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_campaigns_sequence_key UNIQUE (business_id, sequence_id),
  CONSTRAINT sales_campaigns_vertical_pair_check CHECK ((vertical IS NULL) = (vertical_via IS NULL)),
  -- typed <=> via 'typed'; the one exception is a member typing "unclassified" (typed, no vertical, no via)
  CONSTRAINT sales_campaigns_vertical_typed_check CHECK (vertical_typed = (vertical_via IS NOT DISTINCT FROM 'typed') OR (vertical_typed AND vertical IS NULL)),
  CONSTRAINT sales_campaigns_sent_check CHECK (started_on IS NULL OR last_sent_on IS NULL OR started_on <= last_sent_on)
);
CREATE INDEX IF NOT EXISTS sales_campaigns_vertical_idx ON public.sales_campaigns (business_id, vertical) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS sales_campaigns_goal_idx     ON public.sales_campaigns (goal_id) WHERE goal_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.sales_campaign_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  campaign_id uuid NOT NULL REFERENCES public.sales_campaigns(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('create', 'sync', 'vertical', 'kind', 'owner', 'angle', 'goal', 'status', 'note', 'archive', 'restore', 'undo')),
  before      jsonb NOT NULL DEFAULT '{}'::jsonb,
  after       jsonb NOT NULL DEFAULT '{}'::jsonb,
  note        text CHECK (note IS NULL OR length(note) <= 300),
  by_user     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  at          timestamptz NOT NULL DEFAULT now(),
  undone_at   timestamptz,
  undone_by   uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  undo_of     uuid REFERENCES public.sales_campaign_events(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS sales_campaign_events_campaign_idx ON public.sales_campaign_events (business_id, campaign_id, at);

ALTER TABLE public.sales_campaigns       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_campaign_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS s5_read ON public.sales_campaigns;
DROP POLICY IF EXISTS s5_read ON public.sales_campaign_events;
CREATE POLICY s5_read ON public.sales_campaigns       FOR SELECT TO authenticated USING (public.is_member(business_id));
CREATE POLICY s5_read ON public.sales_campaign_events FOR SELECT TO authenticated USING (public.is_member(business_id));
REVOKE ALL ON public.sales_campaigns       FROM anon;
REVOKE ALL ON public.sales_campaign_events FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.sales_campaigns       FROM authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.sales_campaign_events FROM authenticated;

-- The numbers the campaign rules read. NULL = the default in code (REVISABLE there): live = a send in the last 14 days;
-- R3 needs 50 people before a rate is relied on; R4 fires after 60 quiet days; R1 compares with the 50th percentile
-- (the median) of the verticals' known audience.
ALTER TABLE public.sales_settings ADD COLUMN IF NOT EXISTS campaign_live_days    int CHECK (campaign_live_days    IS NULL OR campaign_live_days    BETWEEN 1 AND 180);
ALTER TABLE public.sales_settings ADD COLUMN IF NOT EXISTS campaign_min_people   int CHECK (campaign_min_people   IS NULL OR campaign_min_people   BETWEEN 1 AND 100000);
ALTER TABLE public.sales_settings ADD COLUMN IF NOT EXISTS campaign_quiet_days   int CHECK (campaign_quiet_days   IS NULL OR campaign_quiet_days   BETWEEN 1 AND 730);
ALTER TABLE public.sales_settings ADD COLUMN IF NOT EXISTS campaign_audience_pct int CHECK (campaign_audience_pct IS NULL OR campaign_audience_pct BETWEEN 0 AND 100);

-- Proof (expected: 1 = 2 · 2 = 2 · SELECT · 3 = 4 · 0 · 4 = true · 5 = false · false · 6 = 0).
SELECT 1 AS n, 'tables' AS what, (SELECT count(*)::text FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('sales_campaigns', 'sales_campaign_events')) AS value
UNION ALL
SELECT 2, 'policies', (SELECT count(*) || ' · ' || string_agg(DISTINCT cmd, ',') FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('sales_campaigns', 'sales_campaign_events'))
UNION ALL
SELECT 3, 'threshold columns · rows with one set', (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_settings' AND column_name IN ('campaign_live_days', 'campaign_min_people', 'campaign_quiet_days', 'campaign_audience_pct'))
          || ' · ' || (SELECT count(*)::text FROM public.sales_settings WHERE campaign_live_days IS NOT NULL OR campaign_min_people IS NOT NULL OR campaign_quiet_days IS NOT NULL OR campaign_audience_pct IS NOT NULL)
UNION ALL
SELECT 4, 'one campaign per sequence per workspace', (SELECT (count(*) = 1)::text FROM pg_constraint WHERE conname = 'sales_campaigns_sequence_key' AND contype = 'u')
UNION ALL
SELECT 5, 'a member may insert · anon may read', has_table_privilege('authenticated', 'public.sales_campaigns', 'INSERT')::text || ' · ' || has_table_privilege('anon', 'public.sales_campaigns', 'SELECT')::text
UNION ALL
SELECT 6, 'rows', ((SELECT count(*) FROM public.sales_campaigns) + (SELECT count(*) FROM public.sales_campaign_events))::text
ORDER BY n;
