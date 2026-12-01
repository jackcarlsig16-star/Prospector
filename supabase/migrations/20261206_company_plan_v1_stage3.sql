-- company-plan-v1 Stage 3 (C5) - the monthly plan email. Supabase SQL editor: paste -> Run. Idempotent. No existing
-- row changes; nothing is seeded.
-- 1. sales_team_email_settings.plan_on: the owner's switch "Plan email", OFF by default (it ships OFF; the switch
--    changes the next first-of-the-month only and never fires a send by itself).
-- 2. sales_team_email_sends.kind: the send log's CHECK admits 'plan' beside 'visitor', 'client', 'weekly' and 'funnel',
--    so the one send path can log this email as its own kind. It goes to the visitor email's list (same recipients,
--    same domain rule) - no recipient column is added.
-- Until this file has run the code reads the switch as OFF, Settings shows no plan email row, and a plan email send (a
-- test included) is refused before anything leaves. RLS and grants: both tables keep what they have (service key only).

ALTER TABLE public.sales_team_email_settings ADD COLUMN IF NOT EXISTS plan_on boolean NOT NULL DEFAULT false;

DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
           WHERE conrelid = 'public.sales_team_email_sends'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%kind%visitor%'
  LOOP EXECUTE format('ALTER TABLE public.sales_team_email_sends DROP CONSTRAINT %I', c.conname); END LOOP;
END $$;
ALTER TABLE public.sales_team_email_sends ADD CONSTRAINT sales_team_email_sends_kind_check CHECK (kind IN ('visitor', 'client', 'weekly', 'funnel', 'plan'));

-- Proof (expected: 1 column = plan_on boolean default false · 2 = true · 3 = true · 4 rows=<n> · on=0).
SELECT 1 AS n, 'column' AS what,
       (SELECT column_name || ' ' || data_type || ' default ' || column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_team_email_settings' AND column_name = 'plan_on') AS value
UNION ALL
SELECT 2, 'kind check allows plan', (SELECT (pg_get_constraintdef(oid) LIKE '%''plan''%')::text FROM pg_constraint WHERE conname = 'sales_team_email_sends_kind_check')
UNION ALL
SELECT 3, 'kind check keeps visitor + client + weekly + funnel', (SELECT (pg_get_constraintdef(oid) LIKE '%''visitor''%' AND pg_get_constraintdef(oid) LIKE '%''client''%' AND pg_get_constraintdef(oid) LIKE '%''weekly''%' AND pg_get_constraintdef(oid) LIKE '%''funnel''%')::text FROM pg_constraint WHERE conname = 'sales_team_email_sends_kind_check')
UNION ALL
SELECT 4, 'rows', 'rows=' || (SELECT count(*) FROM public.sales_team_email_settings) || ' · on=' || (SELECT count(*) FROM public.sales_team_email_settings WHERE plan_on)
ORDER BY n;
