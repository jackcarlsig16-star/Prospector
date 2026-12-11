-- owners-and-verticals-v1 Stage 1 (V1, V2, V4, V7) - the ONE migration of the spec.
-- Run in: Supabase Dashboard -> SQL Editor -> New query -> paste -> Run. Idempotent. Five empty tables, two campaign
-- columns with no value set, six nullable settings columns, seven checks re-written. NOTHING IS SEEDED: no vertical row
-- (the 16 defaults are the code table's own, copied in by the loader on a workspace's first read), no lead, no support,
-- no responsibility owner, no initials, no window, no cap. No existing value changes.
--
-- sales_verticals              NEW - a vertical is a row the owner defines. key = the stable id every record, campaign
--   and plan line stores (never changes); label may. short_code = the sequence-name code (HOS, HLT ...; ALL is not a
--   vertical); code_source 'prospector' = a code Prospector assigned that the Apollo standard does not list (MEM, GEN).
--   play / promise / fit are typed, never computed, and start empty. rules_json = the code table's industry / NAICS /
--   name-word columns. Archived, never deleted.
-- sales_vertical_events        NEW - every change to a vertical (before / after, who, when, undo). 'default' = the
--   loader's first-read copy (by_user NULL).
-- sales_vertical_owners        NEW - one LEAD per vertical, any number of SUPPORT members; a member holds one role per
--   vertical. A vertical with no row is unassigned.
-- sales_responsibility_owners  NEW - the same for the eight responsibility keys (a fixed code table; labels are a
--   settings value). All eight start unassigned.
-- sales_owner_events           NEW - every lead / support / unassign move on either table, with its undo.
--   All five: members read (s5_read); every write is the server's with the service key.
-- sales_campaigns.play + code_owner  NEW - what a sequence's NAME says ("HOS-PUSH-COLD-v2 | CY | ..."): the play
--   segment and the owner initials as written. bucket_code now admits the standard's code beside the legacy one;
--   engine admits 'event'.
-- THE VERTICAL CHECKS - sales_opportunities / sales_targets / sales_goals / sales_plan_goals / sales_campaigns .vertical
--   and sales_company_context.segment listed the 14 code-table keys. A vertical is now a row, so the lists become a
--   shape check (a key's shape); which keys exist is the server's check against sales_verticals. Without this,
--   "education" or any vertical the owner adds could not be stored on a record.
-- sales_settings               six columns, NULL = not typed. owner_initials { "JC": "<user id>" } · responsibility_labels
--   { key: label } · enrol_other_owner_days (NULL = 30 in code) · enrol_people_per_week (NULL = 3) ·
--   visited_after_touch_days (NULL = today's rule: any visit after the first send) · content_visitor_min (NO default:
--   the rule that reads it is silent until typed).

BEGIN;

-- 1 ── verticals ─────────────────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.sales_verticals (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  key         text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{1,39}$' AND key NOT IN ('all', 'employer', 'partner', 'other')),
  label       text NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 60),
  short_code  text CHECK (short_code IS NULL OR (short_code ~ '^[A-Z]{2,4}$' AND short_code <> 'ALL')),
  code_source text NOT NULL DEFAULT 'prospector' CHECK (code_source IN ('standard', 'prospector')),
  kind        text NOT NULL CHECK (kind IN ('employer', 'partner')),
  play        text CHECK (play IS NULL OR play IN ('lead_now', 'fix_and_push', 'harvest_inbound', 'later', 'partner')),
  promise     int  CHECK (promise IS NULL OR promise BETWEEN 1 AND 5),
  fit         int  CHECK (fit IS NULL OR fit BETWEEN 1 AND 5),
  rules_json  jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(rules_json) = 'object'),
  sort        int  NOT NULL DEFAULT 0,
  archived_at timestamptz,
  created_by  uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_verticals_key_key UNIQUE (business_id, key)
);
-- A code names one vertical per workspace, archived ones included (an archived vertical keeps its campaigns filed).
CREATE UNIQUE INDEX IF NOT EXISTS sales_verticals_code_idx ON public.sales_verticals (business_id, short_code) WHERE short_code IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.sales_vertical_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  vertical_id uuid NOT NULL REFERENCES public.sales_verticals(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('default', 'create', 'edit', 'reorder', 'archive', 'restore', 'undo')),
  before      jsonb NOT NULL DEFAULT '{}'::jsonb,
  after       jsonb NOT NULL DEFAULT '{}'::jsonb,
  by_user     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  origin      text NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual', 'scout', 'system')),
  at          timestamptz NOT NULL DEFAULT now(),
  undone_at   timestamptz,
  undone_by   uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  undo_of     uuid REFERENCES public.sales_vertical_events(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS sales_vertical_events_vertical_idx ON public.sales_vertical_events (business_id, vertical_id, at);

-- 2 ── owners ────────────────────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.sales_vertical_owners (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  vertical_id uuid NOT NULL REFERENCES public.sales_verticals(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role        text NOT NULL CHECK (role IN ('lead', 'support')),
  set_by      uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  set_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_vertical_owners_member_key UNIQUE (vertical_id, user_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS sales_vertical_owners_lead_idx ON public.sales_vertical_owners (vertical_id) WHERE role = 'lead';
CREATE INDEX IF NOT EXISTS sales_vertical_owners_user_idx ON public.sales_vertical_owners (business_id, user_id);

CREATE TABLE IF NOT EXISTS public.sales_responsibility_owners (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  key         text NOT NULL CHECK (key IN ('inbound_visitors', 'outbound', 'brokers_consultants', 'marketplaces_peos',
                'credit_unions_banks', 'real_estate', 'government', 'partner_intros')),
  user_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role        text NOT NULL CHECK (role IN ('lead', 'support')),
  set_by      uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  set_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_responsibility_owners_member_key UNIQUE (business_id, key, user_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS sales_responsibility_owners_lead_idx ON public.sales_responsibility_owners (business_id, key) WHERE role = 'lead';

CREATE TABLE IF NOT EXISTS public.sales_owner_events (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id        uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  vertical_id        uuid REFERENCES public.sales_verticals(id) ON DELETE CASCADE,
  responsibility_key text,
  kind               text NOT NULL CHECK (kind IN ('set_lead', 'add_support', 'unassign', 'undo')),
  -- before / after = the whole owner set of that vertical or responsibility: { lead: <user id> | null, support: [<user id>] }
  before             jsonb NOT NULL DEFAULT '{}'::jsonb,
  after              jsonb NOT NULL DEFAULT '{}'::jsonb,
  by_user            uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  origin             text NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual', 'scout', 'system')),
  at                 timestamptz NOT NULL DEFAULT now(),
  undone_at          timestamptz,
  undone_by          uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  undo_of            uuid REFERENCES public.sales_owner_events(id) ON DELETE SET NULL,
  CONSTRAINT sales_owner_events_subject_check CHECK ((vertical_id IS NULL) <> (responsibility_key IS NULL))
);
CREATE INDEX IF NOT EXISTS sales_owner_events_at_idx ON public.sales_owner_events (business_id, at DESC);

-- 3 ── RLS: members read, the server writes ─────────────────────────────────────────────────────────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['sales_verticals', 'sales_vertical_events', 'sales_vertical_owners', 'sales_responsibility_owners', 'sales_owner_events'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS s5_read ON public.%I', t);
    EXECUTE format('CREATE POLICY s5_read ON public.%I FOR SELECT TO authenticated USING (public.is_member(business_id))', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.%I FROM authenticated', t);
  END LOOP;
END $$;

-- 4 ── a vertical is a row: the six key lists become a shape check ──────────────────────────────────────────────────
ALTER TABLE public.sales_opportunities   DROP CONSTRAINT IF EXISTS sales_opportunities_vertical_check;
ALTER TABLE public.sales_targets         DROP CONSTRAINT IF EXISTS sales_targets_vertical_check;
ALTER TABLE public.sales_goals           DROP CONSTRAINT IF EXISTS sales_goals_vertical_check;
ALTER TABLE public.sales_plan_goals      DROP CONSTRAINT IF EXISTS sales_plan_goals_vertical_check;
ALTER TABLE public.sales_campaigns       DROP CONSTRAINT IF EXISTS sales_campaigns_vertical_check;
ALTER TABLE public.sales_company_context DROP CONSTRAINT IF EXISTS sales_company_context_segment_check;
ALTER TABLE public.sales_opportunities   ADD CONSTRAINT sales_opportunities_vertical_check   CHECK (vertical IS NULL OR vertical ~ '^[a-z][a-z0-9_]{1,39}$');
ALTER TABLE public.sales_targets         ADD CONSTRAINT sales_targets_vertical_check         CHECK (vertical IS NULL OR vertical ~ '^[a-z][a-z0-9_]{1,39}$');
ALTER TABLE public.sales_goals           ADD CONSTRAINT sales_goals_vertical_check           CHECK (vertical IS NULL OR vertical ~ '^[a-z][a-z0-9_]{1,39}$');
ALTER TABLE public.sales_plan_goals      ADD CONSTRAINT sales_plan_goals_vertical_check      CHECK (vertical IS NULL OR vertical ~ '^[a-z][a-z0-9_]{1,39}$');
ALTER TABLE public.sales_campaigns       ADD CONSTRAINT sales_campaigns_vertical_check       CHECK (vertical IS NULL OR vertical ~ '^[a-z][a-z0-9_]{1,39}$');
-- 'all' · 'employer' · 'partner' fit the same shape, and no vertical may take those keys (sales_verticals.key).
ALTER TABLE public.sales_company_context ADD CONSTRAINT sales_company_context_segment_check  CHECK (segment IS NULL OR segment ~ '^[a-z][a-z0-9_]{1,39}$');

-- 5 ── what a sequence's name says ──────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.sales_campaigns ADD COLUMN IF NOT EXISTS play       text;
ALTER TABLE public.sales_campaigns ADD COLUMN IF NOT EXISTS code_owner text;
ALTER TABLE public.sales_campaigns DROP CONSTRAINT IF EXISTS sales_campaigns_play_check;
ALTER TABLE public.sales_campaigns DROP CONSTRAINT IF EXISTS sales_campaigns_code_owner_check;
ALTER TABLE public.sales_campaigns DROP CONSTRAINT IF EXISTS sales_campaigns_bucket_code_check;
ALTER TABLE public.sales_campaigns DROP CONSTRAINT IF EXISTS sales_campaigns_engine_check;
ALTER TABLE public.sales_campaigns ADD CONSTRAINT sales_campaigns_play_check        CHECK (play IS NULL OR play IN ('lead_now', 'fix_and_push', 'harvest_inbound', 'later', 'partner'));
ALTER TABLE public.sales_campaigns ADD CONSTRAINT sales_campaigns_code_owner_check  CHECK (code_owner IS NULL OR code_owner ~ '^[A-Z]{2,4}$');
-- The legacy code (EMP-HOS, RE) or the standard's (HOS-PUSH-COLD-v2). Which codes exist is the parser's to say.
ALTER TABLE public.sales_campaigns ADD CONSTRAINT sales_campaigns_bucket_code_check CHECK (bucket_code IS NULL OR bucket_code ~ '^[A-Z]{2,4}(-[A-Z]{2,8}){0,2}(-v[0-9]{1,3})?$');
ALTER TABLE public.sales_campaigns ADD CONSTRAINT sales_campaigns_engine_check      CHECK (engine IS NULL OR engine IN ('visitor', 'outbound', 'partner', 'friends_family', 'network', 'referral', 'event'));

-- 6 ── the settings the owners rules read ───────────────────────────────────────────────────────────────────────────
ALTER TABLE public.sales_settings
  ADD COLUMN IF NOT EXISTS owner_initials           jsonb CHECK (owner_initials IS NULL OR jsonb_typeof(owner_initials) = 'object'),
  ADD COLUMN IF NOT EXISTS responsibility_labels    jsonb CHECK (responsibility_labels IS NULL OR jsonb_typeof(responsibility_labels) = 'object'),
  ADD COLUMN IF NOT EXISTS enrol_other_owner_days   int   CHECK (enrol_other_owner_days IS NULL OR enrol_other_owner_days BETWEEN 1 AND 365),
  ADD COLUMN IF NOT EXISTS enrol_people_per_week    int   CHECK (enrol_people_per_week IS NULL OR enrol_people_per_week BETWEEN 1 AND 50),
  ADD COLUMN IF NOT EXISTS visited_after_touch_days int   CHECK (visited_after_touch_days IS NULL OR visited_after_touch_days BETWEEN 1 AND 90),
  ADD COLUMN IF NOT EXISTS content_visitor_min      int   CHECK (content_visitor_min IS NULL OR content_visitor_min BETWEEN 1 AND 10000);

COMMIT;

-- Proof. Expected, 8 rows:
--   1  tables            5 · rows 0 · 0 · 0 · 0 · 0
--   2  rls               5 of 5 on · policies 5 (SELECT) · anon_select=false · browser_write=false
--   3  keys              6   (key · code · member x 2 · one lead x 2)
--   4  vertical checks   6 shape checks · 0 old lists left
--   5  campaign columns  2 · 0 set · code admits the standard=true · engine admits event=true
--   6  settings columns  6 · 0 rows with one typed
--   7  nothing changed   <campaigns> · <campaigns filed by code> · <plan lines with a vertical>   (today: 53 · 22 · 7)
--   8  values that would fail the new checks   0
SELECT 1 AS n, 'tables' AS item,
  (SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('sales_verticals', 'sales_vertical_events', 'sales_vertical_owners', 'sales_responsibility_owners', 'sales_owner_events')) ||
  ' · rows ' || (SELECT count(*) FROM public.sales_verticals) || ' · ' || (SELECT count(*) FROM public.sales_vertical_events) || ' · ' || (SELECT count(*) FROM public.sales_vertical_owners) ||
  ' · ' || (SELECT count(*) FROM public.sales_responsibility_owners) || ' · ' || (SELECT count(*) FROM public.sales_owner_events) AS found
UNION ALL SELECT 2, 'rls',
  (SELECT count(*) FILTER (WHERE relrowsecurity) || ' of ' || count(*) || ' on' FROM pg_class WHERE oid IN ('public.sales_verticals'::regclass, 'public.sales_vertical_events'::regclass, 'public.sales_vertical_owners'::regclass, 'public.sales_responsibility_owners'::regclass, 'public.sales_owner_events'::regclass)) ||
  ' · policies ' || (SELECT count(*) || ' (' || string_agg(DISTINCT cmd, ',') || ')' FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('sales_verticals', 'sales_vertical_events', 'sales_vertical_owners', 'sales_responsibility_owners', 'sales_owner_events')) ||
  ' · anon_select=' || (has_table_privilege('anon', 'public.sales_verticals', 'SELECT') OR has_table_privilege('anon', 'public.sales_vertical_owners', 'SELECT') OR has_table_privilege('anon', 'public.sales_responsibility_owners', 'SELECT') OR has_table_privilege('anon', 'public.sales_owner_events', 'SELECT') OR has_table_privilege('anon', 'public.sales_vertical_events', 'SELECT')) ||
  ' · browser_write=' || (has_table_privilege('authenticated', 'public.sales_verticals', 'INSERT, UPDATE, DELETE') OR has_table_privilege('authenticated', 'public.sales_vertical_owners', 'INSERT, UPDATE, DELETE') OR has_table_privilege('authenticated', 'public.sales_responsibility_owners', 'INSERT, UPDATE, DELETE') OR has_table_privilege('authenticated', 'public.sales_owner_events', 'INSERT, UPDATE, DELETE') OR has_table_privilege('authenticated', 'public.sales_vertical_events', 'INSERT, UPDATE, DELETE'))
UNION ALL SELECT 3, 'keys',
  ((SELECT count(*) FROM pg_constraint WHERE conname IN ('sales_verticals_key_key', 'sales_vertical_owners_member_key', 'sales_responsibility_owners_member_key')) +
   (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname IN ('sales_verticals_code_idx', 'sales_vertical_owners_lead_idx', 'sales_responsibility_owners_lead_idx')))::text
UNION ALL SELECT 4, 'vertical checks',
  (SELECT count(*) FROM pg_constraint WHERE conname IN ('sales_opportunities_vertical_check', 'sales_targets_vertical_check', 'sales_goals_vertical_check', 'sales_plan_goals_vertical_check', 'sales_campaigns_vertical_check', 'sales_company_context_segment_check') AND pg_get_constraintdef(oid) LIKE '%a-z0-9\_%') ||
  ' shape checks · ' || (SELECT count(*) FROM pg_constraint WHERE contype = 'c' AND conrelid IN ('public.sales_opportunities'::regclass, 'public.sales_targets'::regclass, 'public.sales_goals'::regclass, 'public.sales_plan_goals'::regclass, 'public.sales_campaigns'::regclass, 'public.sales_company_context'::regclass) AND pg_get_constraintdef(oid) LIKE '%''peo_platforms''%') || ' old lists left'
UNION ALL SELECT 5, 'campaign columns',
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_campaigns' AND column_name IN ('play', 'code_owner')) ||
  ' · ' || (SELECT count(*) FROM public.sales_campaigns WHERE play IS NOT NULL OR code_owner IS NOT NULL) || ' set' ||
  ' · code admits the standard=' || (SELECT pg_get_constraintdef(oid) LIKE '%-v[0-9]%' FROM pg_constraint WHERE conname = 'sales_campaigns_bucket_code_check') ||
  ' · engine admits event=' || (SELECT pg_get_constraintdef(oid) LIKE '%''event''%' FROM pg_constraint WHERE conname = 'sales_campaigns_engine_check')
UNION ALL SELECT 6, 'settings columns',
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_settings' AND column_name IN ('owner_initials', 'responsibility_labels', 'enrol_other_owner_days', 'enrol_people_per_week', 'visited_after_touch_days', 'content_visitor_min')) ||
  ' · ' || (SELECT count(*) FROM public.sales_settings WHERE num_nonnulls(owner_initials, responsibility_labels, enrol_other_owner_days, enrol_people_per_week, visited_after_touch_days, content_visitor_min) > 0) || ' rows with one typed'
UNION ALL SELECT 7, 'nothing changed',
  (SELECT count(*) FROM public.sales_campaigns) || ' · ' || (SELECT count(*) FROM public.sales_campaigns WHERE bucket_code IS NOT NULL) || ' · ' || (SELECT count(*) FROM public.sales_plan_goals WHERE vertical IS NOT NULL)
UNION ALL SELECT 8, 'values that would fail the new checks',
  ((SELECT count(*) FROM public.sales_opportunities WHERE vertical !~ '^[a-z][a-z0-9_]{1,39}$') + (SELECT count(*) FROM public.sales_targets WHERE vertical !~ '^[a-z][a-z0-9_]{1,39}$') +
   (SELECT count(*) FROM public.sales_goals WHERE vertical !~ '^[a-z][a-z0-9_]{1,39}$') + (SELECT count(*) FROM public.sales_plan_goals WHERE vertical !~ '^[a-z][a-z0-9_]{1,39}$') +
   (SELECT count(*) FROM public.sales_campaigns WHERE vertical !~ '^[a-z][a-z0-9_]{1,39}$') + (SELECT count(*) FROM public.sales_company_context WHERE segment !~ '^[a-z][a-z0-9_]{1,39}$'))::text
ORDER BY 1;
