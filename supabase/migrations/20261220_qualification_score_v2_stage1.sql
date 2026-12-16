-- qualification-score-v2 Stage 1 (spec Dec 16 8:30 AM) - people are remembered; the tier gets a history.
-- Run in: Supabase Dashboard -> SQL Editor -> New query -> paste -> Run. Idempotent. Two empty tables, two nullable
-- settings columns, one CHECK widened. NOTHING IS SEEDED: no person, no run, no version, no page count. No existing
-- row changes.
--
-- sales_visitor_people_history  NEW - one row per person per company, kept for good. THERE IS NO EMAIL COLUMN AND NO
--   PHONE COLUMN, and no text column admits an '@'. company_key = the visiting company's key (web_visits.company_key).
--   person_key = Apollo's person id for source 'apollo'; a Prospector-made key for 'hand_list' and 'typed'.
--   last_name_initial = one letter, never the name. role_class = the title's class under config v2 (first match wins),
--   stamped with role_class_version so a change to the lists re-computes it. first_seen / last_seen = LA days;
--   seen_runs = how many daily pulls returned the person. A person absent from a pull keeps last_seen (nothing is
--   written). source is where the row first came from and never changes: 'apollo' (the daily pull) · 'hand_list' (the
--   174 filed from the hand-kept list - first_seen is the FILING day, not a visit day; that is what the source flags) ·
--   'typed' (a member typed the person on the company card; created_by = who). Archived, never deleted.
-- sales_qualification_runs      NEW - one row per company per score run: the tier history v1 lacks. flags =
--   { review, partner_track }; score_v2 0-9; parts / reasons = what the scorer returned. Written from Stage 2 on.
-- sales_settings                two columns, NULL = the code default. qualification_version (NULL = 'v2') ·
--   people_pull_pages (NULL = 2; one page = one Apollo call of 100 people, 0 credits).
-- sales_flow_events.kind        the CHECK admits 'person_typed' beside the 18 it has: one row per typed person, so the
--   company's Activity shows it and it has an Undo (the Undo archives the history row).
-- RLS and grants: both new tables - members read (s5_read); every write is the server's with the service key.

BEGIN;

CREATE TABLE IF NOT EXISTS public.sales_visitor_people_history (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id        uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  company_key        text NOT NULL CHECK (length(company_key) BETWEEN 1 AND 200),
  company_name       text CHECK (company_name IS NULL OR (length(btrim(company_name)) BETWEEN 1 AND 160 AND company_name !~ '@')),
  person_key         text NOT NULL CHECK (length(person_key) BETWEEN 1 AND 200 AND person_key !~ '@'),
  first_name         text CHECK (first_name IS NULL OR (length(first_name) <= 80 AND first_name !~ '@')),
  last_name_initial  text CHECK (last_name_initial IS NULL OR length(last_name_initial) = 1),
  title              text CHECK (title IS NULL OR (length(title) <= 160 AND title !~ '@')),
  role_class         text NOT NULL CHECK (role_class IN ('NOT_INTENT', 'PARTNER_SIGNAL', 'BUYER_HR', 'EXEC', 'INFLUENCER_OTHER', 'EMPLOYEE')),
  role_class_version text NOT NULL CHECK (length(role_class_version) BETWEEN 1 AND 40),
  first_seen         date NOT NULL,
  last_seen          date NOT NULL,
  seen_runs          int  NOT NULL DEFAULT 0 CHECK (seen_runs >= 0),
  source             text NOT NULL CHECK (source IN ('apollo', 'hand_list', 'typed')),
  created_by         uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  archived_at        timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_visitor_people_history_seen_check CHECK (last_seen >= first_seen),
  CONSTRAINT sales_visitor_people_history_person_key UNIQUE (business_id, company_key, person_key)
);
CREATE INDEX IF NOT EXISTS sales_visitor_people_history_seen_idx ON public.sales_visitor_people_history (business_id, last_seen) WHERE archived_at IS NULL;

CREATE TABLE IF NOT EXISTS public.sales_qualification_runs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  company_key  text NOT NULL CHECK (length(company_key) BETWEEN 1 AND 200),
  run_at       timestamptz NOT NULL,
  version      text NOT NULL CHECK (version ~ '^v[0-9]{1,3}$'),
  tier         text NOT NULL CHECK (tier IN ('A', 'B', 'C', 'NQ')),
  flags        jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(flags) = 'object'),
  score_v2     smallint CHECK (score_v2 IS NULL OR score_v2 BETWEEN 0 AND 9),
  intent_level text CHECK (intent_level IS NULL OR intent_level IN ('BUYER_SEEN', 'INFLUENCER_SEEN', 'REPEAT', 'CAME_BACK', 'ONE_WEEK')),
  parts        jsonb NOT NULL DEFAULT '{}'::jsonb,
  reasons      jsonb NOT NULL DEFAULT '[]'::jsonb,
  CONSTRAINT sales_qualification_runs_run_key UNIQUE (business_id, company_key, run_at)
);
CREATE INDEX IF NOT EXISTS sales_qualification_runs_run_idx ON public.sales_qualification_runs (business_id, run_at DESC);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['sales_visitor_people_history', 'sales_qualification_runs'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS s5_read ON public.%I', t);
    EXECUTE format('CREATE POLICY s5_read ON public.%I FOR SELECT TO authenticated USING (public.is_member(business_id))', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.%I FROM authenticated', t);
  END LOOP;
END $$;

ALTER TABLE public.sales_settings
  ADD COLUMN IF NOT EXISTS qualification_version text CHECK (qualification_version IS NULL OR qualification_version IN ('v1', 'v2'));
ALTER TABLE public.sales_settings
  ADD COLUMN IF NOT EXISTS people_pull_pages int CHECK (people_pull_pages IS NULL OR people_pull_pages BETWEEN 1 AND 5);

ALTER TABLE public.sales_flow_events DROP CONSTRAINT IF EXISTS sales_flow_events_kind_check;
ALTER TABLE public.sales_flow_events ADD CONSTRAINT sales_flow_events_kind_check
  CHECK (kind IN ('deprioritize', 'bring_back', 'fit_set', 'assign', 'reply_move', 'meeting_move', 'they_replied', 'pin', 'pin_renew', 'unpin', 'restamp', 'call_link', 'call_unlink', 'funnel_check', 'vertical_set', 'engine_set', 'vertical_fill', 'person_typed', 'undo'));

COMMIT;

-- Proof. Expected, 7 rows:
--   1  people history table   columns=18 · email or phone columns=0 · at-sign guards=4 · unique=1
--   2  people history checks  sources=true · classes=true · initial is one letter=true
--   3  runs table             columns=11 · tiers=true · score 0-9=true · unique=1
--   4  settings columns       qualification_version text nullable=YES · people_pull_pages integer nullable=YES
--   5  flow kind check        1 · person_typed=true · 18 kept=true
--   6  rls                    rls on=2 · s5_read=2 · anon can read=0 · members can write=0
--   7  nothing seeded         people=0 · runs=0 · settings=<the count before> · version typed=0 · pages typed=0 · person_typed events=0
SELECT 1 AS n, 'people history table' AS item,
  'columns=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_visitor_people_history') ||
  ' · email or phone columns=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_visitor_people_history' AND column_name ~* '(mail|phone|mobile)') ||
  ' · at-sign guards=' || (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.sales_visitor_people_history'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%!~ ''@''%') ||
  ' · unique=' || (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.sales_visitor_people_history'::regclass AND contype = 'u') AS found
UNION ALL SELECT 2, 'people history checks',
  'sources=' || (SELECT coalesce(bool_or(pg_get_constraintdef(oid) LIKE '%''apollo''%' AND pg_get_constraintdef(oid) LIKE '%''hand_list''%' AND pg_get_constraintdef(oid) LIKE '%''typed''%'), false) FROM pg_constraint WHERE conrelid = 'public.sales_visitor_people_history'::regclass AND contype = 'c') ||
  ' · classes=' || (SELECT coalesce(bool_or(pg_get_constraintdef(oid) LIKE '%''NOT_INTENT''%' AND pg_get_constraintdef(oid) LIKE '%''PARTNER_SIGNAL''%' AND pg_get_constraintdef(oid) LIKE '%''BUYER_HR''%'
      AND pg_get_constraintdef(oid) LIKE '%''EXEC''%' AND pg_get_constraintdef(oid) LIKE '%''INFLUENCER_OTHER''%' AND pg_get_constraintdef(oid) LIKE '%''EMPLOYEE''%'), false) FROM pg_constraint WHERE conrelid = 'public.sales_visitor_people_history'::regclass AND contype = 'c') ||
  ' · initial is one letter=' || (SELECT coalesce(bool_or(pg_get_constraintdef(oid) LIKE '%last_name_initial%= 1%'), false) FROM pg_constraint WHERE conrelid = 'public.sales_visitor_people_history'::regclass AND contype = 'c')
UNION ALL SELECT 3, 'runs table',
  'columns=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_qualification_runs') ||
  ' · tiers=' || (SELECT coalesce(bool_or(pg_get_constraintdef(oid) LIKE '%''A''%' AND pg_get_constraintdef(oid) LIKE '%''NQ''%'), false) FROM pg_constraint WHERE conrelid = 'public.sales_qualification_runs'::regclass AND contype = 'c') ||
  ' · score 0-9=' || (SELECT coalesce(bool_or(pg_get_constraintdef(oid) LIKE '%score_v2%9%'), false) FROM pg_constraint WHERE conrelid = 'public.sales_qualification_runs'::regclass AND contype = 'c') ||
  ' · unique=' || (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.sales_qualification_runs'::regclass AND contype = 'u')
UNION ALL SELECT 4, 'settings columns',
  (SELECT string_agg(column_name || ' ' || data_type || ' nullable=' || is_nullable, ' · ' ORDER BY column_name DESC) FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'sales_settings' AND column_name IN ('qualification_version', 'people_pull_pages'))
UNION ALL SELECT 5, 'flow kind check',
  (SELECT count(*) || ' · person_typed=' || coalesce(bool_and(pg_get_constraintdef(oid) LIKE '%''person_typed''%'), false) ||
     ' · 18 kept=' || coalesce(bool_and(pg_get_constraintdef(oid) LIKE '%''deprioritize''%' AND pg_get_constraintdef(oid) LIKE '%''bring_back''%' AND pg_get_constraintdef(oid) LIKE '%''fit_set''%'
       AND pg_get_constraintdef(oid) LIKE '%''assign''%' AND pg_get_constraintdef(oid) LIKE '%''reply_move''%' AND pg_get_constraintdef(oid) LIKE '%''meeting_move''%'
       AND pg_get_constraintdef(oid) LIKE '%''they_replied''%' AND pg_get_constraintdef(oid) LIKE '%''pin''%' AND pg_get_constraintdef(oid) LIKE '%''pin_renew''%'
       AND pg_get_constraintdef(oid) LIKE '%''unpin''%' AND pg_get_constraintdef(oid) LIKE '%''restamp''%' AND pg_get_constraintdef(oid) LIKE '%''call_link''%'
       AND pg_get_constraintdef(oid) LIKE '%''call_unlink''%' AND pg_get_constraintdef(oid) LIKE '%''funnel_check''%' AND pg_get_constraintdef(oid) LIKE '%''vertical_set''%'
       AND pg_get_constraintdef(oid) LIKE '%''engine_set''%' AND pg_get_constraintdef(oid) LIKE '%''vertical_fill''%' AND pg_get_constraintdef(oid) LIKE '%''undo''%'), false)
   FROM pg_constraint WHERE conrelid = 'public.sales_flow_events'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%deprioritize%')
UNION ALL SELECT 6, 'rls',
  'rls on=' || (SELECT count(*) FROM pg_class WHERE oid IN ('public.sales_visitor_people_history'::regclass, 'public.sales_qualification_runs'::regclass) AND relrowsecurity) ||
  ' · s5_read=' || (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('sales_visitor_people_history', 'sales_qualification_runs') AND policyname = 's5_read' AND cmd = 'SELECT') ||
  ' · anon can read=' || (has_table_privilege('anon', 'public.sales_visitor_people_history', 'SELECT')::int + has_table_privilege('anon', 'public.sales_qualification_runs', 'SELECT')::int) ||
  ' · members can write=' || (has_table_privilege('authenticated', 'public.sales_visitor_people_history', 'INSERT, UPDATE, DELETE')::int + has_table_privilege('authenticated', 'public.sales_qualification_runs', 'INSERT, UPDATE, DELETE')::int)
UNION ALL SELECT 7, 'nothing seeded',
  'people=' || (SELECT count(*) FROM public.sales_visitor_people_history) || ' · runs=' || (SELECT count(*) FROM public.sales_qualification_runs) ||
  ' · settings=' || (SELECT count(*) FROM public.sales_settings) ||
  ' · version typed=' || (SELECT count(*) FROM public.sales_settings WHERE qualification_version IS NOT NULL) ||
  ' · pages typed=' || (SELECT count(*) FROM public.sales_settings WHERE people_pull_pages IS NOT NULL) ||
  ' · person_typed events=' || (SELECT count(*) FROM public.sales_flow_events WHERE kind = 'person_typed')
ORDER BY 1;
