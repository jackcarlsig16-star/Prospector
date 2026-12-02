-- company-context-v1 Stage 1 (X1, with the segment amendment of the Dec 1 16:25 rulings) - what a workspace knows
-- about itself, one fact per row, read by every draft. Run in: Supabase Dashboard -> SQL Editor -> New query ->
-- paste -> Run. Idempotent. Creates two empty tables and one settings column; no row is written, nothing is seeded.
--
-- sales_company_context         NEW - kind: proof_point · voice · angle · objection · about · never · ask.
--   segment: NULL or 'all' = every record; 'employer' / 'partner' = a kind; or one of the 14 vertical keys of
--   src/constants/verticals.js as they stand on Dec 1. source: typed · import · call · reply; source_ref = the note
--   id or message id it came from (text, not a foreign key: a message id is not a uuid). confidence: stated ·
--   inferred. status: active · proposed · retired - a row is retired, never deleted; a proposal a member skips is
--   retired. text holds no '@' (the server's PII check refuses addresses and phones before the write; the CHECK is
--   the last guard for an address).
-- sales_company_context_events  NEW - the shape of sales_todo_events: one row per write, before / after hold the
--   changed fields only, an Undo adds an 'undo' row and stamps the original, rows are never deleted. context_id has
--   no foreign key, as todo_id has none.
-- sales_settings.context_import_cap  NEW - "Import from text" calls per workspace per day (X2), default 5.
-- RLS as every Goals table: members read (s5_read), every write is the server's with the service key.

BEGIN;

CREATE TABLE IF NOT EXISTS public.sales_company_context (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('proof_point', 'voice', 'angle', 'objection', 'about', 'never', 'ask')),
  text        text NOT NULL CHECK (length(btrim(text)) BETWEEN 1 AND 400 AND text !~ '@'),
  segment     text CHECK (segment IS NULL OR segment IN ('all', 'employer', 'partner',
                'hospitality', 'real_estate', 'wealth_banks_credit_unions', 'government', 'brokers_consultants',
                'peo_platforms', 'membership', 'fitness', 'retail', 'healthcare', 'financial_services', 'tech',
                'manufacturing', 'general')),
  source      text NOT NULL DEFAULT 'typed' CHECK (source IN ('typed', 'import', 'call', 'reply')),
  source_ref  text CHECK (source_ref IS NULL OR (length(source_ref) BETWEEN 1 AND 200 AND source_ref !~ '@')),
  confidence  text NOT NULL DEFAULT 'stated' CHECK (confidence IN ('stated', 'inferred')),
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'proposed', 'retired')),
  created_by  uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sales_company_context_read_idx ON public.sales_company_context (business_id, status, kind);
ALTER TABLE public.sales_company_context ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS s5_read ON public.sales_company_context;
CREATE POLICY s5_read ON public.sales_company_context FOR SELECT TO authenticated USING (public.is_member(business_id));
REVOKE ALL ON public.sales_company_context FROM anon;

CREATE TABLE IF NOT EXISTS public.sales_company_context_events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id   uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  context_id    uuid NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('create', 'propose', 'edit', 'accept', 'retire', 'restore', 'undo')),
  before        jsonb NOT NULL DEFAULT '{}'::jsonb,
  after         jsonb NOT NULL DEFAULT '{}'::jsonb,
  actor_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  origin        text NOT NULL CHECK (origin IN ('manual', 'import', 'call_notes', 'reply', 'scout', 'system')),
  batch_id      uuid,
  at            timestamptz NOT NULL DEFAULT now(),
  undone_at     timestamptz,
  undone_by     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  undo_of       uuid REFERENCES public.sales_company_context_events(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS sales_company_context_events_row_idx   ON public.sales_company_context_events (business_id, context_id, at);
CREATE INDEX IF NOT EXISTS sales_company_context_events_batch_idx ON public.sales_company_context_events (business_id, batch_id) WHERE batch_id IS NOT NULL;
ALTER TABLE public.sales_company_context_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS s5_read ON public.sales_company_context_events;
CREATE POLICY s5_read ON public.sales_company_context_events FOR SELECT TO authenticated USING (public.is_member(business_id));
REVOKE ALL ON public.sales_company_context_events FROM anon;

ALTER TABLE public.sales_settings
  ADD COLUMN IF NOT EXISTS context_import_cap int NOT NULL DEFAULT 5 CHECK (context_import_cap BETWEEN 0 AND 50);

COMMIT;

-- Proof. Expected, 7 rows:
--   1  sales_company_context columns           12
--   2  sales_company_context_events columns    13
--   3  sales_company_context                   rows=0 · rls=true · policies=1 (s5_read SELECT) · anon_select=false
--   4  sales_company_context_events            rows=0 · rls=true · policies=1 (s5_read SELECT) · anon_select=false
--   5  indexes                                 3
--   6  segment check admits                    17 values + NULL
--   7  context_import_cap (rows · at 5)        N · N   (N = the sales_settings row count)
SELECT 1 AS n, 'sales_company_context columns' AS item, (SELECT count(*)::text FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'sales_company_context') AS found
UNION ALL SELECT 2, 'sales_company_context_events columns', (SELECT count(*)::text FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'sales_company_context_events')
UNION ALL SELECT 3, 'sales_company_context',
  'rows=' || (SELECT count(*) FROM public.sales_company_context) ||
  ' · rls=' || (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.sales_company_context'::regclass) ||
  ' · policies=' || (SELECT count(*) || coalesce(' (' || string_agg(policyname || ' ' || cmd, ', ') || ')', '') FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'sales_company_context') ||
  ' · anon_select=' || has_table_privilege('anon', 'public.sales_company_context', 'SELECT')
UNION ALL SELECT 4, 'sales_company_context_events',
  'rows=' || (SELECT count(*) FROM public.sales_company_context_events) ||
  ' · rls=' || (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.sales_company_context_events'::regclass) ||
  ' · policies=' || (SELECT count(*) || coalesce(' (' || string_agg(policyname || ' ' || cmd, ', ') || ')', '') FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'sales_company_context_events') ||
  ' · anon_select=' || has_table_privilege('anon', 'public.sales_company_context_events', 'SELECT')
UNION ALL SELECT 5, 'indexes', (SELECT count(*)::text FROM pg_indexes WHERE schemaname = 'public' AND indexname IN
  ('sales_company_context_read_idx', 'sales_company_context_events_row_idx', 'sales_company_context_events_batch_idx'))
UNION ALL SELECT 6, 'segment check admits', (SELECT (length(pg_get_constraintdef(oid)) - length(replace(pg_get_constraintdef(oid), '''::text', ''))) / length('''::text') || ' values + NULL'
  FROM pg_constraint WHERE conrelid = 'public.sales_company_context'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%segment%')
UNION ALL SELECT 7, 'context_import_cap (rows · at 5)', (SELECT count(*) || ' · ' || count(*) FILTER (WHERE context_import_cap = 5) FROM public.sales_settings)
ORDER BY 1;
