-- company-plan-v1 Stage 1 (C1, Q3, Q6) - the plan's goal lines, their events, a typed vertical on the three record
-- tables, and a to-do link to a plan goal. Nothing is seeded: no goal, target, tolerance or vertical value.
-- 1. sales_plan_goals: one row per line of the plan (the vision line, a company goal, its quarters, months, weeks; a
--    vertical owner's goal is a child of the matching company goal). "To date" is never stored - it is read from the
--    Funnel or the Scorecard. A week row whose measure is a Scorecard metric holds NO target: that number lives in
--    sales_metric_targets, written through the existing weekly-goal route. Rows are archived, never deleted.
-- 2. sales_plan_goal_events: every change to a line (the todo-events shape: before / after, who, when, undo).
-- 3. vertical (nullable) on sales_opportunities, sales_targets, sales_goals: the typed override of the derived
--    vertical. The derivation is read-time and fills nothing here.
-- 4. sales_week_goals.link_type admits 'plan_goal': a to-do that counts toward a goal.
-- RLS: members read both new tables; every write goes through /api/sales with the service key (no write policy).

CREATE TABLE IF NOT EXISTS public.sales_plan_goals (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  year            int  NOT NULL CHECK (year BETWEEN 2026 AND 2100),
  parent_id       uuid REFERENCES public.sales_plan_goals(id) ON DELETE SET NULL,
  level           text NOT NULL CHECK (level IN ('company', 'quarter', 'month', 'week')),
  name            text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  measure_kind    text CHECK (measure_kind IS NULL OR measure_kind IN ('outcome_confirm', 'outcome_date', 'funnel', 'scorecard')),
  measure_key     text CHECK (measure_key IS NULL OR length(measure_key) BETWEEN 1 AND 80),
  vertical        text CHECK (vertical IS NULL OR vertical IN ('hospitality', 'real_estate', 'wealth_banks_credit_unions', 'government', 'brokers_consultants', 'peo_platforms', 'membership')),
  owner_user_id   uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  period_start    date NOT NULL,
  period_end      date NOT NULL,
  target          numeric CHECK (target IS NULL OR target >= 0),
  split           text CHECK (split IS NULL OR split IN ('even', 'typed')),
  how             jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(how) = 'array'),
  obstacle        text CHECK (obstacle IS NULL OR length(obstacle) <= 140),
  status_override text CHECK (status_override IS NULL OR status_override = 'done'),
  archived_at     timestamptz,
  created_by      uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_plan_goals_period_check CHECK (period_start <= period_end),
  CONSTRAINT sales_plan_goals_measure_check CHECK ((measure_kind IS NULL) = (measure_key IS NULL)),
  CONSTRAINT sales_plan_goals_week_target_check CHECK (NOT (level = 'week' AND measure_kind = 'scorecard' AND target IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS sales_plan_goals_year_idx   ON public.sales_plan_goals (business_id, year, level, period_start) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS sales_plan_goals_parent_idx ON public.sales_plan_goals (parent_id) WHERE parent_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.sales_plan_goal_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  goal_id     uuid NOT NULL REFERENCES public.sales_plan_goals(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('create', 'edit', 'target', 'split', 'assign', 'confirm', 'done', 'archive', 'restore', 'undo')),
  before      jsonb NOT NULL DEFAULT '{}'::jsonb,
  after       jsonb NOT NULL DEFAULT '{}'::jsonb,
  note        text CHECK (note IS NULL OR length(note) <= 300),
  by_user     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  at          timestamptz NOT NULL DEFAULT now(),
  undone_at   timestamptz,
  undone_by   uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  undo_of     uuid REFERENCES public.sales_plan_goal_events(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS sales_plan_goal_events_goal_idx ON public.sales_plan_goal_events (business_id, goal_id, at);

ALTER TABLE public.sales_plan_goals       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_plan_goal_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS s5_read ON public.sales_plan_goals;
DROP POLICY IF EXISTS s5_read ON public.sales_plan_goal_events;
CREATE POLICY s5_read ON public.sales_plan_goals       FOR SELECT TO authenticated USING (public.is_member(business_id));
CREATE POLICY s5_read ON public.sales_plan_goal_events FOR SELECT TO authenticated USING (public.is_member(business_id));
REVOKE ALL ON public.sales_plan_goals       FROM anon;
REVOKE ALL ON public.sales_plan_goal_events FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.sales_plan_goals       FROM authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.sales_plan_goal_events FROM authenticated;

ALTER TABLE public.sales_opportunities ADD COLUMN IF NOT EXISTS vertical text;
ALTER TABLE public.sales_targets       ADD COLUMN IF NOT EXISTS vertical text;
ALTER TABLE public.sales_goals         ADD COLUMN IF NOT EXISTS vertical text;
ALTER TABLE public.sales_opportunities DROP CONSTRAINT IF EXISTS sales_opportunities_vertical_check;
ALTER TABLE public.sales_targets       DROP CONSTRAINT IF EXISTS sales_targets_vertical_check;
ALTER TABLE public.sales_goals         DROP CONSTRAINT IF EXISTS sales_goals_vertical_check;
ALTER TABLE public.sales_opportunities ADD CONSTRAINT sales_opportunities_vertical_check CHECK (vertical IS NULL OR vertical IN ('hospitality', 'real_estate', 'wealth_banks_credit_unions', 'government', 'brokers_consultants', 'peo_platforms', 'membership'));
ALTER TABLE public.sales_targets       ADD CONSTRAINT sales_targets_vertical_check       CHECK (vertical IS NULL OR vertical IN ('hospitality', 'real_estate', 'wealth_banks_credit_unions', 'government', 'brokers_consultants', 'peo_platforms', 'membership'));
ALTER TABLE public.sales_goals         ADD CONSTRAINT sales_goals_vertical_check         CHECK (vertical IS NULL OR vertical IN ('hospitality', 'real_estate', 'wealth_banks_credit_unions', 'government', 'brokers_consultants', 'peo_platforms', 'membership'));

ALTER TABLE public.sales_week_goals DROP CONSTRAINT IF EXISTS sales_week_goals_link_check;
ALTER TABLE public.sales_week_goals ADD CONSTRAINT sales_week_goals_link_check CHECK (
  (link_type IS NULL AND link_id IS NULL)
  OR (link_type IN ('commitment', 'metric', 'partner', 'company', 'target', 'opportunity', 'employer', 'todo', 'plan_goal') AND length(trim(link_id)) > 0)
);

-- Proof (expected: 1 = 2 tables · 2 = 2 policies, both SELECT · 3 = 3 vertical columns, 0 set · 4 = true ·
-- 5 = the link check's own text · 6 = 0 rows in either new table).
SELECT 1 AS n, 'tables' AS what, (SELECT count(*)::text FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('sales_plan_goals', 'sales_plan_goal_events')) AS value
UNION ALL
SELECT 2, 'policies', (SELECT count(*) || ' · ' || string_agg(DISTINCT cmd, ',') FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('sales_plan_goals', 'sales_plan_goal_events'))
UNION ALL
SELECT 3, 'vertical columns · values set', (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'vertical' AND table_name IN ('sales_opportunities', 'sales_targets', 'sales_goals'))
          || ' · ' || ((SELECT count(*) FROM public.sales_opportunities WHERE vertical IS NOT NULL) + (SELECT count(*) FROM public.sales_targets WHERE vertical IS NOT NULL) + (SELECT count(*) FROM public.sales_goals WHERE vertical IS NOT NULL))::text
UNION ALL
SELECT 4, 'link check allows plan_goal', (SELECT (pg_get_constraintdef(oid) LIKE '%''plan_goal''%')::text FROM pg_constraint WHERE conname = 'sales_week_goals_link_check')
UNION ALL
SELECT 5, 'link check', (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'sales_week_goals_link_check')
UNION ALL
SELECT 6, 'rows', ((SELECT count(*) FROM public.sales_plan_goals) + (SELECT count(*) FROM public.sales_plan_goal_events))::text
ORDER BY n;
