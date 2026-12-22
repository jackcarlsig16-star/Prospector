-- goals-loop-v1 Stage 1 (the STAGE 1 block of rulings 2026-12-22-0115: rulings 1, 2, 3, 5, 9, 12, 14, 15).
-- Run in: Supabase Dashboard -> SQL Editor -> New query -> paste -> Run. Idempotent. Two empty tables, ten columns
-- with no value set, three CHECKs widened, one CHECK added.
-- NOTHING IS SEEDED: no goal, target, rate, cap, date, shape, milestone, lever or channel figure. The ONE row write is
-- the phase backfill on sales_weekly_targets, taken from each row's own label (updated_at is left as it is).
--
-- sales_goal_settings        NEW (ruling 1) - one row per workspace x key: the owner-typed inputs the regenerator and
--   the Year view read. value jsonb (a number, a date as text, true / false, a line of text, or a list of four for the
--   two per-quarter keys); basis = the one line that says where the value comes from (<= 200). No row = "not set".
--   The 31 keys: goal_lives · goal_floor · count_lives_from · tracking_start · ramp_start · quarter_added_lives (list
--   of 4) · direct_total · q1_all_direct · shape_start · shape_end · meetings_dec · meetings_q1_start ·
--   meetings_q1_end · meetings_q2 · meetings_q3 · meetings_q4 · meetings_partner_discount · reply_rate · close_rate ·
--   sign_lag_weeks · lives_per_signed_employer · qualified_per_week · partners_target_q (list of 4) ·
--   fortune500_year_end · lever_days · lever_reply_days · lever_deal_days (ruling 14) · quarter_milestone_q1 … q4
--   (ruling 12). The scorecard_* columns on sales_settings (caps, senders, green / amber, rate weeks) stay there.
-- sales_goal_setting_events  NEW (ruling 1) - one row per changed key (old / new value and basis, who, when);
--   batch_id = one id across every key of one import, so the import undoes as one. Rows are never deleted.
--   Both: members read (s5_read, as sales_settings_events has today), every write is the server's with the service key.
-- sales_weekly_targets       sources jsonb + basis jsonb (ruling 2): { <target column>: 'formula' | 'typed' |
--   'imported' } and { <target column>: the line that says why }; a column absent from sources = imported, so the 63
--   rows are not backfilled. replies_target · signed_employers_target · qualified_employers_target (ruling 3): NULL =
--   no target. lever (ruling 9): the lever chosen when the week was set; NULL = none stored, Today computes it.
--   phase (ruling 5): now CHECKed history | ramp | plan (NULL still allowed) and backfilled from the label:
--   Actual -> history · Ramp -> ramp · W<n> -> plan.
-- sales_weekly_actuals.measure  the CHECK admits 'qualified_employers' and 'signed_employers' beside the nine it has.
-- sales_weekly_events.kind      the CHECK admits 'regenerate' · 'week_set' · 'settings_import' beside the seven it has.
-- sales_channels (ruling 15 / rulings 2026-12-21-2200): eoy_goal_count + eoy_goal_label (the typed end-of-year goal
--   and its noun, <= 60) · status planned | proposed (default planned) · parent_key (a ch_ key, NULL = top level;
--   which keys exist is the server's check). No channel row changes.

BEGIN;

CREATE TABLE IF NOT EXISTS public.sales_goal_settings (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  key         text NOT NULL,
  value       jsonb,
  basis       text CHECK (basis IS NULL OR char_length(basis) <= 200),
  updated_by  uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_goal_settings_key_key UNIQUE (business_id, key),
  CONSTRAINT sales_goal_settings_key_check CHECK (key IN (
    'goal_lives', 'goal_floor', 'count_lives_from', 'tracking_start', 'ramp_start', 'quarter_added_lives',
    'direct_total', 'q1_all_direct', 'shape_start', 'shape_end', 'meetings_dec', 'meetings_q1_start',
    'meetings_q1_end', 'meetings_q2', 'meetings_q3', 'meetings_q4', 'meetings_partner_discount', 'reply_rate',
    'close_rate', 'sign_lag_weeks', 'lives_per_signed_employer', 'qualified_per_week', 'partners_target_q',
    'fortune500_year_end', 'lever_days', 'lever_reply_days', 'lever_deal_days', 'quarter_milestone_q1',
    'quarter_milestone_q2', 'quarter_milestone_q3', 'quarter_milestone_q4'))
);

CREATE TABLE IF NOT EXISTS public.sales_goal_setting_events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id   uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  key           text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{0,79}$'),
  kind          text NOT NULL DEFAULT 'set' CHECK (kind IN ('set', 'undo')),
  old_value     jsonb,
  new_value     jsonb,
  old_basis     text,
  new_basis     text,
  actor_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  origin        text NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual', 'scout', 'system')),
  batch_id      uuid,
  at            timestamptz NOT NULL DEFAULT now(),
  undone_at     timestamptz,
  undone_by     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  undo_of       uuid REFERENCES public.sales_goal_setting_events(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS sales_goal_setting_events_at_idx ON public.sales_goal_setting_events (business_id, at DESC);
CREATE INDEX IF NOT EXISTS sales_goal_setting_events_batch_idx ON public.sales_goal_setting_events (business_id, batch_id) WHERE batch_id IS NOT NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['sales_goal_settings', 'sales_goal_setting_events'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS s5_read ON public.%I', t);
    EXECUTE format('CREATE POLICY s5_read ON public.%I FOR SELECT TO authenticated USING (public.is_member(business_id))', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.%I FROM authenticated', t);
  END LOOP;
END $$;

ALTER TABLE public.sales_weekly_targets
  ADD COLUMN IF NOT EXISTS sources                    jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(sources) = 'object'),
  ADD COLUMN IF NOT EXISTS basis                      jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(basis) = 'object'),
  ADD COLUMN IF NOT EXISTS replies_target             numeric CHECK (replies_target IS NULL OR replies_target >= 0),
  ADD COLUMN IF NOT EXISTS signed_employers_target    numeric CHECK (signed_employers_target IS NULL OR signed_employers_target >= 0),
  ADD COLUMN IF NOT EXISTS qualified_employers_target numeric CHECK (qualified_employers_target IS NULL OR qualified_employers_target >= 0),
  ADD COLUMN IF NOT EXISTS lever                      text CHECK (lever IS NULL OR lever ~ '^[a-z][a-z0-9_]{1,39}$');

UPDATE public.sales_weekly_targets
   SET phase = CASE WHEN label = 'Actual' THEN 'history' WHEN label = 'Ramp' THEN 'ramp' ELSE 'plan' END
 WHERE phase IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.sales_weekly_targets'::regclass AND conname = 'sales_weekly_targets_phase_value_check') THEN
    ALTER TABLE public.sales_weekly_targets ADD CONSTRAINT sales_weekly_targets_phase_value_check
      CHECK (phase IS NULL OR phase IN ('history', 'ramp', 'plan'));
  END IF;
END $$;

DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
           WHERE conrelid = 'public.sales_weekly_actuals'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%measure%first_meetings%'
  LOOP EXECUTE format('ALTER TABLE public.sales_weekly_actuals DROP CONSTRAINT %I', c.conname); END LOOP;
  FOR c IN SELECT conname FROM pg_constraint
           WHERE conrelid = 'public.sales_weekly_events'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%kind%import_targets%'
  LOOP EXECUTE format('ALTER TABLE public.sales_weekly_events DROP CONSTRAINT %I', c.conname); END LOOP;
END $$;

ALTER TABLE public.sales_weekly_actuals ADD CONSTRAINT sales_weekly_actuals_measure_check
  CHECK (measure IN ('first_meetings', 'lives_signed', 'emails_delivered', 'fortune500_reached', 'high_intent_lives',
                     'replies', 'linkedin_tasks', 'accounts_touched', 'new_employers_reached',
                     'qualified_employers', 'signed_employers'));
ALTER TABLE public.sales_weekly_events ADD CONSTRAINT sales_weekly_events_kind_check
  CHECK (kind IN ('import_targets', 'import_fortune500', 'write_actuals', 'type_actual', 'undo', 'decision', 'suggest_apply',
                  'regenerate', 'week_set', 'settings_import'));

ALTER TABLE public.sales_channels
  ADD COLUMN IF NOT EXISTS eoy_goal_count int  CHECK (eoy_goal_count IS NULL OR eoy_goal_count >= 0),
  ADD COLUMN IF NOT EXISTS eoy_goal_label text CHECK (eoy_goal_label IS NULL OR char_length(eoy_goal_label) <= 60),
  ADD COLUMN IF NOT EXISTS status         text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'proposed')),
  ADD COLUMN IF NOT EXISTS parent_key     text CHECK (parent_key IS NULL OR parent_key ~ '^ch_[a-z0-9_]{1,37}$');

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.sales_channels'::regclass AND conname = 'sales_channels_parent_not_self_check') THEN
    ALTER TABLE public.sales_channels ADD CONSTRAINT sales_channels_parent_not_self_check
      CHECK (parent_key IS NULL OR parent_key <> key);
  END IF;
END $$;

COMMIT;

-- Proof. Expected, 10 rows:
--    1  table columns               settings=7 · setting events=15 · targets=33 · actuals=11 · weekly events=14 · channels=25
--    2  sales_goal_settings         rows=0 · rls=true · policies=1 (s5_read SELECT) · anon_select=false · browser_write=false
--    3  sales_goal_setting_events   rows=0 · rls=true · policies=1 (s5_read SELECT) · anon_select=false · browser_write=false
--    4  setting keys                31 · 1 · 2   (keys the CHECK lists · the unique key · the events' two indexes)
--    5  targets columns             6 · sources typed=0 · basis typed=0 · new targets typed=0 · lever set=0
--    6  phase                       check=1 · rows=63 · history=8 · ramp=3 · plan=52 · null=0 · label disagrees=0
--    7  measure check               1 · two new=true · nine kept=true
--    8  event kind check            1 · three new=true · seven kept=true
--    9  sales_channels              new=4 · status default planned=true · parent check=1 · proposed=0 · with parent=0 · eoy typed=0
--   10  rows of the new words       events=0 · actuals=0
SELECT 1 AS n, 'table columns' AS item,
  'settings=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_goal_settings') ||
  ' · setting events=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_goal_setting_events') ||
  ' · targets=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_weekly_targets') ||
  ' · actuals=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_weekly_actuals') ||
  ' · weekly events=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_weekly_events') ||
  ' · channels=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_channels') AS found
UNION ALL SELECT 2, 'sales_goal_settings',
  'rows=' || (SELECT count(*) FROM public.sales_goal_settings) ||
  ' · rls=' || (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.sales_goal_settings'::regclass) ||
  ' · policies=' || (SELECT count(*) || coalesce(' (' || string_agg(policyname || ' ' || cmd, ', ') || ')', '') FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sales_goal_settings') ||
  ' · anon_select=' || has_table_privilege('anon', 'public.sales_goal_settings', 'SELECT') ||
  ' · browser_write=' || has_table_privilege('authenticated', 'public.sales_goal_settings', 'INSERT, UPDATE, DELETE')
UNION ALL SELECT 3, 'sales_goal_setting_events',
  'rows=' || (SELECT count(*) FROM public.sales_goal_setting_events) ||
  ' · rls=' || (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.sales_goal_setting_events'::regclass) ||
  ' · policies=' || (SELECT count(*) || coalesce(' (' || string_agg(policyname || ' ' || cmd, ', ') || ')', '') FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sales_goal_setting_events') ||
  ' · anon_select=' || has_table_privilege('anon', 'public.sales_goal_setting_events', 'SELECT') ||
  ' · browser_write=' || has_table_privilege('authenticated', 'public.sales_goal_setting_events', 'INSERT, UPDATE, DELETE')
UNION ALL SELECT 4, 'setting keys',
  (SELECT ((length(pg_get_constraintdef(oid)) - length(replace(pg_get_constraintdef(oid), '''', ''))) / 2)::text FROM pg_constraint WHERE conname = 'sales_goal_settings_key_check') || ' · ' ||
  (SELECT count(*) FROM pg_constraint WHERE conname = 'sales_goal_settings_key_key') || ' · ' ||
  (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname IN ('sales_goal_setting_events_at_idx', 'sales_goal_setting_events_batch_idx'))
UNION ALL SELECT 5, 'targets columns',
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_weekly_targets' AND column_name IN ('sources', 'basis', 'replies_target', 'signed_employers_target', 'qualified_employers_target', 'lever')) ||
  ' · sources typed=' || (SELECT count(*) FROM public.sales_weekly_targets WHERE sources <> '{}'::jsonb) ||
  ' · basis typed=' || (SELECT count(*) FROM public.sales_weekly_targets WHERE basis <> '{}'::jsonb) ||
  ' · new targets typed=' || (SELECT count(*) FROM public.sales_weekly_targets WHERE num_nonnulls(replies_target, signed_employers_target, qualified_employers_target) > 0) ||
  ' · lever set=' || (SELECT count(*) FROM public.sales_weekly_targets WHERE lever IS NOT NULL)
UNION ALL SELECT 6, 'phase',
  'check=' || (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.sales_weekly_targets'::regclass AND conname = 'sales_weekly_targets_phase_value_check') ||
  (SELECT ' · rows=' || count(*) || ' · history=' || count(*) FILTER (WHERE phase = 'history') || ' · ramp=' || count(*) FILTER (WHERE phase = 'ramp') ||
          ' · plan=' || count(*) FILTER (WHERE phase = 'plan') || ' · null=' || count(*) FILTER (WHERE phase IS NULL) ||
          ' · label disagrees=' || count(*) FILTER (WHERE phase IS DISTINCT FROM CASE WHEN label = 'Actual' THEN 'history' WHEN label = 'Ramp' THEN 'ramp' ELSE 'plan' END)
   FROM public.sales_weekly_targets)
UNION ALL SELECT 7, 'measure check',
  (SELECT count(*) || ' · two new=' || coalesce(bool_and(pg_get_constraintdef(oid) LIKE '%qualified_employers%' AND pg_get_constraintdef(oid) LIKE '%signed_employers%'), false) ||
          ' · nine kept=' || coalesce(bool_and(pg_get_constraintdef(oid) LIKE '%first_meetings%' AND pg_get_constraintdef(oid) LIKE '%lives_signed%' AND
            pg_get_constraintdef(oid) LIKE '%emails_delivered%' AND pg_get_constraintdef(oid) LIKE '%fortune500_reached%' AND pg_get_constraintdef(oid) LIKE '%high_intent_lives%' AND
            pg_get_constraintdef(oid) LIKE '%replies%' AND pg_get_constraintdef(oid) LIKE '%linkedin_tasks%' AND pg_get_constraintdef(oid) LIKE '%accounts_touched%' AND
            pg_get_constraintdef(oid) LIKE '%new_employers_reached%'), false)
   FROM pg_constraint WHERE conrelid = 'public.sales_weekly_actuals'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%first_meetings%')
UNION ALL SELECT 8, 'event kind check',
  (SELECT count(*) || ' · three new=' || coalesce(bool_and(pg_get_constraintdef(oid) LIKE '%regenerate%' AND pg_get_constraintdef(oid) LIKE '%week_set%' AND pg_get_constraintdef(oid) LIKE '%settings_import%'), false) ||
          ' · seven kept=' || coalesce(bool_and(pg_get_constraintdef(oid) LIKE '%import_targets%' AND pg_get_constraintdef(oid) LIKE '%import_fortune500%' AND
            pg_get_constraintdef(oid) LIKE '%write_actuals%' AND pg_get_constraintdef(oid) LIKE '%type_actual%' AND pg_get_constraintdef(oid) LIKE '%undo%' AND
            pg_get_constraintdef(oid) LIKE '%decision%' AND pg_get_constraintdef(oid) LIKE '%suggest_apply%'), false)
   FROM pg_constraint WHERE conrelid = 'public.sales_weekly_events'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%import_targets%')
UNION ALL SELECT 9, 'sales_channels',
  'new=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_channels' AND column_name IN ('eoy_goal_count', 'eoy_goal_label', 'status', 'parent_key')) ||
  ' · status default planned=' || coalesce((SELECT column_default LIKE '%planned%' AND is_nullable = 'NO' FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_channels' AND column_name = 'status'), false) ||
  ' · parent check=' || (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.sales_channels'::regclass AND conname = 'sales_channels_parent_not_self_check') ||
  ' · proposed=' || (SELECT count(*) FROM public.sales_channels WHERE status = 'proposed') ||
  ' · with parent=' || (SELECT count(*) FROM public.sales_channels WHERE parent_key IS NOT NULL) ||
  ' · eoy typed=' || (SELECT count(*) FROM public.sales_channels WHERE num_nonnulls(eoy_goal_count, eoy_goal_label) > 0)
UNION ALL SELECT 10, 'rows of the new words',
  'events=' || (SELECT count(*) FROM public.sales_weekly_events WHERE kind IN ('regenerate', 'week_set', 'settings_import')) ||
  ' · actuals=' || (SELECT count(*) FROM public.sales_weekly_actuals WHERE measure IN ('qualified_employers', 'signed_employers'))
ORDER BY 1;
