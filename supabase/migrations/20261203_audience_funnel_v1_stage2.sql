-- audience-funnel-v1 Stage 2 (T5) - the monthly account funnel email.
-- 1. sales_team_email_settings.funnel_on: the owner's switch "Account funnel email", OFF by default (it ships OFF; the
--    switch changes the next first-of-the-month only and never fires a send by itself).
-- 2. sales_team_email_sends.kind: the send log's CHECK admits 'funnel' beside 'visitor', 'client' and 'weekly', so the
--    one send path can log this email as its own kind. It goes to the visitor email's list (same recipients, same
--    domain rule) - no recipient column is added.
-- Until this file has run the code reads the switch as OFF, Settings shows no account funnel card, and an account
-- funnel send (a test included) is refused before anything leaves. RLS and grants: both tables keep what they have
-- (service key only).

ALTER TABLE public.sales_team_email_settings ADD COLUMN IF NOT EXISTS funnel_on boolean NOT NULL DEFAULT false;

DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
           WHERE conrelid = 'public.sales_team_email_sends'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%kind%visitor%'
  LOOP EXECUTE format('ALTER TABLE public.sales_team_email_sends DROP CONSTRAINT %I', c.conname); END LOOP;
END $$;
ALTER TABLE public.sales_team_email_sends ADD CONSTRAINT sales_team_email_sends_kind_check CHECK (kind IN ('visitor', 'client', 'weekly', 'funnel'));

-- Proof (expected: 1 column = funnel_on boolean default false · 2 kind check allows funnel = true · 3 rows=<n> · on=0).
SELECT 1 AS n, 'column' AS what,
       (SELECT column_name || ' ' || data_type || ' default ' || column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_team_email_settings' AND column_name = 'funnel_on') AS value
UNION ALL
SELECT 2, 'kind check allows funnel', (SELECT (pg_get_constraintdef(oid) LIKE '%funnel%')::text FROM pg_constraint WHERE conname = 'sales_team_email_sends_kind_check')
UNION ALL
SELECT 3, 'rows', 'rows=' || (SELECT count(*) FROM public.sales_team_email_settings) || ' · on=' || (SELECT count(*) FROM public.sales_team_email_settings WHERE funnel_on)
ORDER BY n;
