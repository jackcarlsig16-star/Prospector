-- goals-loop-v1 · Stage 2a, second file (rulings 2026-12-22-1140 M1 + M2). 20261226 had already run when these
-- rulings arrived, so they land here and not in that file.
--
-- NOTHING IS SEEDED and nothing is backfilled: both tables start empty and both new columns start NULL.
--
-- sales_company_channels        NEW (M1) - the channels a company belongs to, as a list: one row per workspace x
--   record x channel. record_kind opportunity | target | partner + record_id (no foreign key: three tables).
--   channel_key = a ch_ key (which keys exist is the server's check). source derived (written by the channel reader
--   from vertical -> channel -> band) | typed (a member added it or the owner recategorised; typed wins and a
--   derived write never replaces it). is_primary = the one channel the company counts under where a thing counts
--   once (the rulings call it "primary"; that word is reserved in SQL). removed = a derived membership the owner
--   took off: a typed row the reader skips, so the next sync does not put it back. since = when it began.
--   note = one line, at most 140. One row per record and channel; at most one live primary per record.
-- sales_company_channel_events  NEW (M1 / M4) - one row per save of a company's channels (before / after = the
--   list as it stood and as it stands) and one per Undo. Rows are never deleted.
--   Both: members read (s5_read), every write is the server's with the service key.
-- sales_opportunities.signed_channel_key + sales_goals.signed_channel_key  NEW (M2) - the channel a signing counts
--   under, so signed and lives count once. NULL = not set (the reader falls back to the primary channel).
--
-- Idempotent: safe to run twice.
--
-- EXPECTED PROOF ROWS
--    1  table columns                  company channels=13 · events=13
--    2  sales_company_channels         rows=0 · rls=true · policies=1 (s5_read SELECT) · anon_select=false · browser_write=false
--    3  sales_company_channel_events   rows=0 · rls=true · policies=1 (s5_read SELECT) · anon_select=false · browser_write=false
--    4  rules                          unique key=1 · one primary index=1 · removed check=1 · indexes=2
--    5  signed_channel_key             columns=2 · checks=2 · set=0

BEGIN;

CREATE TABLE IF NOT EXISTS public.sales_company_channels (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  record_kind text NOT NULL CHECK (record_kind IN ('opportunity', 'target', 'partner')),
  record_id   uuid NOT NULL,
  channel_key text NOT NULL CHECK (channel_key ~ '^ch_[a-z0-9_]{1,37}$'),
  source      text NOT NULL CHECK (source IN ('derived', 'typed')),
  is_primary  boolean NOT NULL DEFAULT false,
  removed     boolean NOT NULL DEFAULT false,
  since       timestamptz NOT NULL DEFAULT now(),
  note        text CHECK (note IS NULL OR char_length(note) <= 140),
  created_by  uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_company_channels_key UNIQUE (business_id, record_kind, record_id, channel_key),
  CONSTRAINT sales_company_channels_removed_check CHECK (NOT removed OR (source = 'typed' AND NOT is_primary))
);
CREATE UNIQUE INDEX IF NOT EXISTS sales_company_channels_one_primary ON public.sales_company_channels (business_id, record_kind, record_id) WHERE is_primary AND NOT removed;
CREATE INDEX IF NOT EXISTS sales_company_channels_channel_idx ON public.sales_company_channels (business_id, channel_key);

CREATE TABLE IF NOT EXISTS public.sales_company_channel_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  record_kind text NOT NULL CHECK (record_kind IN ('opportunity', 'target', 'partner')),
  record_id   uuid NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('set', 'undo')),
  before      jsonb NOT NULL DEFAULT '[]'::jsonb,
  after       jsonb NOT NULL DEFAULT '[]'::jsonb,
  by_user     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  origin      text NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual', 'scout', 'system')),
  at          timestamptz NOT NULL DEFAULT now(),
  undone_at   timestamptz,
  undone_by   uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  undo_of     uuid REFERENCES public.sales_company_channel_events(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS sales_company_channel_events_record_idx ON public.sales_company_channel_events (business_id, record_kind, record_id, at);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['sales_company_channels', 'sales_company_channel_events'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS s5_read ON public.%I', t);
    EXECUTE format('CREATE POLICY s5_read ON public.%I FOR SELECT TO authenticated USING (public.is_member(business_id))', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.%I FROM authenticated', t);
  END LOOP;
END $$;

ALTER TABLE public.sales_opportunities ADD COLUMN IF NOT EXISTS signed_channel_key text;
ALTER TABLE public.sales_goals         ADD COLUMN IF NOT EXISTS signed_channel_key text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sales_opportunities_signed_channel_key_check') THEN
    ALTER TABLE public.sales_opportunities ADD CONSTRAINT sales_opportunities_signed_channel_key_check CHECK (signed_channel_key IS NULL OR signed_channel_key ~ '^ch_[a-z0-9_]{1,37}$');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sales_goals_signed_channel_key_check') THEN
    ALTER TABLE public.sales_goals ADD CONSTRAINT sales_goals_signed_channel_key_check CHECK (signed_channel_key IS NULL OR signed_channel_key ~ '^ch_[a-z0-9_]{1,37}$');
  END IF;
END $$;

COMMENT ON COLUMN public.sales_company_channels.is_primary IS 'the channel the company counts under where a thing counts once; at most one live primary per record';
COMMENT ON COLUMN public.sales_company_channels.removed IS 'a derived membership the owner took off: the reader skips it and the sync does not re-add it';
COMMENT ON COLUMN public.sales_opportunities.signed_channel_key IS 'the channel this signing counts under (signed and lives count once); NULL = the primary channel';
COMMENT ON COLUMN public.sales_goals.signed_channel_key IS 'the channel this signing counts under (signed and lives count once); NULL = the primary channel';

COMMIT;

SELECT 1 AS n, 'table columns' AS item,
  'company channels=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_company_channels') ||
  ' · events=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_company_channel_events') AS found
UNION ALL SELECT 2, 'sales_company_channels',
  'rows=' || (SELECT count(*) FROM public.sales_company_channels) ||
  ' · rls=' || (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.sales_company_channels'::regclass) ||
  ' · policies=' || (SELECT count(*) || coalesce(' (' || string_agg(policyname || ' ' || cmd, ', ') || ')', '') FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sales_company_channels') ||
  ' · anon_select=' || has_table_privilege('anon', 'public.sales_company_channels', 'SELECT') ||
  ' · browser_write=' || has_table_privilege('authenticated', 'public.sales_company_channels', 'INSERT, UPDATE, DELETE')
UNION ALL SELECT 3, 'sales_company_channel_events',
  'rows=' || (SELECT count(*) FROM public.sales_company_channel_events) ||
  ' · rls=' || (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.sales_company_channel_events'::regclass) ||
  ' · policies=' || (SELECT count(*) || coalesce(' (' || string_agg(policyname || ' ' || cmd, ', ') || ')', '') FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sales_company_channel_events') ||
  ' · anon_select=' || has_table_privilege('anon', 'public.sales_company_channel_events', 'SELECT') ||
  ' · browser_write=' || has_table_privilege('authenticated', 'public.sales_company_channel_events', 'INSERT, UPDATE, DELETE')
UNION ALL SELECT 4, 'rules',
  'unique key=' || (SELECT count(*) FROM pg_constraint WHERE conname = 'sales_company_channels_key') ||
  ' · one primary index=' || (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'sales_company_channels_one_primary') ||
  ' · removed check=' || (SELECT count(*) FROM pg_constraint WHERE conname = 'sales_company_channels_removed_check') ||
  ' · indexes=' || (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname IN ('sales_company_channels_channel_idx', 'sales_company_channel_events_record_idx'))
UNION ALL SELECT 5, 'signed_channel_key',
  'columns=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('sales_opportunities', 'sales_goals') AND column_name = 'signed_channel_key') ||
  ' · checks=' || (SELECT count(*) FROM pg_constraint WHERE conname IN ('sales_opportunities_signed_channel_key_check', 'sales_goals_signed_channel_key_check')) ||
  ' · set=' || ((SELECT count(*) FROM public.sales_opportunities WHERE signed_channel_key IS NOT NULL) + (SELECT count(*) FROM public.sales_goals WHERE signed_channel_key IS NOT NULL))
ORDER BY n;
