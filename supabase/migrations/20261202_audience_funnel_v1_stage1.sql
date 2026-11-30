-- audience-funnel-v1 Stage 1 (T3 + T6, rulings Q3 + Q5) - two small tables, one value list widened.
-- Run in: Supabase Dashboard -> SQL Editor -> New query -> paste -> Run
--
-- 1. sales_funnel_tiers: the likelihood tiers the OWNER types in Settings > Funnel model. Ships with NO rows and no
--    percentage anywhere: a tier is a name, a rule (a predicate over the per-account funnel fields, validated by the
--    one write route - the table only checks it is a JSON object), and likelihood_pct, which stays NULL until an owner
--    types it. enabled = false keeps a rule in the table without applying it (Q5: the distinct-visitor rules wait for
--    AUDIT visitor-counts-reconcile). set_by / set_at = who typed the row last.
-- 2. sales_funnel_snapshots: the roll-up and the tiers as they stood on a day, one row per workspace x day x cohort
--    (T6), so next month shows movement instead of a recompute of history. Written by the monthly job only.
-- 3. sales_targets.source value list gains 'outreach' (ruling Q3: a target made for an Apollo account we emailed that
--    had no record). A superset of 20261026_targets_source_value_check.sql; no row changes. Named
--    <table>_source_value_check per that file's rule (<table>_source_check is the source_kind shape - not touched).
-- Sibling-table RLS (sales_funnel_days, sales_manual_metrics): members read (s5_read), anon nothing; every write goes
-- through /api/sales/:businessId with the service key. Safe to run twice.

CREATE TABLE IF NOT EXISTS public.sales_funnel_tiers (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id    uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  tier           text NOT NULL CHECK (length(btrim(tier)) BETWEEN 1 AND 60),
  rule           jsonb NOT NULL CHECK (jsonb_typeof(rule) = 'object'),
  likelihood_pct numeric CHECK (likelihood_pct IS NULL OR (likelihood_pct >= 0 AND likelihood_pct <= 100)),
  enabled        boolean NOT NULL DEFAULT true,
  sort           integer NOT NULL DEFAULT 0,
  note           text CHECK (note IS NULL OR length(note) <= 300),
  set_by         uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  set_at         timestamptz NOT NULL DEFAULT now(),
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, tier)
);

CREATE TABLE IF NOT EXISTS public.sales_funnel_snapshots (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  taken_on    date NOT NULL,
  cohort      text NOT NULL CHECK (length(cohort) BETWEEN 1 AND 40),
  json        jsonb NOT NULL CHECK (jsonb_typeof(json) = 'object'),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, taken_on, cohort)
);

ALTER TABLE public.sales_funnel_tiers     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_funnel_snapshots ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS s5_read ON public.sales_funnel_tiers;
DROP POLICY IF EXISTS s5_read ON public.sales_funnel_snapshots;
CREATE POLICY s5_read ON public.sales_funnel_tiers     FOR SELECT TO authenticated USING (public.is_member(business_id));
CREATE POLICY s5_read ON public.sales_funnel_snapshots FOR SELECT TO authenticated USING (public.is_member(business_id));
REVOKE ALL ON public.sales_funnel_tiers     FROM anon;
REVOKE ALL ON public.sales_funnel_snapshots FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.sales_funnel_tiers     FROM authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.sales_funnel_snapshots FROM authenticated;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.sales_targets WHERE source NOT IN ('note', 'scout', 'web_visit', 'manual', 'outreach')) THEN
    RAISE EXCEPTION 'sales_targets.source has values outside note|scout|web_visit|manual|outreach - fix rows first';
  END IF;
END $$;
ALTER TABLE public.sales_targets DROP CONSTRAINT IF EXISTS sales_targets_source_value_check;
ALTER TABLE public.sales_targets ADD CONSTRAINT sales_targets_source_value_check
  CHECK (source IN ('note', 'scout', 'web_visit', 'manual', 'outreach'));

-- Proof (expected right after this runs:
--   1 tiers     columns=11 · rows=0 · rows with a percentage=0
--   2 snapshots columns=5 · rows=0
--   3 tiers rls     rls=true · policies=1 · anon_select=false · authenticated_insert=false
--   4 snapshots rls rls=true · policies=1 · anon_select=false · authenticated_insert=false
--   5 targets source check   sales_targets_source_value_check · outreach=true · the four old values=true
--   6 targets by source      note=69 · web_visit=234 (as read Nov 30; no row changes - outreach=0 until Stage 1's code runs)
--   7 records created / doubles folded   0 / 0 here - this file creates no record (Q3 uses existing tables; the Stage 1
--     report prints the created count and the folded doubles)
SELECT 1 AS n, 'tiers' AS what,
       'columns=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_funnel_tiers') ||
       ' · rows=' || (SELECT count(*) FROM public.sales_funnel_tiers) ||
       ' · rows with a percentage=' || (SELECT count(*) FROM public.sales_funnel_tiers WHERE likelihood_pct IS NOT NULL) AS value
UNION ALL
SELECT 2, 'snapshots',
       'columns=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_funnel_snapshots') ||
       ' · rows=' || (SELECT count(*) FROM public.sales_funnel_snapshots)
UNION ALL
SELECT 3, 'tiers rls',
       'rls=' || (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.sales_funnel_tiers'::regclass) ||
       ' · policies=' || (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sales_funnel_tiers') ||
       ' · anon_select=' || has_table_privilege('anon', 'public.sales_funnel_tiers', 'SELECT') ||
       ' · authenticated_insert=' || has_table_privilege('authenticated', 'public.sales_funnel_tiers', 'INSERT')
UNION ALL
SELECT 4, 'snapshots rls',
       'rls=' || (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.sales_funnel_snapshots'::regclass) ||
       ' · policies=' || (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sales_funnel_snapshots') ||
       ' · anon_select=' || has_table_privilege('anon', 'public.sales_funnel_snapshots', 'SELECT') ||
       ' · authenticated_insert=' || has_table_privilege('authenticated', 'public.sales_funnel_snapshots', 'INSERT')
UNION ALL
SELECT 5, 'targets source check',
       coalesce((SELECT string_agg(conname, ', ' ORDER BY conname) FROM pg_constraint
                  WHERE conrelid = 'public.sales_targets'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ~ '\(source = ANY'), 'MISSING') ||
       ' · outreach=' || coalesce((SELECT (pg_get_constraintdef(oid) LIKE '%''outreach''%')::text FROM pg_constraint WHERE conrelid = 'public.sales_targets'::regclass AND conname = 'sales_targets_source_value_check'), 'MISSING') ||
       ' · the four old values=' || coalesce((SELECT bool_and(pg_get_constraintdef(c.oid) LIKE '%''' || k || '''%')::text FROM pg_constraint c, unnest(ARRAY['note', 'scout', 'web_visit', 'manual']) k WHERE c.conrelid = 'public.sales_targets'::regclass AND c.conname = 'sales_targets_source_value_check'), 'MISSING')
UNION ALL
SELECT 6, 'targets by source',
       coalesce((SELECT string_agg(source || '=' || n, ' · ' ORDER BY source) FROM (SELECT source, count(*) AS n FROM public.sales_targets GROUP BY source) s), 'no rows')
UNION ALL
SELECT 7, 'records created / doubles folded', '0 / 0 - this file creates no record'
ORDER BY n;
