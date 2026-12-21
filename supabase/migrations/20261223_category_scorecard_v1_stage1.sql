-- category-scorecard-v1 Stage 1 (D1, D2, D4, D7 + Stage 0 rulings 1, 2, 6, 9) - the ONE migration of the spec.
-- Run in: Supabase Dashboard -> SQL Editor -> New query -> paste -> Run. Idempotent. Three empty tables, four
-- sales_verticals columns with no value set, one nullable settings column, three checks re-written.
-- NOTHING IS SEEDED: no category, no target, no lives figure, no vertical -> list mapping, no year start. No existing
-- value changes and nothing is backfilled: the mapping is the owner's on Settings > Verticals, the targets arrive by
-- the CSV import, the actuals by the Monday writer, a record's vertical by the daily Apollo read.
--
-- sales_category_weekly_targets    NEW - one row per workspace x vertical x week x measure (week_start = that week's
--   Monday). source 'imported' (the targets CSV; a month row split over its Mondays says so in detail.split) or
--   'typed'. A re-import updates an 'imported' row in place and never a 'typed' one.
-- sales_category_weekly_actuals    NEW - one row per workspace x vertical x week x measure, written by the Monday
--   writer's second pass ('read') or typed; 'read' never goes over 'typed'. There is no 'imported' actual: history is
--   never taken from the sheet. detail = the companies behind the number.
-- sales_category_scorecard_events  NEW - one row per targets import, per writer run, per typed value and per Apollo
--   list read (kind read_lists: its detail is the run's ledger - pages, accounts read, matched, written, unmatched, in
--   two lists); an Undo adds an 'undo' row and stamps the original; rows are never deleted.
--   All three: members read (s5_read, the policy sales_weekly_actuals has today), every write is the server's with
--   the service key.
--   vertical_key holds a key's shape, like every record's vertical: which keys exist is the server's check against
--   sales_verticals (an archived vertical keeps its rows; the "no vertical" row of ruling 8 is a key too).
--   measure: started · contacted · replied · first_meeting · signed (D3) and lives (the derived column, which the
--   targets file can carry a target for).
-- sales_verticals.apollo_label_ids + apollo_label_names  NEW (ruling 6: a LIST, not one id) - the Apollo account
--   lists this vertical reads from, and their names as last read (display only). Empty = reads nothing from Apollo.
-- sales_verticals.lives_via_channel + lives_basis        NEW (D4) - the modelled lives a signed partner of this
--   vertical stands for, and the one line that says where the figure comes from. NULL = not typed.
-- vertical_via on sales_opportunities / sales_targets / sales_goals - the CHECK admits 'apollo_list' beside the five
--   fills it has (ruling 1: NOT 'apollo_field'). A typed vertical stays what it is today: vertical set, vertical_via
--   NULL. No row changes.
-- No Apollo id column is added to sales_goals (ruling 2).
-- sales_settings.category_scorecard_start  NEW (D7, ruling 9) - the Monday the category scorecard counts from.
--   NULL = not typed: the reader then takes the first plan week, the week_start of the sales_weekly_targets row whose
--   label is 'W1' (label is the column that carries the W-label; 'Actual' and 'Ramp' rows come before it), and where
--   a workspace has no W1 row nothing defaults and the owner types the date. Written through writeSettings.

BEGIN;

CREATE TABLE IF NOT EXISTS public.sales_category_weekly_targets (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  vertical_key text NOT NULL CHECK (vertical_key ~ '^[a-z][a-z0-9_]{1,39}$'),
  week_start   date NOT NULL CHECK (extract(isodow FROM week_start) = 1),
  measure      text NOT NULL CHECK (measure IN ('started', 'contacted', 'replied', 'first_meeting', 'signed', 'lives')),
  target       numeric NOT NULL CHECK (target >= 0),
  source       text NOT NULL CHECK (source IN ('imported', 'typed')),
  detail       jsonb,
  typed_by     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  typed_at     timestamptz,
  updated_by   uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_category_weekly_targets_key UNIQUE (business_id, vertical_key, week_start, measure)
);
ALTER TABLE public.sales_category_weekly_targets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS s5_read ON public.sales_category_weekly_targets;
CREATE POLICY s5_read ON public.sales_category_weekly_targets FOR SELECT TO authenticated USING (public.is_member(business_id));
REVOKE ALL ON public.sales_category_weekly_targets FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.sales_category_weekly_targets FROM authenticated;

CREATE TABLE IF NOT EXISTS public.sales_category_weekly_actuals (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  vertical_key text NOT NULL CHECK (vertical_key ~ '^[a-z][a-z0-9_]{1,39}$'),
  week_start   date NOT NULL CHECK (extract(isodow FROM week_start) = 1),
  measure      text NOT NULL CHECK (measure IN ('started', 'contacted', 'replied', 'first_meeting', 'signed', 'lives')),
  value        numeric CHECK (value IS NULL OR value >= 0),
  source       text NOT NULL CHECK (source IN ('read', 'typed')),
  read_at      timestamptz,
  typed_by     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  typed_at     timestamptz,
  detail       jsonb,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_category_weekly_actuals_key UNIQUE (business_id, vertical_key, week_start, measure)
);
ALTER TABLE public.sales_category_weekly_actuals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS s5_read ON public.sales_category_weekly_actuals;
CREATE POLICY s5_read ON public.sales_category_weekly_actuals FOR SELECT TO authenticated USING (public.is_member(business_id));
REVOKE ALL ON public.sales_category_weekly_actuals FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.sales_category_weekly_actuals FROM authenticated;

CREATE TABLE IF NOT EXISTS public.sales_category_scorecard_events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('import_targets', 'type_target', 'write_actuals', 'type_actual', 'read_lists', 'undo')),
  vertical_key text,
  week_start   date,
  measure      text,
  before       jsonb,
  after        jsonb,
  detail       jsonb,
  by_user      uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  origin       text NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual', 'scout', 'system')),
  at           timestamptz NOT NULL DEFAULT now(),
  undone_at    timestamptz,
  undone_by    uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  undo_of      uuid REFERENCES public.sales_category_scorecard_events(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS sales_category_scorecard_events_at_idx ON public.sales_category_scorecard_events (business_id, kind, at DESC);
ALTER TABLE public.sales_category_scorecard_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS s5_read ON public.sales_category_scorecard_events;
CREATE POLICY s5_read ON public.sales_category_scorecard_events FOR SELECT TO authenticated USING (public.is_member(business_id));
REVOKE ALL ON public.sales_category_scorecard_events FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.sales_category_scorecard_events FROM authenticated;

ALTER TABLE public.sales_verticals
  ADD COLUMN IF NOT EXISTS apollo_label_ids   text[] NOT NULL DEFAULT '{}' CHECK (cardinality(apollo_label_ids) <= 20),
  ADD COLUMN IF NOT EXISTS apollo_label_names text[] NOT NULL DEFAULT '{}' CHECK (cardinality(apollo_label_names) <= 20),
  ADD COLUMN IF NOT EXISTS lives_via_channel  numeric CHECK (lives_via_channel IS NULL OR lives_via_channel >= 0),
  ADD COLUMN IF NOT EXISTS lives_basis        text CHECK (lives_basis IS NULL OR char_length(lives_basis) <= 140);

ALTER TABLE public.sales_opportunities DROP CONSTRAINT IF EXISTS sales_opportunities_vertical_via_check;
ALTER TABLE public.sales_targets       DROP CONSTRAINT IF EXISTS sales_targets_vertical_via_check;
ALTER TABLE public.sales_goals         DROP CONSTRAINT IF EXISTS sales_goals_vertical_via_check;
-- A via only ever stands beside a vertical; a vertical with no via is the member's typed one.
ALTER TABLE public.sales_opportunities ADD CONSTRAINT sales_opportunities_vertical_via_check CHECK (vertical_via IS NULL OR (vertical IS NOT NULL AND vertical_via IN ('industry', 'naics', 'sic', 'cohort', 'campaign', 'apollo_list')));
ALTER TABLE public.sales_targets       ADD CONSTRAINT sales_targets_vertical_via_check       CHECK (vertical_via IS NULL OR (vertical IS NOT NULL AND vertical_via IN ('industry', 'naics', 'sic', 'cohort', 'campaign', 'apollo_list')));
ALTER TABLE public.sales_goals         ADD CONSTRAINT sales_goals_vertical_via_check         CHECK (vertical_via IS NULL OR (vertical IS NOT NULL AND vertical_via IN ('industry', 'naics', 'sic', 'cohort', 'campaign', 'apollo_list')));

ALTER TABLE public.sales_settings
  ADD COLUMN IF NOT EXISTS category_scorecard_start date CHECK (category_scorecard_start IS NULL OR extract(isodow FROM category_scorecard_start) = 1);

COMMIT;

-- Proof. Expected, 10 rows:
--    1  table columns                     targets=12 · actuals=12 · events=15
--    2  sales_category_weekly_targets     rows=0 · rls=true · policies=1 (s5_read SELECT) · anon_select=false · browser_write=false
--    3  sales_category_weekly_actuals     rows=0 · rls=true · policies=1 (s5_read SELECT) · anon_select=false · browser_write=false
--    4  sales_category_scorecard_events   rows=0 · rls=true · policies=1 (s5_read SELECT) · anon_select=false · browser_write=false
--    5  sales_verticals columns           new=4 · total=20 · rows mapped=0 · rows with lives typed=0
--    6  vertical_via checks               admit apollo_list=3 · admit apollo_field=0
--    7  vertical_via values               apollo_list rows=0 · rows outside the six=0
--    8  sales_goals id columns            0   (no apollo id column added to partners)
--    9  settings                          column=1 · typed=0
--   10  keys · W1                         2 · 1 · first plan week 2027-01-04   (the two unique keys · the events index · sales_weekly_targets.label = 'W1')
SELECT 1 AS n, 'table columns' AS item,
  'targets=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_category_weekly_targets') ||
  ' · actuals=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_category_weekly_actuals') ||
  ' · events=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_category_scorecard_events') AS found
UNION ALL SELECT 2, 'sales_category_weekly_targets',
  'rows=' || (SELECT count(*) FROM public.sales_category_weekly_targets) ||
  ' · rls=' || (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.sales_category_weekly_targets'::regclass) ||
  ' · policies=' || (SELECT count(*) || coalesce(' (' || string_agg(policyname || ' ' || cmd, ', ') || ')', '') FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sales_category_weekly_targets') ||
  ' · anon_select=' || has_table_privilege('anon', 'public.sales_category_weekly_targets', 'SELECT') ||
  ' · browser_write=' || has_table_privilege('authenticated', 'public.sales_category_weekly_targets', 'INSERT, UPDATE, DELETE')
UNION ALL SELECT 3, 'sales_category_weekly_actuals',
  'rows=' || (SELECT count(*) FROM public.sales_category_weekly_actuals) ||
  ' · rls=' || (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.sales_category_weekly_actuals'::regclass) ||
  ' · policies=' || (SELECT count(*) || coalesce(' (' || string_agg(policyname || ' ' || cmd, ', ') || ')', '') FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sales_category_weekly_actuals') ||
  ' · anon_select=' || has_table_privilege('anon', 'public.sales_category_weekly_actuals', 'SELECT') ||
  ' · browser_write=' || has_table_privilege('authenticated', 'public.sales_category_weekly_actuals', 'INSERT, UPDATE, DELETE')
UNION ALL SELECT 4, 'sales_category_scorecard_events',
  'rows=' || (SELECT count(*) FROM public.sales_category_scorecard_events) ||
  ' · rls=' || (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.sales_category_scorecard_events'::regclass) ||
  ' · policies=' || (SELECT count(*) || coalesce(' (' || string_agg(policyname || ' ' || cmd, ', ') || ')', '') FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sales_category_scorecard_events') ||
  ' · anon_select=' || has_table_privilege('anon', 'public.sales_category_scorecard_events', 'SELECT') ||
  ' · browser_write=' || has_table_privilege('authenticated', 'public.sales_category_scorecard_events', 'INSERT, UPDATE, DELETE')
UNION ALL SELECT 5, 'sales_verticals columns',
  'new=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_verticals' AND column_name IN ('apollo_label_ids', 'apollo_label_names', 'lives_via_channel', 'lives_basis')) ||
  ' · total=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_verticals') ||
  ' · rows mapped=' || (SELECT count(*) FROM public.sales_verticals WHERE cardinality(apollo_label_ids) > 0 OR cardinality(apollo_label_names) > 0) ||
  ' · rows with lives typed=' || (SELECT count(*) FROM public.sales_verticals WHERE num_nonnulls(lives_via_channel, lives_basis) > 0)
UNION ALL SELECT 6, 'vertical_via checks',
  'admit apollo_list=' || (SELECT count(*) FROM pg_constraint WHERE conname IN ('sales_opportunities_vertical_via_check', 'sales_targets_vertical_via_check', 'sales_goals_vertical_via_check') AND pg_get_constraintdef(oid) LIKE '%''apollo_list''%') ||
  ' · admit apollo_field=' || (SELECT count(*) FROM pg_constraint WHERE conname IN ('sales_opportunities_vertical_via_check', 'sales_targets_vertical_via_check', 'sales_goals_vertical_via_check') AND pg_get_constraintdef(oid) LIKE '%''apollo_field''%')
UNION ALL SELECT 7, 'vertical_via values',
  'apollo_list rows=' || ((SELECT count(*) FROM public.sales_opportunities WHERE vertical_via = 'apollo_list') + (SELECT count(*) FROM public.sales_targets WHERE vertical_via = 'apollo_list') + (SELECT count(*) FROM public.sales_goals WHERE vertical_via = 'apollo_list')) ||
  ' · rows outside the six=' || ((SELECT count(*) FROM public.sales_opportunities WHERE vertical_via NOT IN ('industry', 'naics', 'sic', 'cohort', 'campaign', 'apollo_list')) + (SELECT count(*) FROM public.sales_targets WHERE vertical_via NOT IN ('industry', 'naics', 'sic', 'cohort', 'campaign', 'apollo_list')) + (SELECT count(*) FROM public.sales_goals WHERE vertical_via NOT IN ('industry', 'naics', 'sic', 'cohort', 'campaign', 'apollo_list')))
UNION ALL SELECT 8, 'sales_goals id columns', (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_goals' AND column_name IN ('apollo_account_id', 'apollo_org_id', 'apollo_organization_id'))
UNION ALL SELECT 9, 'settings',
  'column=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_settings' AND column_name = 'category_scorecard_start') ||
  ' · typed=' || (SELECT count(*) FROM public.sales_settings WHERE category_scorecard_start IS NOT NULL)
UNION ALL SELECT 10, 'keys · W1',
  (SELECT count(*) FROM pg_constraint WHERE conname IN ('sales_category_weekly_targets_key', 'sales_category_weekly_actuals_key')) || ' · ' ||
  (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'sales_category_scorecard_events_at_idx') ||
  ' · first plan week ' || coalesce((SELECT min(week_start)::text FROM public.sales_weekly_targets WHERE label = 'W1'), 'none')
ORDER BY 1;
