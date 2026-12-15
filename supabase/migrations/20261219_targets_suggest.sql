-- targets-suggest-v1 (spec Dec 14 2:50 PM, T2 + T4).
-- Run in: Supabase Dashboard -> SQL Editor -> New query -> paste -> Run. Idempotent. One nullable column, one CHECK widened.
-- No existing row changes, NOTHING IS SEEDED, nothing is backfilled.
--
-- 1. sales_settings.scorecard_rate_weeks  NEW - how many closed weeks the suggested weekly targets measure their rates
--    over (close rate, lives per meeting, meet rate, emails per meeting, reply rate). NULL = the shipped default, 8.
--    The owner types it on Settings > Plan; it is written through writeSettings, so every change leaves a
--    sales_settings_events row and has an Undo. Allowed: 1 to 52.
-- 2. sales_weekly_events.kind: the CHECK admits 'suggest_apply' beside the six it has. One row per "Use this" click on
--    Settings > Plan: week_start + measure, before / after = the week's target for that measure. An Undo adds an
--    'undo' row and stamps the original, as for every other kind; rows are never deleted.
-- RLS and grants: both tables keep what they have (members read via s5_read, every write is the server's with the
-- service key).

BEGIN;

ALTER TABLE public.sales_settings
  ADD COLUMN IF NOT EXISTS scorecard_rate_weeks int CHECK (scorecard_rate_weeks IS NULL OR scorecard_rate_weeks BETWEEN 1 AND 52);

DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
           WHERE conrelid = 'public.sales_weekly_events'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%kind%import_targets%'
  LOOP EXECUTE format('ALTER TABLE public.sales_weekly_events DROP CONSTRAINT %I', c.conname); END LOOP;
END $$;

ALTER TABLE public.sales_weekly_events ADD CONSTRAINT sales_weekly_events_kind_check
  CHECK (kind IN ('import_targets', 'import_fortune500', 'write_actuals', 'type_actual', 'undo', 'decision', 'suggest_apply'));

COMMIT;

-- Proof. Expected, 3 rows:
--   1  rate weeks column   integer · nullable=YES · check=true
--   2  event kind check    1 · suggest_apply=true · six kept=true
--   3  rows untouched      settings=<the count before> · typed=0 · suggest_apply events=0
SELECT 1 AS n, 'rate weeks column' AS item,
  (SELECT data_type || ' · nullable=' || is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_settings' AND column_name = 'scorecard_rate_weeks') ||
  ' · check=' || (SELECT coalesce(bool_or(pg_get_constraintdef(oid) LIKE '%scorecard_rate_weeks%52%'), false) FROM pg_constraint WHERE conrelid = 'public.sales_settings'::regclass AND contype = 'c') AS found
UNION ALL SELECT 2, 'event kind check',
  (SELECT count(*) || ' · suggest_apply=' || coalesce(bool_and(pg_get_constraintdef(oid) LIKE '%''suggest_apply''%'), false) ||
     ' · six kept=' || coalesce(bool_and(pg_get_constraintdef(oid) LIKE '%''import_targets''%' AND pg_get_constraintdef(oid) LIKE '%''import_fortune500''%'
       AND pg_get_constraintdef(oid) LIKE '%''write_actuals''%' AND pg_get_constraintdef(oid) LIKE '%''type_actual''%' AND pg_get_constraintdef(oid) LIKE '%''undo''%'
       AND pg_get_constraintdef(oid) LIKE '%''decision''%'), false)
   FROM pg_constraint WHERE conrelid = 'public.sales_weekly_events'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%import_targets%')
UNION ALL SELECT 3, 'rows untouched',
  'settings=' || (SELECT count(*) FROM public.sales_settings) || ' · typed=' || (SELECT count(*) FROM public.sales_settings WHERE scorecard_rate_weeks IS NOT NULL) ||
  ' · suggest_apply events=' || (SELECT count(*) FROM public.sales_weekly_events WHERE kind = 'suggest_apply')
ORDER BY 1;
