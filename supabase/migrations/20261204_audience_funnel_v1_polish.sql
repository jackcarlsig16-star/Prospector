-- audience-funnel-v1 polish (design rulings A-1 .. A-4, Nov 30).
-- 1. sales_flow_events.kind gains 'funnel_check': a member's check of one company in one funnel step ("looks right" /
--    "not a meeting" / "not a reply"), an Activity line on the record with Undo. It changes no column on any record;
--    the funnel read alone leaves a company out of a step while a "not ..." check stands.
-- 2. sales_settings gains the funnel model's three settings: the rule the audience estimate uses ('none' until an owner
--    picks one) and the investor version's two switches (show the estimate · name clients), both OFF.
-- Until this file has run: a check is refused (503), no estimate is shown and the three settings read none / off.
-- RLS and grants: both tables keep what they have.

ALTER TABLE public.sales_flow_events DROP CONSTRAINT IF EXISTS sales_flow_events_kind_check;
ALTER TABLE public.sales_flow_events ADD CONSTRAINT sales_flow_events_kind_check
  CHECK (kind IN ('deprioritize', 'bring_back', 'fit_set', 'assign', 'reply_move', 'meeting_move', 'they_replied', 'pin', 'pin_renew', 'unpin', 'restamp', 'call_link', 'call_unlink', 'funnel_check', 'undo'));

ALTER TABLE public.sales_settings ADD COLUMN IF NOT EXISTS funnel_range_rule text NOT NULL DEFAULT 'none' CHECK (funnel_range_rule IN ('none', 'quartiles', 'apollo_bands'));
ALTER TABLE public.sales_settings ADD COLUMN IF NOT EXISTS funnel_investor_estimate boolean NOT NULL DEFAULT false;
ALTER TABLE public.sales_settings ADD COLUMN IF NOT EXISTS funnel_investor_name_clients boolean NOT NULL DEFAULT false;

-- Proof (expected: 1 true · 2 true · 3 = 3 · 4 rows outside the check = 0 · 5 rule=none for every row, both switches off).
SELECT 1 AS n, 'check allows funnel_check' AS what, (SELECT (pg_get_constraintdef(oid) LIKE '%''funnel_check''%')::text FROM pg_constraint WHERE conname = 'sales_flow_events_kind_check') AS value
UNION ALL
SELECT 2, 'check keeps call_link + undo', (SELECT (pg_get_constraintdef(oid) LIKE '%''call_link''%' AND pg_get_constraintdef(oid) LIKE '%''undo''%')::text FROM pg_constraint WHERE conname = 'sales_flow_events_kind_check')
UNION ALL
SELECT 3, 'settings columns', (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_settings' AND column_name IN ('funnel_range_rule', 'funnel_investor_estimate', 'funnel_investor_name_clients'))
UNION ALL
SELECT 4, 'rows outside the check', (SELECT count(*)::text FROM public.sales_flow_events WHERE kind NOT IN ('deprioritize', 'bring_back', 'fit_set', 'assign', 'reply_move', 'meeting_move', 'they_replied', 'pin', 'pin_renew', 'unpin', 'restamp', 'call_link', 'call_unlink', 'funnel_check', 'undo'))
UNION ALL
SELECT 5, 'settings', (SELECT 'rows=' || count(*) || ' · rule none=' || count(*) FILTER (WHERE funnel_range_rule = 'none') || ' · switches on=' || count(*) FILTER (WHERE funnel_investor_estimate OR funnel_investor_name_clients) FROM public.sales_settings)
ORDER BY n;
