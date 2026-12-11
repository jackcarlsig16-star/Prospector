-- scorecard-2027-v1 Stage 3 (S5 the Monday report; rulings Dec 10 3:35 PM choice 5 and Dec 10 6:10 PM amendment 5).
-- Run in: Supabase Dashboard -> SQL Editor -> New query -> paste -> Run. Idempotent. Four nullable / defaulted columns
-- and three CHECK lists that each gain one word. No existing row changes, nothing is seeded, nothing is backfilled.
--
-- 1. sales_weekly_targets.decision_text + decision_by + decision_at  NEW - the Monday report's "one decision" line,
--    typed by an owner on the report for that week's row. NULL = "none typed". Every change is a sales_weekly_events
--    row of kind 'decision' (before / after hold the three values), so it has an Undo.
-- 2. sales_weekly_actuals.measure: the CHECK admits 'new_employers_reached' (the ninth measure: companies first
--    touched in the week, partners excluded; source 'read', written by the Monday writer). The eight stay.
-- 3. sales_weekly_events.kind: the CHECK admits 'decision' beside the five it has.
-- 4. sales_team_email_settings.monday_on: the owner's switch "Monday report", OFF by default (it ships OFF; the switch
--    changes the next Monday only and never fires a send by itself).
-- 5. sales_team_email_sends.kind: the send log's CHECK admits 'monday' beside 'visitor', 'client', 'weekly', 'funnel'
--    and 'plan', so the one send path can log this email as its own kind. It goes to the visitor email's list (same
--    recipients, same domain rule) - no recipient column is added.
-- The three CHECKs are found by what they say, not by name, then put back under one fixed name each.
-- RLS and grants: all four tables keep what they have (members read the weekly tables, every write is the server's).

BEGIN;

ALTER TABLE public.sales_weekly_targets
  ADD COLUMN IF NOT EXISTS decision_text text CHECK (decision_text IS NULL OR char_length(decision_text) BETWEEN 1 AND 500),
  ADD COLUMN IF NOT EXISTS decision_by   uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS decision_at   timestamptz;

DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
           WHERE conrelid = 'public.sales_weekly_actuals'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%measure%first_meetings%'
  LOOP EXECUTE format('ALTER TABLE public.sales_weekly_actuals DROP CONSTRAINT %I', c.conname); END LOOP;
  FOR c IN SELECT conname FROM pg_constraint
           WHERE conrelid = 'public.sales_weekly_events'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%kind%import_targets%'
  LOOP EXECUTE format('ALTER TABLE public.sales_weekly_events DROP CONSTRAINT %I', c.conname); END LOOP;
  FOR c IN SELECT conname FROM pg_constraint
           WHERE conrelid = 'public.sales_team_email_sends'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%kind%visitor%'
  LOOP EXECUTE format('ALTER TABLE public.sales_team_email_sends DROP CONSTRAINT %I', c.conname); END LOOP;
END $$;

ALTER TABLE public.sales_weekly_actuals ADD CONSTRAINT sales_weekly_actuals_measure_check
  CHECK (measure IN ('first_meetings', 'lives_signed', 'emails_delivered', 'fortune500_reached', 'high_intent_lives',
                     'replies', 'linkedin_tasks', 'accounts_touched', 'new_employers_reached'));
ALTER TABLE public.sales_weekly_events ADD CONSTRAINT sales_weekly_events_kind_check
  CHECK (kind IN ('import_targets', 'import_fortune500', 'write_actuals', 'type_actual', 'undo', 'decision'));
ALTER TABLE public.sales_team_email_sends ADD CONSTRAINT sales_team_email_sends_kind_check
  CHECK (kind IN ('visitor', 'client', 'weekly', 'funnel', 'plan', 'monday'));

ALTER TABLE public.sales_team_email_settings ADD COLUMN IF NOT EXISTS monday_on boolean NOT NULL DEFAULT false;

COMMIT;

-- Proof. Expected, 7 rows:
--   1  decision columns       3 · typed=0   (decision_text · decision_by · decision_at; no week holds a decision yet)
--   2  targets columns        27            (24 + 3)
--   3  measure check          1 · ninth=true · eight kept=true
--   4  event kind check       1 · decision=true · five kept=true
--   5  send kind check        1 · monday=true · five kept=true
--   6  monday_on              boolean default false · on=0
--   7  rows untouched         targets=<n> · actuals=<n> · ninth rows=0 · decision events=0   (targets 63 · actuals 31 on Dec 10)
SELECT 1 AS n, 'decision columns' AS item,
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_weekly_targets' AND column_name IN ('decision_text', 'decision_by', 'decision_at')) ||
  ' · typed=' || (SELECT count(*) FROM public.sales_weekly_targets WHERE num_nonnulls(decision_text, decision_by, decision_at) > 0) AS found
UNION ALL SELECT 2, 'targets columns', (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_weekly_targets')
UNION ALL SELECT 3, 'measure check',
  (SELECT count(*) || ' · ninth=' || coalesce(bool_and(pg_get_constraintdef(oid) LIKE '%''new_employers_reached''%'), false) ||
     ' · eight kept=' || coalesce(bool_and(pg_get_constraintdef(oid) LIKE '%''first_meetings''%' AND pg_get_constraintdef(oid) LIKE '%''lives_signed''%'
       AND pg_get_constraintdef(oid) LIKE '%''emails_delivered''%' AND pg_get_constraintdef(oid) LIKE '%''fortune500_reached''%'
       AND pg_get_constraintdef(oid) LIKE '%''high_intent_lives''%' AND pg_get_constraintdef(oid) LIKE '%''replies''%'
       AND pg_get_constraintdef(oid) LIKE '%''linkedin_tasks''%' AND pg_get_constraintdef(oid) LIKE '%''accounts_touched''%'), false)
   FROM pg_constraint WHERE conrelid = 'public.sales_weekly_actuals'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%first_meetings%')
UNION ALL SELECT 4, 'event kind check',
  (SELECT count(*) || ' · decision=' || coalesce(bool_and(pg_get_constraintdef(oid) LIKE '%''decision''%'), false) ||
     ' · five kept=' || coalesce(bool_and(pg_get_constraintdef(oid) LIKE '%''import_targets''%' AND pg_get_constraintdef(oid) LIKE '%''import_fortune500''%'
       AND pg_get_constraintdef(oid) LIKE '%''write_actuals''%' AND pg_get_constraintdef(oid) LIKE '%''type_actual''%' AND pg_get_constraintdef(oid) LIKE '%''undo''%'), false)
   FROM pg_constraint WHERE conrelid = 'public.sales_weekly_events'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%import_targets%')
UNION ALL SELECT 5, 'send kind check',
  (SELECT count(*) || ' · monday=' || coalesce(bool_and(pg_get_constraintdef(oid) LIKE '%''monday''%'), false) ||
     ' · five kept=' || coalesce(bool_and(pg_get_constraintdef(oid) LIKE '%''visitor''%' AND pg_get_constraintdef(oid) LIKE '%''client''%'
       AND pg_get_constraintdef(oid) LIKE '%''weekly''%' AND pg_get_constraintdef(oid) LIKE '%''funnel''%' AND pg_get_constraintdef(oid) LIKE '%''plan''%'), false)
   FROM pg_constraint WHERE conrelid = 'public.sales_team_email_sends'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%kind%visitor%')
UNION ALL SELECT 6, 'monday_on',
  (SELECT data_type || ' default ' || column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_team_email_settings' AND column_name = 'monday_on') ||
  ' · on=' || (SELECT count(*) FROM public.sales_team_email_settings WHERE monday_on)
UNION ALL SELECT 7, 'rows untouched',
  'targets=' || (SELECT count(*) FROM public.sales_weekly_targets) || ' · actuals=' || (SELECT count(*) FROM public.sales_weekly_actuals) ||
  ' · ninth rows=' || (SELECT count(*) FROM public.sales_weekly_actuals WHERE measure = 'new_employers_reached') ||
  ' · decision events=' || (SELECT count(*) FROM public.sales_weekly_events WHERE kind = 'decision')
ORDER BY 1;
