-- linkedin-log-v1 (FIX Dec 17 2:20 PM) - a pasted LinkedIn thread gets a home: the reply table, and the touch rows.
-- Run in: Supabase Dashboard -> SQL Editor -> New query -> paste -> Run. Idempotent. NOTHING IS SEEDED and no stored
-- row changes.
--
-- 1. sales_linkedin_replies NEW - one row per LinkedIn reply a member pasted (L2, L4).
--      person_key   the People row key (prospect:<contact id> | person:<id> | contact:<id>), no foreign key (three tables)
--      company_key  the touch reader's record key (employer:<id> | target:<id> | partner:<id> | name:<normalised name>),
--                   NULL when the person has no company
--      replied_at   the turn's moment, from the thread's day header + time (LA)
--      class        positive | neutral | not_interested - defaulted by the words, editable on the card
--      note         the turn's text through the PII guard, at most 500 characters, never an '@' (CHECK)
--      source       'linkedin_paste' (owners Stage 4 generalises the shape; this file adds no other source)
--      batch_id     the plan that filed it - Undo finds the row by it and deletes it
--      created_by   the pasting member's user id
--    No email column, no phone column, no profile link. UNIQUE (business_id, person_key, replied_at): the same thread
--    pasted twice files the reply once.
--    RLS as the sibling tables: members read (s5_read), every write is the server's with the service key.
-- 2. sales_person_events.kind WIDENED - Stage 0 found no stored touch for a person at an employer or a target
--    (api/sales/touches.js is a reader; only a partner's sales_partner_events row carries touch_type 'linkedin', and it
--    has no direction). was: assign | undo. now: assign | undo | touch | reply_class.
--      touch        one LinkedIn message: at = the turn's moment; after = { channel: 'linkedin', direction: 'out' | 'in',
--                   record: <company_key> | null, recorded_at }. No message text, no profile link, never an '@' (CHECK).
--                   Undo stamps undone_at and adds an 'undo' row, as an assign does; rows are never deleted.
--      reply_class  a class edited on the card: before / after = { reply_id, class }.
--    Every stored row is assign or undo and passes.

BEGIN;

CREATE TABLE IF NOT EXISTS public.sales_linkedin_replies (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  person_key  text NOT NULL CHECK (length(person_key) BETWEEN 3 AND 200 AND person_key !~ '@' AND person_key ~ '^(prospect|person|contact):.'),
  company_key text CHECK (company_key IS NULL OR (length(company_key) BETWEEN 3 AND 200 AND company_key !~ '@' AND company_key ~ '^(employer|target|partner|name):.')),
  replied_at  timestamptz NOT NULL,
  class       text NOT NULL CHECK (class IN ('positive', 'neutral', 'not_interested')),
  note        text CHECK (note IS NULL OR (length(note) <= 500 AND position('@' in note) = 0)),
  source      text NOT NULL DEFAULT 'linkedin_paste' CHECK (source IN ('linkedin_paste')),
  batch_id    uuid,
  created_by  uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_linkedin_replies_once_key UNIQUE (business_id, person_key, replied_at)
);
CREATE INDEX IF NOT EXISTS sales_linkedin_replies_at_idx    ON public.sales_linkedin_replies (business_id, replied_at);
CREATE INDEX IF NOT EXISTS sales_linkedin_replies_batch_idx ON public.sales_linkedin_replies (business_id, batch_id) WHERE batch_id IS NOT NULL;

ALTER TABLE public.sales_linkedin_replies ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS s5_read ON public.sales_linkedin_replies;
CREATE POLICY s5_read ON public.sales_linkedin_replies FOR SELECT TO authenticated USING (public.is_member(business_id));
REVOKE ALL ON public.sales_linkedin_replies FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.sales_linkedin_replies FROM authenticated;

DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
           WHERE conrelid = 'public.sales_person_events'::regclass AND contype = 'c'
             AND (pg_get_constraintdef(oid) LIKE '%''assign''%' OR conname = 'sales_person_events_touch_check') LOOP
    EXECUTE format('ALTER TABLE public.sales_person_events DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE public.sales_person_events ADD CONSTRAINT sales_person_events_kind_check
  CHECK (kind IN ('assign', 'undo', 'touch', 'reply_class'));
ALTER TABLE public.sales_person_events ADD CONSTRAINT sales_person_events_touch_check
  CHECK (kind <> 'touch' OR (after->>'channel' = 'linkedin' AND after->>'direction' IN ('out', 'in') AND position('@' in after::text) = 0));

COMMIT;

-- Proof. Expected, 5 rows:
--   1  replies table      columns=12 · email or phone columns=0
--   2  replies checks     class 3 values=true · note max 500=true · note no at-sign=true · once per person per moment=true
--   3  replies rls        rls on=true · s5_read=1 · members can write=false · anon can read=false
--   4  person event kinds kind: 1 check · touch=true · reply_class=true · assign and undo kept=true | touch shape: 1 check
--   5  nothing seeded     replies rows=0 · person events not assign or undo=0
SELECT 1 AS n, 'replies table' AS item,
  'columns=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_linkedin_replies') ||
  ' · email or phone columns=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_linkedin_replies' AND column_name ~ '(mail|phone|url|link)') AS found
UNION ALL SELECT 2, 'replies checks',
  'class 3 values=' || coalesce((SELECT bool_or(pg_get_constraintdef(oid) LIKE '%positive%' AND pg_get_constraintdef(oid) LIKE '%neutral%' AND pg_get_constraintdef(oid) LIKE '%not_interested%') FROM pg_constraint WHERE conrelid = 'public.sales_linkedin_replies'::regclass AND contype = 'c'), false) ||
  ' · note max 500=' || coalesce((SELECT bool_or(pg_get_constraintdef(oid) LIKE '%note%' AND pg_get_constraintdef(oid) LIKE '%<= 500%') FROM pg_constraint WHERE conrelid = 'public.sales_linkedin_replies'::regclass AND contype = 'c'), false) ||
  ' · note no at-sign=' || coalesce((SELECT bool_or(pg_get_constraintdef(oid) LIKE '%''@''%' AND pg_get_constraintdef(oid) LIKE '%note%') FROM pg_constraint WHERE conrelid = 'public.sales_linkedin_replies'::regclass AND contype = 'c'), false) ||
  ' · once per person per moment=' || EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.sales_linkedin_replies'::regclass AND contype = 'u' AND conname = 'sales_linkedin_replies_once_key')
UNION ALL SELECT 3, 'replies rls',
  'rls on=' || (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.sales_linkedin_replies'::regclass) ||
  ' · s5_read=' || (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sales_linkedin_replies' AND policyname = 's5_read' AND cmd = 'SELECT') ||
  ' · members can write=' || has_table_privilege('authenticated', 'public.sales_linkedin_replies', 'INSERT, UPDATE, DELETE') ||
  ' · anon can read=' || has_table_privilege('anon', 'public.sales_linkedin_replies', 'SELECT')
UNION ALL SELECT 4, 'person event kinds',
  (SELECT 'kind: ' || count(*) || ' check · touch=' || coalesce(bool_and(pg_get_constraintdef(oid) LIKE '%''touch''%'), false) || ' · reply_class=' || coalesce(bool_and(pg_get_constraintdef(oid) LIKE '%''reply_class''%'), false) || ' · assign and undo kept=' || coalesce(bool_and(pg_get_constraintdef(oid) LIKE '%''undo''%'), false)
   FROM pg_constraint WHERE conrelid = 'public.sales_person_events'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%''assign''%') ||
  ' | touch shape: ' || (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.sales_person_events'::regclass AND contype = 'c' AND conname = 'sales_person_events_touch_check') || ' check'
UNION ALL SELECT 5, 'nothing seeded',
  'replies rows=' || (SELECT count(*) FROM public.sales_linkedin_replies) ||
  ' · person events not assign or undo=' || (SELECT count(*) FROM public.sales_person_events WHERE kind NOT IN ('assign', 'undo'))
ORDER BY 1;
