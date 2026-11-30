-- company-plan-v1 Stage 1b (Q4, Q3) - two things the Stage 1 code needs that 20261204_company_plan_v1_stage1.sql did
-- not carry. Supabase SQL editor: paste -> Run. Idempotent. No existing row changes; nothing is seeded.
-- 1. sales_settings.plan_tolerance_pct: how far from the pace line still reads "On pace" (Q4). NULL = the shipped
--    default in code (planMath.js DEFAULT_TOLERANCE_PCT); the owner sets it once in Settings > Plan.
-- 2. sales_flow_events.kind admits 'vertical_set': a record's typed vertical (the override of the derived one) is one
--    Activity line with its own Undo, like every other field a member changes on a record.
-- Until this has run: the tolerance reads the default and cannot be changed (503), and a typed vertical is refused (503).
ALTER TABLE public.sales_settings ADD COLUMN IF NOT EXISTS plan_tolerance_pct numeric CHECK (plan_tolerance_pct IS NULL OR (plan_tolerance_pct >= 0 AND plan_tolerance_pct <= 50));

ALTER TABLE public.sales_flow_events DROP CONSTRAINT IF EXISTS sales_flow_events_kind_check;
ALTER TABLE public.sales_flow_events ADD CONSTRAINT sales_flow_events_kind_check
  CHECK (kind IN ('deprioritize', 'bring_back', 'fit_set', 'assign', 'reply_move', 'meeting_move', 'they_replied', 'pin', 'pin_renew', 'unpin', 'restamp', 'call_link', 'call_unlink', 'funnel_check', 'vertical_set', 'undo'));

-- Proof (expected: 1 = 1 · 0 · 2 = true · 3 = true · 4 = 0).
SELECT 1 AS n, 'tolerance column · rows with one set' AS what, (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_settings' AND column_name = 'plan_tolerance_pct')
          || ' · ' || (SELECT count(*)::text FROM public.sales_settings WHERE plan_tolerance_pct IS NOT NULL) AS value
UNION ALL
SELECT 2, 'check allows vertical_set', (SELECT (pg_get_constraintdef(oid) LIKE '%''vertical_set''%')::text FROM pg_constraint WHERE conname = 'sales_flow_events_kind_check')
UNION ALL
SELECT 3, 'check keeps funnel_check + undo', (SELECT (pg_get_constraintdef(oid) LIKE '%''funnel_check''%' AND pg_get_constraintdef(oid) LIKE '%''undo''%')::text FROM pg_constraint WHERE conname = 'sales_flow_events_kind_check')
UNION ALL
SELECT 4, 'rows outside the check', (SELECT count(*)::text FROM public.sales_flow_events WHERE kind NOT IN ('deprioritize', 'bring_back', 'fit_set', 'assign', 'reply_move', 'meeting_move', 'they_replied', 'pin', 'pin_renew', 'unpin', 'restamp', 'call_link', 'call_unlink', 'funnel_check', 'vertical_set', 'undo'))
ORDER BY n;
