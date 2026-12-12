-- home-top-visiting-v1 + G2 basis state (rulings Dec 12 9:45 AM, Part 1).
-- Run in: Supabase Dashboard -> SQL Editor -> New query -> paste -> Run. Idempotent. One nullable column.
-- No existing row changes, nothing is seeded, nothing is backfilled.
--
-- sales_settings.scorecard_g2_basis  NEW - the basis the High-intent lives (G2) target is read on:
--   'prospector' = Prospector's own tiers A and B · 'file' = the file's own cut · NULL = not settled.
-- While it is NULL the G2 gauge prints its actual and its target in grey and is read against nothing (no colour, out
-- of the bottleneck and the red-weeks run). The owner types it on Settings > Plan; every change is a
-- sales_settings_events row, so it has an Undo.
-- RLS and grants: sales_settings keeps what it has (members read, every write is the server's).

BEGIN;

ALTER TABLE public.sales_settings
  ADD COLUMN IF NOT EXISTS scorecard_g2_basis text CHECK (scorecard_g2_basis IS NULL OR scorecard_g2_basis IN ('prospector', 'file'));

COMMIT;

-- Proof - expect:
--   1  g2 basis column   text · nullable=YES · check=true
--   2  rows untouched    settings=<the count before> · typed=0
SELECT 1 AS n, 'g2 basis column' AS item,
  (SELECT data_type || ' · nullable=' || is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_settings' AND column_name = 'scorecard_g2_basis') ||
  ' · check=' || (SELECT coalesce(bool_or(pg_get_constraintdef(oid) LIKE '%scorecard_g2_basis%''prospector''%''file''%'), false) FROM pg_constraint WHERE conrelid = 'public.sales_settings'::regclass AND contype = 'c') AS found
UNION ALL SELECT 2, 'rows untouched',
  'settings=' || (SELECT count(*) FROM public.sales_settings) || ' · typed=' || (SELECT count(*) FROM public.sales_settings WHERE scorecard_g2_basis IS NOT NULL)
ORDER BY 1;
