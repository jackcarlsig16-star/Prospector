-- scorecard-2027-v1 Stage 1 (S1 the weekly targets table + the actuals + their events; G4 / G5 / G6 flags; the
-- settings rows of S2 / S5 / S6).
-- Run in: Supabase Dashboard -> SQL Editor -> New query -> paste -> Run. Idempotent. Three empty tables, four columns
-- with no value set, ten nullable settings columns. Nothing is seeded, no existing value changes, nothing is backfilled:
-- the targets arrive by Jack's CSV import, the actuals by the Monday writer.
--
-- sales_weekly_targets  NEW - one row per workspace x week (week_start = that week's Monday). label / quarter and the
--   sixteen target columns are the CSV's own (inbox/weekly_targets_2027.csv, header order); phase is not in the file
--   and stays NULL until something types it. The TOTAL row is never stored. A re-import updates rows in place.
-- sales_weekly_actuals  NEW - one row per workspace x week x measure (the CSV's eight "Actual:" columns as eight
--   measure keys), each with its own source and read_at, so the Monday writer can overwrite a 'read' row and never a
--   'typed' one. 'imported' = a history value taken from the CSV's Actual rows where Prospector has no row of its own
--   (rulings Dec 10 2:20 PM, amendment iii). detail = the base the gauge prints (companies, unknown headcounts, ...).
-- sales_weekly_events   NEW - one row per import (with its diff count), per writer run, per typed value; an Undo adds
--   an 'undo' row and stamps the original; rows are never deleted.
--   All three: members read (s5_read), every write is the server's with the service key.
-- sales_opportunities.fortune_500 + sales_targets.fortune_500  NEW - set only by the Fortune 500 list import.
-- sales_goals.strategic + sales_goals.strategic_lives          NEW - typed on the partner card's Edit details.
-- sales_settings.scorecard_*  NEW - NULL = the code default (green 90 · amber 50 · red weeks 2 · cap 30 then 60 from
--   the typed date · people 2 · engine targets 3 / 1.5 / 1.5). Written through writeSettings, so every change leaves a
--   sales_settings_events row.

BEGIN;

CREATE TABLE IF NOT EXISTS public.sales_weekly_targets (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id                uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  week_start                 date NOT NULL CHECK (extract(isodow FROM week_start) = 1),
  label                      text NOT NULL CHECK (label ~ '^(Actual|Ramp|W[1-9][0-9]?)$'),
  quarter                    text CHECK (quarter IS NULL OR char_length(quarter) <= 40),
  phase                      text CHECK (phase IS NULL OR char_length(phase) <= 40),
  emails_delivered           numeric,
  linkedin_tasks             numeric,
  new_employers_reached      numeric,
  seif_new_employers         numeric,
  fortune500_reached         numeric,
  fortune500_to_date         numeric,
  qualified_lives_visiting   numeric,
  high_intent_lives          numeric,
  lives_in_first_meetings    numeric,
  first_meetings             numeric,
  lives_signed_direct        numeric,
  lives_signed_strategic     numeric,
  lives_signed_total         numeric,
  lives_to_date              numeric,
  registered_users           numeric,
  strategic_partners_to_date numeric,
  updated_by                 uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_weekly_targets_week_key UNIQUE (business_id, week_start),
  CONSTRAINT sales_weekly_targets_nonneg CHECK (LEAST(emails_delivered, linkedin_tasks, new_employers_reached,
    seif_new_employers, fortune500_reached, fortune500_to_date, qualified_lives_visiting, high_intent_lives,
    lives_in_first_meetings, first_meetings, lives_signed_direct, lives_signed_strategic, lives_signed_total,
    lives_to_date, registered_users, strategic_partners_to_date) >= 0)
);
ALTER TABLE public.sales_weekly_targets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS s5_read ON public.sales_weekly_targets;
CREATE POLICY s5_read ON public.sales_weekly_targets FOR SELECT TO authenticated USING (public.is_member(business_id));
REVOKE ALL ON public.sales_weekly_targets FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.sales_weekly_targets FROM authenticated;

CREATE TABLE IF NOT EXISTS public.sales_weekly_actuals (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  week_start  date NOT NULL CHECK (extract(isodow FROM week_start) = 1),
  measure     text NOT NULL CHECK (measure IN ('first_meetings', 'lives_signed', 'emails_delivered', 'fortune500_reached',
                'high_intent_lives', 'replies', 'linkedin_tasks', 'accounts_touched')),
  value       numeric CHECK (value IS NULL OR value >= 0),
  source      text NOT NULL CHECK (source IN ('read', 'typed', 'imported')),
  read_at     timestamptz,
  typed_by    uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  typed_at    timestamptz,
  detail      jsonb,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_weekly_actuals_measure_key UNIQUE (business_id, week_start, measure)
);
ALTER TABLE public.sales_weekly_actuals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS s5_read ON public.sales_weekly_actuals;
CREATE POLICY s5_read ON public.sales_weekly_actuals FOR SELECT TO authenticated USING (public.is_member(business_id));
REVOKE ALL ON public.sales_weekly_actuals FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.sales_weekly_actuals FROM authenticated;

CREATE TABLE IF NOT EXISTS public.sales_weekly_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('import_targets', 'import_fortune500', 'write_actuals', 'type_actual', 'undo')),
  week_start  date,
  measure     text,
  before      jsonb,
  after       jsonb,
  detail      jsonb,
  by_user     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  origin      text NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual', 'scout', 'system')),
  at          timestamptz NOT NULL DEFAULT now(),
  undone_at   timestamptz,
  undone_by   uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  undo_of     uuid REFERENCES public.sales_weekly_events(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS sales_weekly_events_at_idx ON public.sales_weekly_events (business_id, at DESC);
ALTER TABLE public.sales_weekly_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS s5_read ON public.sales_weekly_events;
CREATE POLICY s5_read ON public.sales_weekly_events FOR SELECT TO authenticated USING (public.is_member(business_id));
REVOKE ALL ON public.sales_weekly_events FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.sales_weekly_events FROM authenticated;

ALTER TABLE public.sales_opportunities ADD COLUMN IF NOT EXISTS fortune_500 boolean NOT NULL DEFAULT false;
ALTER TABLE public.sales_targets       ADD COLUMN IF NOT EXISTS fortune_500 boolean NOT NULL DEFAULT false;
ALTER TABLE public.sales_goals
  ADD COLUMN IF NOT EXISTS strategic       boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS strategic_lives int CHECK (strategic_lives IS NULL OR strategic_lives >= 0);

ALTER TABLE public.sales_settings
  ADD COLUMN IF NOT EXISTS scorecard_green_pct              numeric CHECK (scorecard_green_pct IS NULL OR scorecard_green_pct BETWEEN 1 AND 100),
  ADD COLUMN IF NOT EXISTS scorecard_amber_pct              numeric CHECK (scorecard_amber_pct IS NULL OR scorecard_amber_pct BETWEEN 0 AND 99),
  ADD COLUMN IF NOT EXISTS scorecard_red_weeks              int     CHECK (scorecard_red_weeks IS NULL OR scorecard_red_weeks BETWEEN 1 AND 12),
  ADD COLUMN IF NOT EXISTS scorecard_email_cap              int     CHECK (scorecard_email_cap IS NULL OR scorecard_email_cap BETWEEN 1 AND 1000),
  ADD COLUMN IF NOT EXISTS scorecard_email_cap_after        int     CHECK (scorecard_email_cap_after IS NULL OR scorecard_email_cap_after BETWEEN 1 AND 1000),
  ADD COLUMN IF NOT EXISTS scorecard_email_cap_after_date   date,
  ADD COLUMN IF NOT EXISTS scorecard_people_sending         int     CHECK (scorecard_people_sending IS NULL OR scorecard_people_sending BETWEEN 1 AND 50),
  ADD COLUMN IF NOT EXISTS scorecard_engine_target_visitors numeric CHECK (scorecard_engine_target_visitors IS NULL OR scorecard_engine_target_visitors BETWEEN 0 AND 1000),
  ADD COLUMN IF NOT EXISTS scorecard_engine_target_outbound numeric CHECK (scorecard_engine_target_outbound IS NULL OR scorecard_engine_target_outbound BETWEEN 0 AND 1000),
  ADD COLUMN IF NOT EXISTS scorecard_engine_target_partners numeric CHECK (scorecard_engine_target_partners IS NULL OR scorecard_engine_target_partners BETWEEN 0 AND 1000);

COMMIT;

-- Proof. Expected, 8 rows:
--   1  table columns          targets=24 · actuals=11 · events=14
--   2  sales_weekly_targets   rows=0 · rls=true · policies=1 (s5_read SELECT) · anon_select=false · browser_write=false
--   3  sales_weekly_actuals   rows=0 · rls=true · policies=1 (s5_read SELECT) · anon_select=false · browser_write=false
--   4  sales_weekly_events    rows=0 · rls=true · policies=1 (s5_read SELECT) · anon_select=false · browser_write=false
--   5  record columns         4   (sales_opportunities.fortune_500 · sales_targets.fortune_500 · sales_goals.strategic · strategic_lives)
--   6  flags set              0 · 0 · 0   (Fortune 500 employers · Fortune 500 targets · strategic partners)
--   7  settings columns       10 · 0   (scorecard_* columns · settings rows with any of them typed)
--   8  keys                   2 · 1   (the two unique keys · the events index)
SELECT 1 AS n, 'table columns' AS item,
  'targets=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_weekly_targets') ||
  ' · actuals=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_weekly_actuals') ||
  ' · events=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_weekly_events') AS found
UNION ALL SELECT 2, 'sales_weekly_targets',
  'rows=' || (SELECT count(*) FROM public.sales_weekly_targets) ||
  ' · rls=' || (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.sales_weekly_targets'::regclass) ||
  ' · policies=' || (SELECT count(*) || coalesce(' (' || string_agg(policyname || ' ' || cmd, ', ') || ')', '') FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sales_weekly_targets') ||
  ' · anon_select=' || has_table_privilege('anon', 'public.sales_weekly_targets', 'SELECT') ||
  ' · browser_write=' || has_table_privilege('authenticated', 'public.sales_weekly_targets', 'INSERT, UPDATE, DELETE')
UNION ALL SELECT 3, 'sales_weekly_actuals',
  'rows=' || (SELECT count(*) FROM public.sales_weekly_actuals) ||
  ' · rls=' || (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.sales_weekly_actuals'::regclass) ||
  ' · policies=' || (SELECT count(*) || coalesce(' (' || string_agg(policyname || ' ' || cmd, ', ') || ')', '') FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sales_weekly_actuals') ||
  ' · anon_select=' || has_table_privilege('anon', 'public.sales_weekly_actuals', 'SELECT') ||
  ' · browser_write=' || has_table_privilege('authenticated', 'public.sales_weekly_actuals', 'INSERT, UPDATE, DELETE')
UNION ALL SELECT 4, 'sales_weekly_events',
  'rows=' || (SELECT count(*) FROM public.sales_weekly_events) ||
  ' · rls=' || (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.sales_weekly_events'::regclass) ||
  ' · policies=' || (SELECT count(*) || coalesce(' (' || string_agg(policyname || ' ' || cmd, ', ') || ')', '') FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sales_weekly_events') ||
  ' · anon_select=' || has_table_privilege('anon', 'public.sales_weekly_events', 'SELECT') ||
  ' · browser_write=' || has_table_privilege('authenticated', 'public.sales_weekly_events', 'INSERT, UPDATE, DELETE')
UNION ALL SELECT 5, 'record columns', (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND
  ((table_name IN ('sales_opportunities', 'sales_targets') AND column_name = 'fortune_500') OR (table_name = 'sales_goals' AND column_name IN ('strategic', 'strategic_lives'))))
UNION ALL SELECT 6, 'flags set', (SELECT count(*) FROM public.sales_opportunities WHERE fortune_500) || ' · ' ||
  (SELECT count(*) FROM public.sales_targets WHERE fortune_500) || ' · ' || (SELECT count(*) FROM public.sales_goals WHERE strategic)
UNION ALL SELECT 7, 'settings columns', (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_settings' AND column_name LIKE 'scorecard\_%') || ' · ' ||
  (SELECT count(*) FROM public.sales_settings WHERE num_nonnulls(scorecard_green_pct, scorecard_amber_pct, scorecard_red_weeks, scorecard_email_cap, scorecard_email_cap_after,
    scorecard_email_cap_after_date, scorecard_people_sending, scorecard_engine_target_visitors, scorecard_engine_target_outbound, scorecard_engine_target_partners) > 0)
UNION ALL SELECT 8, 'keys', (SELECT count(*) FROM pg_constraint WHERE conname IN ('sales_weekly_targets_week_key', 'sales_weekly_actuals_measure_key')) || ' · ' ||
  (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'sales_weekly_events_at_idx')
ORDER BY 1;
