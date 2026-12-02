-- facade-v1 Stage 0 (P9 "every sales_settings write leaves an event row" + J-4 page_open telemetry, default YES).
-- Amended by the rulings of Dec 2 7:15 AM (inbox/2026-12-02-0715-facade-v1-stage0-migration-rulings.txt): table_name
-- beside key (3), the retention as a settings row (6). The first version of this file already ran on Dec 2 (proof
-- 6/6, both tables empty); this one is safe over it and safe on a clean database.
-- Run in: Supabase Dashboard -> SQL Editor -> New query -> paste -> Run. Idempotent. Two empty tables and one
-- settings column with a default; no existing value changes, nothing is seeded, nothing is backfilled
-- (sales_settings kept no history).
--
-- sales_settings_events  NEW - one row per settings KEY changed: table_name = the settings table it lives in
--   ('sales_settings' for every Stage 0 write; Stage 5 logs sales_team_email_settings and the mailbox map here too),
--   key = the column name, old_value / new_value = the value before and after as jsonb (SQL NULL = not set). A save
--   that changes three keys writes three rows under one batch_id. The shape of sales_todo_events otherwise: an Undo
--   adds an 'undo' row and stamps the original, rows are never deleted. Members read (s5_read), every write is the
--   server's with the service key. Recipients keep their own log (sales_team_email_changes).
-- sales_page_events      NEW - one row per nav click: kind 'page_open', tab + view = the nav ids of
--   src/utils/salesNav.js (lower-case ids, never a URL, a record name or typed text), user_id = the member, at.
--   Nothing else is held. SERVER-ONLY: RLS on with NO policy and no grant to the browser roles - one member cannot
--   read another's clicks from the browser; the owner reads counts through a route, never rows.
-- sales_settings.page_events_retention_days  NEW - how long a page row is kept, default 90, owner-editable. The
--   server reads it when it writes a page row and deletes that workspace's older rows then (there is no database
--   job). Only sales_page_events rows are ever deleted this way - they are telemetry; auth_events are untouched.

BEGIN;

CREATE TABLE IF NOT EXISTS public.sales_settings_events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id   uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  table_name    text NOT NULL DEFAULT 'sales_settings' CHECK (table_name ~ '^[a-z][a-z0-9_]{0,62}$'),
  key           text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{0,79}$'),
  kind          text NOT NULL DEFAULT 'set' CHECK (kind IN ('set', 'undo')),
  old_value     jsonb,
  new_value     jsonb,
  actor_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  origin        text NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual', 'scout', 'system')),
  batch_id      uuid,
  at            timestamptz NOT NULL DEFAULT now(),
  undone_at     timestamptz,
  undone_by     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  undo_of       uuid REFERENCES public.sales_settings_events(id) ON DELETE SET NULL
);
-- Every column again, one by one: a table an earlier version of this file made gains whatever it lacks; a column
-- already there is skipped whole (its type, default and check are left as they are).
ALTER TABLE public.sales_settings_events
  ADD COLUMN IF NOT EXISTS id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS business_id   uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS table_name    text NOT NULL DEFAULT 'sales_settings' CHECK (table_name ~ '^[a-z][a-z0-9_]{0,62}$'),
  ADD COLUMN IF NOT EXISTS key           text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{0,79}$'),
  ADD COLUMN IF NOT EXISTS kind          text NOT NULL DEFAULT 'set' CHECK (kind IN ('set', 'undo')),
  ADD COLUMN IF NOT EXISTS old_value     jsonb,
  ADD COLUMN IF NOT EXISTS new_value     jsonb,
  ADD COLUMN IF NOT EXISTS actor_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS origin        text NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual', 'scout', 'system')),
  ADD COLUMN IF NOT EXISTS batch_id      uuid,
  ADD COLUMN IF NOT EXISTS at            timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS undone_at     timestamptz,
  ADD COLUMN IF NOT EXISTS undone_by     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS undo_of       uuid REFERENCES public.sales_settings_events(id) ON DELETE SET NULL;
DROP INDEX IF EXISTS public.sales_settings_events_key_idx;
CREATE INDEX IF NOT EXISTS sales_settings_events_key_idx   ON public.sales_settings_events (business_id, table_name, key, at DESC);
CREATE INDEX IF NOT EXISTS sales_settings_events_batch_idx ON public.sales_settings_events (business_id, batch_id) WHERE batch_id IS NOT NULL;
ALTER TABLE public.sales_settings_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS s5_read ON public.sales_settings_events;
CREATE POLICY s5_read ON public.sales_settings_events FOR SELECT TO authenticated USING (public.is_member(business_id));
REVOKE ALL ON public.sales_settings_events FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.sales_settings_events FROM authenticated;

CREATE TABLE IF NOT EXISTS public.sales_page_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind        text NOT NULL DEFAULT 'page_open' CHECK (kind IN ('page_open')),
  tab         text NOT NULL CHECK (tab ~ '^[a-z][a-z0-9_-]{0,39}$'),
  view        text CHECK (view IS NULL OR view ~ '^[a-z][a-z0-9_-]{0,39}$'),
  at          timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.sales_page_events
  ADD COLUMN IF NOT EXISTS id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS user_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS kind        text NOT NULL DEFAULT 'page_open' CHECK (kind IN ('page_open')),
  ADD COLUMN IF NOT EXISTS tab         text NOT NULL CHECK (tab ~ '^[a-z][a-z0-9_-]{0,39}$'),
  ADD COLUMN IF NOT EXISTS view        text CHECK (view IS NULL OR view ~ '^[a-z][a-z0-9_-]{0,39}$'),
  ADD COLUMN IF NOT EXISTS at          timestamptz NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS sales_page_events_at_idx ON public.sales_page_events (business_id, at DESC);
ALTER TABLE public.sales_page_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS s5_read ON public.sales_page_events;
REVOKE ALL ON public.sales_page_events FROM anon;
REVOKE ALL ON public.sales_page_events FROM authenticated;

ALTER TABLE public.sales_settings
  ADD COLUMN IF NOT EXISTS page_events_retention_days int NOT NULL DEFAULT 90 CHECK (page_events_retention_days BETWEEN 1 AND 730);

COMMIT;

-- Proof. Expected, 8 rows (rows=0 until Stage 0 ships; a later re-run shows the rows written since):
--   1  sales_settings_events columns   14
--   2  sales_page_events columns       7
--   3  sales_settings_events           rows=0 · rls=true · policies=1 (s5_read SELECT) · anon_select=false · browser_write=false
--   4  sales_page_events               rows=0 · rls=true · policies=0 · anon_select=false · browser_select=false · browser_write=false
--   5  indexes                         3
--   6  table_name                      text · not null · default 'sales_settings' · the index leads business_id, table_name, key
--   7  page_events_retention_days      N · N   (sales_settings rows · rows at 90; N was 1 on Dec 2)
--   8  events checks                   table_name=1 · key=1 · retention=1
SELECT 1 AS n, 'sales_settings_events columns' AS item, (SELECT count(*)::text FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'sales_settings_events') AS found
UNION ALL SELECT 2, 'sales_page_events columns', (SELECT count(*)::text FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'sales_page_events')
UNION ALL SELECT 3, 'sales_settings_events',
  'rows=' || (SELECT count(*) FROM public.sales_settings_events) ||
  ' · rls=' || (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.sales_settings_events'::regclass) ||
  ' · policies=' || (SELECT count(*) || coalesce(' (' || string_agg(policyname || ' ' || cmd, ', ') || ')', '') FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'sales_settings_events') ||
  ' · anon_select=' || has_table_privilege('anon', 'public.sales_settings_events', 'SELECT') ||
  ' · browser_write=' || has_table_privilege('authenticated', 'public.sales_settings_events', 'INSERT, UPDATE, DELETE')
UNION ALL SELECT 4, 'sales_page_events',
  'rows=' || (SELECT count(*) FROM public.sales_page_events) ||
  ' · rls=' || (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.sales_page_events'::regclass) ||
  ' · policies=' || (SELECT count(*) || coalesce(' (' || string_agg(policyname || ' ' || cmd, ', ') || ')', '') FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'sales_page_events') ||
  ' · anon_select=' || has_table_privilege('anon', 'public.sales_page_events', 'SELECT') ||
  ' · browser_select=' || has_table_privilege('authenticated', 'public.sales_page_events', 'SELECT') ||
  ' · browser_write=' || has_table_privilege('authenticated', 'public.sales_page_events', 'INSERT, UPDATE, DELETE')
UNION ALL SELECT 5, 'indexes', (SELECT count(*)::text FROM pg_indexes WHERE schemaname = 'public' AND indexname IN
  ('sales_settings_events_key_idx', 'sales_settings_events_batch_idx', 'sales_page_events_at_idx'))
UNION ALL SELECT 6, 'table_name', (SELECT data_type || ' · ' || CASE is_nullable WHEN 'NO' THEN 'not null' ELSE 'NULLABLE' END || ' · default ' || split_part(column_default, '::', 1)
    FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_settings_events' AND column_name = 'table_name') ||
  CASE WHEN (SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'sales_settings_events_key_idx') LIKE '%(business_id, table_name, key, at DESC)%'
    THEN ' · the index leads business_id, table_name, key' ELSE ' · INDEX NOT REBUILT' END
UNION ALL SELECT 7, 'page_events_retention_days', (SELECT count(*) || ' · ' || count(*) FILTER (WHERE page_events_retention_days = 90) FROM public.sales_settings)
UNION ALL SELECT 8, 'events checks',
  'table_name=' || (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.sales_settings_events'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%table_name%') ||
  ' · key=' || (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.sales_settings_events'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%(key ~%') ||
  ' · retention=' || (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.sales_settings'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%page_events_retention_days%')
ORDER BY 1;
