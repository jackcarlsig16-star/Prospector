-- company-context-v1 Stage 2 (rulings 2020) - how long a declined proposal stays suppressed.
-- Supabase SQL editor: paste -> Run. Idempotent. One nullable number on sales_settings; no row changes, nothing seeded.
-- A proposal with the same text and segment as one declined inside this many days is not proposed again by an import
-- or a call note. NULL = 90 days, in code. Until this has run the window reads as 90 and Settings says so.
ALTER TABLE public.sales_settings ADD COLUMN IF NOT EXISTS context_decline_days int CHECK (context_decline_days IS NULL OR context_decline_days BETWEEN 1 AND 730);

-- Proof (expected: 1 · 0).
SELECT (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_settings' AND column_name = 'context_decline_days')
    || ' · ' || (SELECT count(*)::text FROM public.sales_settings WHERE context_decline_days IS NOT NULL) AS "column · rows with it set";
