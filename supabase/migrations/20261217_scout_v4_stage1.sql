-- scout-v4 Stage 1 (S4 the usage row's plan + tools, S5 asks stored, Q4 "yes, asks are stored").
-- Spec: inbox/2026-12-12-0010-scout-v4.txt. Written in Stage 0; nothing reads or writes these until Stage 1 ships.
-- Run in: Supabase Dashboard -> SQL Editor -> New query -> paste -> Run. Idempotent. One empty table, two nullable
-- columns on the usage log and one settings column with a default; no existing value changes, nothing is seeded,
-- nothing is backfilled.
--
-- sales_scout_asks  NEW - one row per question Scout answered: who asked and in which workspace (business_id is
--   NULL for an ask across every workspace), the question, the plan the planner model chose (plan_json = the tools
--   and their arguments), the tools that ran, how many rows went into the context, the tokens and the estimated
--   cost of the plan call and the answer call together, the answer as shown, and the asker's thumb with an optional
--   note. The server runs the same guard on question and answer as on the context lines before it inserts: no
--   email address, phone number or secret is stored.
--   tokens_cached is NOT in the spec's column list (Stage 0 report, choice 4): the input tokens read from the
--   prompt cache, so the stored asks show what caching did. Drop the line if the planner rules it out.
--   RLS: the asker reads their own rows; a workspace owner (and the platform owner) reads every row of that
--   workspace. No browser role can insert, update or delete: the thumb is set through the server's route.
-- business_anthropic_usage.plan_json / tools_run  NEW, nullable - the same plan and tool names on the cost row of a
--   scout_ask; every other call type leaves them NULL. The table stays server-only (RLS on, no policy).
-- sales_settings.scout_asks_retention_days  NEW - how long a stored ask is kept, default 90, owner-editable. The
--   server reads it when it stores an ask and deletes that workspace's older asks then (the page-events pattern:
--   there is no database job). Only sales_scout_asks rows are deleted this way; usage rows are never deleted.

BEGIN;

CREATE TABLE IF NOT EXISTS public.sales_scout_asks (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id   uuid REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  asked_at      timestamptz NOT NULL DEFAULT now(),
  question      text NOT NULL CHECK (char_length(question) BETWEEN 1 AND 500),
  plan_json     jsonb,
  tools_run     text[] NOT NULL DEFAULT '{}',
  rows_in       int CHECK (rows_in IS NULL OR rows_in >= 0),
  tokens_in     int CHECK (tokens_in IS NULL OR tokens_in >= 0),
  tokens_out    int CHECK (tokens_out IS NULL OR tokens_out >= 0),
  tokens_cached int CHECK (tokens_cached IS NULL OR tokens_cached >= 0),
  cost_usd      numeric(10, 6),
  answer_md     text,
  thumb         text CHECK (thumb IS NULL OR thumb IN ('up', 'down')),
  thumb_note    text CHECK (thumb_note IS NULL OR char_length(thumb_note) <= 200),
  model_plan    text,
  model_answer  text
);
CREATE INDEX IF NOT EXISTS sales_scout_asks_business_idx ON public.sales_scout_asks (business_id, asked_at DESC);
CREATE INDEX IF NOT EXISTS sales_scout_asks_user_idx     ON public.sales_scout_asks (user_id, asked_at DESC);
ALTER TABLE public.sales_scout_asks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS scout_asks_read ON public.sales_scout_asks;
CREATE POLICY scout_asks_read ON public.sales_scout_asks FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR (business_id IS NOT NULL AND public.has_role(business_id, 'owner')));
REVOKE ALL ON public.sales_scout_asks FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.sales_scout_asks FROM authenticated;

ALTER TABLE public.business_anthropic_usage
  ADD COLUMN IF NOT EXISTS plan_json jsonb,
  ADD COLUMN IF NOT EXISTS tools_run text[];

ALTER TABLE public.sales_settings
  ADD COLUMN IF NOT EXISTS scout_asks_retention_days int NOT NULL DEFAULT 90 CHECK (scout_asks_retention_days BETWEEN 1 AND 730);

COMMIT;

-- Proof. Expected, 7 rows (rows=0 until Stage 1 ships; a later re-run shows the asks stored since):
--   1  sales_scout_asks columns        17
--   2  sales_scout_asks                rows=0 · rls=true · policies=1 (scout_asks_read SELECT) · anon_select=false · browser_write=false
--   3  read policy                     asker=true · owner=true
--   4  indexes                         2
--   5  asks checks                     question=1 · thumb=1 · thumb_note=1
--   6  usage columns                   plan_json jsonb YES · tools_run ARRAY YES · rls=true · policies=0 · filled=0
--   7  scout_asks_retention_days       N · N · check=1   (sales_settings rows · rows at 90; N was 1 on Dec 12)
SELECT 1 AS n, 'sales_scout_asks columns' AS item, (SELECT count(*)::text FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'sales_scout_asks') AS found
UNION ALL SELECT 2, 'sales_scout_asks',
  'rows=' || (SELECT count(*) FROM public.sales_scout_asks) ||
  ' · rls=' || (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.sales_scout_asks'::regclass) ||
  ' · policies=' || (SELECT count(*) || coalesce(' (' || string_agg(policyname || ' ' || cmd, ', ') || ')', '') FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'sales_scout_asks') ||
  ' · anon_select=' || has_table_privilege('anon', 'public.sales_scout_asks', 'SELECT') ||
  ' · browser_write=' || has_table_privilege('authenticated', 'public.sales_scout_asks', 'INSERT, UPDATE, DELETE')
UNION ALL SELECT 3, 'read policy',
  'asker=' || (SELECT coalesce(bool_or(qual LIKE '%user_id = auth.uid()%'), false) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sales_scout_asks') ||
  ' · owner=' || (SELECT coalesce(bool_or(qual LIKE '%has_role(business_id, ''owner''%'), false) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sales_scout_asks')
UNION ALL SELECT 4, 'indexes', (SELECT count(*)::text FROM pg_indexes WHERE schemaname = 'public' AND indexname IN
  ('sales_scout_asks_business_idx', 'sales_scout_asks_user_idx'))
UNION ALL SELECT 5, 'asks checks',
  'question=' || (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.sales_scout_asks'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%char_length(question)%') ||
  ' · thumb=' || (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.sales_scout_asks'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%''up''%''down''%') ||
  ' · thumb_note=' || (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.sales_scout_asks'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%char_length(thumb_note)%')
UNION ALL SELECT 6, 'usage columns',
  (SELECT string_agg(column_name || ' ' || data_type || ' ' || is_nullable, ' · ' ORDER BY column_name) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'business_anthropic_usage' AND column_name IN ('plan_json', 'tools_run')) ||
  ' · rls=' || (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.business_anthropic_usage'::regclass) ||
  ' · policies=' || (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'business_anthropic_usage') ||
  ' · filled=' || (SELECT count(*) FROM public.business_anthropic_usage WHERE plan_json IS NOT NULL OR tools_run IS NOT NULL)
UNION ALL SELECT 7, 'scout_asks_retention_days',
  (SELECT count(*) || ' · ' || count(*) FILTER (WHERE scout_asks_retention_days = 90) FROM public.sales_settings) ||
  ' · check=' || (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.sales_settings'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%scout_asks_retention_days%')
ORDER BY 1;
