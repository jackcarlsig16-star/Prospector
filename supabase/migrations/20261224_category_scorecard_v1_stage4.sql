-- category-scorecard-v1 Stage 4a (REVISION 4: D1, D2, D4) + goals-loop-v1 D2's per-channel columns (rulings
-- 2026-12-21-2100 NEXT: one migration serves both specs).
-- Run in: Supabase Dashboard -> SQL Editor -> New query -> paste -> Run. Idempotent. Two empty tables, one
-- sales_verticals column with no value set, two column comments.
-- NOTHING IS SEEDED: no channel row, no headcount band, no default band, no lives figure, no vertical -> channel
-- mapping, no owner. No existing value changes and nothing is backfilled: the owner types the channel rows on
-- Settings > Plan > Channels and picks each vertical's channel on Settings > Verticals.
--
-- sales_channels          NEW - a channel is a row the owner defines: where lives come from in the plan. key = the
--   stable id the category tables store (never changes; 'uncategorised' is the reader's own and no row may take it);
--   name may change and is what the targets CSV's category column is matched to, so two live rows cannot share one.
--   kind employer | partner. headcount_min / headcount_max = an employer channel's band (min <= headcount < max; NULL
--   = open on that side); default_band = the one live employer channel a company with no headcount falls into. A
--   partner channel carries no band. lives_via_channel + lives_basis (D4) = the modelled lives a signed partner of
--   this channel stands for and the one line that says where the figure comes from; a vertical's own two columns
--   (Stage 1) override it when typed. Archived, never deleted.
--   The six goals-loop-v1 D2 columns, all NULL = not typed, nothing reads them yet:
--     lives_target       the channel's lives for the year
--     share              the channel's part of the year's lives, as a fraction 0 to 1
--     deal_size          lives per deal (deals needed = lives / deal_size is printed, never stored)
--     meetings_per_week  first meetings a week
--     owner_user_id      the member who owns the channel
--     counts_as          employer | member
-- sales_channel_events    NEW - every change to a channel (before / after, who, when, undo); rows are never deleted.
--   Both: members read (s5_read, as sales_verticals), every write is the server's with the service key.
-- sales_verticals.channel_key  NEW - the channel this vertical belongs to. A key's shape; which keys exist is the
--   server's check against sales_channels. NULL = reports under Uncategorised.
-- sales_category_weekly_targets.vertical_key / sales_category_weekly_actuals.vertical_key - a COMMENT only: the
--   column holds the channel key since REVISION 4. No rename, no row changes.

BEGIN;

CREATE TABLE IF NOT EXISTS public.sales_channels (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id       uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  key               text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{1,39}$' AND key NOT IN ('uncategorised', 'all', 'employer', 'partner', 'other')),
  name              text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  kind              text NOT NULL CHECK (kind IN ('employer', 'partner')),
  headcount_min     int  CHECK (headcount_min IS NULL OR headcount_min >= 0),
  headcount_max     int  CHECK (headcount_max IS NULL OR headcount_max > 0),
  default_band      boolean NOT NULL DEFAULT false,
  lives_via_channel numeric CHECK (lives_via_channel IS NULL OR lives_via_channel >= 0),
  lives_basis       text CHECK (lives_basis IS NULL OR char_length(lives_basis) <= 140),
  sort              int  NOT NULL DEFAULT 0,
  archived_at       timestamptz,
  lives_target      numeric CHECK (lives_target IS NULL OR lives_target >= 0),
  share             numeric CHECK (share IS NULL OR (share >= 0 AND share <= 1)),
  deal_size         numeric CHECK (deal_size IS NULL OR deal_size > 0),
  meetings_per_week numeric CHECK (meetings_per_week IS NULL OR meetings_per_week >= 0),
  owner_user_id     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  counts_as         text CHECK (counts_as IS NULL OR counts_as IN ('employer', 'member')),
  created_by        uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_channels_key_key UNIQUE (business_id, key),
  CONSTRAINT sales_channels_band_order_check CHECK (headcount_min IS NULL OR headcount_max IS NULL OR headcount_max > headcount_min),
  CONSTRAINT sales_channels_band_kind_check CHECK (kind = 'employer' OR (headcount_min IS NULL AND headcount_max IS NULL AND NOT default_band))
);
-- The targets CSV names a channel by its name, so a name stands for one live channel per workspace.
CREATE UNIQUE INDEX IF NOT EXISTS sales_channels_name_idx ON public.sales_channels (business_id, lower(btrim(name))) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS sales_channels_default_band_idx ON public.sales_channels (business_id) WHERE default_band AND archived_at IS NULL;

CREATE TABLE IF NOT EXISTS public.sales_channel_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  channel_id  uuid NOT NULL REFERENCES public.sales_channels(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('create', 'edit', 'reorder', 'archive', 'restore', 'undo')),
  before      jsonb NOT NULL DEFAULT '{}'::jsonb,
  after       jsonb NOT NULL DEFAULT '{}'::jsonb,
  by_user     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  origin      text NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual', 'scout', 'system')),
  at          timestamptz NOT NULL DEFAULT now(),
  undone_at   timestamptz,
  undone_by   uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  undo_of     uuid REFERENCES public.sales_channel_events(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS sales_channel_events_channel_idx ON public.sales_channel_events (business_id, channel_id, at);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['sales_channels', 'sales_channel_events'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS s5_read ON public.%I', t);
    EXECUTE format('CREATE POLICY s5_read ON public.%I FOR SELECT TO authenticated USING (public.is_member(business_id))', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.%I FROM authenticated', t);
  END LOOP;
END $$;

ALTER TABLE public.sales_verticals
  ADD COLUMN IF NOT EXISTS channel_key text CHECK (channel_key IS NULL OR channel_key ~ '^[a-z][a-z0-9_]{1,39}$');

COMMENT ON COLUMN public.sales_category_weekly_targets.vertical_key IS 'the category key = channel key since REV 4';
COMMENT ON COLUMN public.sales_category_weekly_actuals.vertical_key IS 'the category key = channel key since REV 4';

COMMIT;

-- Proof. Expected, 7 rows:
--   1  table columns          channels=21 · events=12
--   2  sales_channels         rows=0 · rls=true · policies=1 (s5_read SELECT) · anon_select=false · browser_write=false
--   3  sales_channel_events   rows=0 · rls=true · policies=1 (s5_read SELECT) · anon_select=false · browser_write=false
--   4  goals-loop columns     6 · nullable=6
--   5  keys                   1 · 2 · 1 · 2   (the unique key · the name + default-band indexes · the events index · the two band checks)
--   6  sales_verticals        channel_key=1 · total=21 · rows with a channel=0
--   7  column comments        2
SELECT 1 AS n, 'table columns' AS item,
  'channels=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_channels') ||
  ' · events=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_channel_events') AS found
UNION ALL SELECT 2, 'sales_channels',
  'rows=' || (SELECT count(*) FROM public.sales_channels) ||
  ' · rls=' || (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.sales_channels'::regclass) ||
  ' · policies=' || (SELECT count(*) || coalesce(' (' || string_agg(policyname || ' ' || cmd, ', ') || ')', '') FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sales_channels') ||
  ' · anon_select=' || has_table_privilege('anon', 'public.sales_channels', 'SELECT') ||
  ' · browser_write=' || has_table_privilege('authenticated', 'public.sales_channels', 'INSERT, UPDATE, DELETE')
UNION ALL SELECT 3, 'sales_channel_events',
  'rows=' || (SELECT count(*) FROM public.sales_channel_events) ||
  ' · rls=' || (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.sales_channel_events'::regclass) ||
  ' · policies=' || (SELECT count(*) || coalesce(' (' || string_agg(policyname || ' ' || cmd, ', ') || ')', '') FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sales_channel_events') ||
  ' · anon_select=' || has_table_privilege('anon', 'public.sales_channel_events', 'SELECT') ||
  ' · browser_write=' || has_table_privilege('authenticated', 'public.sales_channel_events', 'INSERT, UPDATE, DELETE')
UNION ALL SELECT 4, 'goals-loop columns',
  (SELECT count(*) || ' · nullable=' || count(*) FILTER (WHERE is_nullable = 'YES') FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_channels' AND column_name IN ('lives_target', 'share', 'deal_size', 'meetings_per_week', 'owner_user_id', 'counts_as'))
UNION ALL SELECT 5, 'keys',
  (SELECT count(*) FROM pg_constraint WHERE conname = 'sales_channels_key_key') || ' · ' ||
  (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname IN ('sales_channels_name_idx', 'sales_channels_default_band_idx')) || ' · ' ||
  (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'sales_channel_events_channel_idx') || ' · ' ||
  (SELECT count(*) FROM pg_constraint WHERE conname IN ('sales_channels_band_order_check', 'sales_channels_band_kind_check'))
UNION ALL SELECT 6, 'sales_verticals',
  'channel_key=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_verticals' AND column_name = 'channel_key') ||
  ' · total=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_verticals') ||
  ' · rows with a channel=' || (SELECT count(*) FROM public.sales_verticals WHERE channel_key IS NOT NULL)
UNION ALL SELECT 7, 'column comments',
  (SELECT count(*)::text FROM pg_attribute a WHERE a.attrelid IN ('public.sales_category_weekly_targets'::regclass, 'public.sales_category_weekly_actuals'::regclass) AND a.attname = 'vertical_key' AND col_description(a.attrelid, a.attnum) = 'the category key = channel key since REV 4')
ORDER BY 1;
