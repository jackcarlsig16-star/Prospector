-- campaign-tracking-v1 Stage 2b.2 (amendment A-2) - the attribution window.
-- Supabase SQL editor: paste -> Run. Idempotent. One nullable number on sales_settings; no row changes, nothing seeded.
-- A meeting, an opportunity or a signing is credited to the campaign with the last delivered email inside this many
-- days before it. NULL = the plan's 30 days, in code. Until this has run the window reads as 30 and Settings says so.
ALTER TABLE public.sales_settings ADD COLUMN IF NOT EXISTS campaign_attribution_days int CHECK (campaign_attribution_days IS NULL OR campaign_attribution_days BETWEEN 1 AND 365);

-- Proof (expected: 1 · 0).
SELECT (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_settings' AND column_name = 'campaign_attribution_days')
    || ' · ' || (SELECT count(*)::text FROM public.sales_settings WHERE campaign_attribution_days IS NOT NULL) AS "column · rows with it set";
