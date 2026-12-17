-- qualification-score-v2 Stage 2 (spec Dec 16 8:30 AM; rulings Dec 16 4:15 PM) - the two tier tables admit v2's values.
-- Run in: Supabase Dashboard -> SQL Editor -> New query -> paste -> Run. Idempotent. Two CHECKs replaced on each of two
-- tables. NOTHING IS SEEDED and no row changes: every stored value already passes the new CHECKs.
--
-- sales_company_scores.qual_reason / sales_visit_qualifications.qual_reason
--   was: NULL or one of v1's seven codes. now: NULL or free text of at most 200 characters with no '@' - v2 writes the
--   track reason in words ("Sales-ready: buyer seen (Human Resources Director) · 1 active week …"); v1 still writes
--   its codes, which pass. The code v2's readers need rides in qual_parts.gate_reason.
-- sales_company_scores.qual_points / sales_visit_qualifications.qual_points
--   was: 0-7 (v1's points). now: 0-9 (v2's score_v2; v1's 0-7 pass).
-- RLS and grants: untouched - members read (s5_read), every write is the server's with the service key.

BEGIN;

DO $$
DECLARE t text; c record;
BEGIN
  FOREACH t IN ARRAY ARRAY['sales_company_scores', 'sales_visit_qualifications'] LOOP
    FOR c IN SELECT conname FROM pg_constraint
             WHERE conrelid = ('public.' || t)::regclass AND contype = 'c'
               AND (pg_get_constraintdef(oid) LIKE '%qual_reason%' OR pg_get_constraintdef(oid) LIKE '%qual_points%') LOOP
      EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', t, c.conname);
    END LOOP;
    EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (qual_reason IS NULL OR (length(qual_reason) <= 200 AND position(''@'' in qual_reason) = 0))', t, t || '_qual_reason_check');
    EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (qual_points IS NULL OR qual_points BETWEEN 0 AND 9)', t, t || '_qual_points_check');
  END LOOP;
END $$;

COMMIT;

-- Proof. Expected, 4 rows:
--   1  scores checks      reason: 1 check · max 200=true · no at-sign=true · v1 code list gone=true | points: 1 check · 0-9=true
--   2  siblings checks    reason: 1 check · max 200=true · no at-sign=true · v1 code list gone=true | points: 1 check · 0-9=true
--   3  stored rows pass   over 200=0 · with at-sign=0 · points over 9=0
--   4  rls untouched      rls on=2 · s5_read=2 · members can write=0
SELECT 1 AS n, 'scores checks' AS item,
  (SELECT 'reason: ' || count(*) || ' check · max 200=' || coalesce(bool_and(pg_get_constraintdef(oid) LIKE '%<= 200%'), false) || ' · no at-sign=' || coalesce(bool_and(pg_get_constraintdef(oid) LIKE '%''@''%'), false) || ' · v1 code list gone=' || coalesce(bool_and(pg_get_constraintdef(oid) NOT LIKE '%low_intent%'), false)
   FROM pg_constraint WHERE conrelid = 'public.sales_company_scores'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%qual_reason%') ||
  (SELECT ' | points: ' || count(*) || ' check · 0-9=' || coalesce(bool_and(pg_get_constraintdef(oid) LIKE '%9%' AND pg_get_constraintdef(oid) NOT LIKE '%7%'), false)
   FROM pg_constraint WHERE conrelid = 'public.sales_company_scores'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%qual_points%') AS found
UNION ALL SELECT 2, 'siblings checks',
  (SELECT 'reason: ' || count(*) || ' check · max 200=' || coalesce(bool_and(pg_get_constraintdef(oid) LIKE '%<= 200%'), false) || ' · no at-sign=' || coalesce(bool_and(pg_get_constraintdef(oid) LIKE '%''@''%'), false) || ' · v1 code list gone=' || coalesce(bool_and(pg_get_constraintdef(oid) NOT LIKE '%low_intent%'), false)
   FROM pg_constraint WHERE conrelid = 'public.sales_visit_qualifications'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%qual_reason%') ||
  (SELECT ' | points: ' || count(*) || ' check · 0-9=' || coalesce(bool_and(pg_get_constraintdef(oid) LIKE '%9%' AND pg_get_constraintdef(oid) NOT LIKE '%7%'), false)
   FROM pg_constraint WHERE conrelid = 'public.sales_visit_qualifications'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%qual_points%')
UNION ALL SELECT 3, 'stored rows pass',
  'over 200=' || ((SELECT count(*) FROM public.sales_company_scores WHERE length(qual_reason) > 200) + (SELECT count(*) FROM public.sales_visit_qualifications WHERE length(qual_reason) > 200)) ||
  ' · with at-sign=' || ((SELECT count(*) FROM public.sales_company_scores WHERE position('@' in qual_reason) > 0) + (SELECT count(*) FROM public.sales_visit_qualifications WHERE position('@' in qual_reason) > 0)) ||
  ' · points over 9=' || ((SELECT count(*) FROM public.sales_company_scores WHERE qual_points > 9) + (SELECT count(*) FROM public.sales_visit_qualifications WHERE qual_points > 9))
UNION ALL SELECT 4, 'rls untouched',
  'rls on=' || (SELECT count(*) FROM pg_class WHERE oid IN ('public.sales_company_scores'::regclass, 'public.sales_visit_qualifications'::regclass) AND relrowsecurity) ||
  ' · s5_read=' || (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('sales_company_scores', 'sales_visit_qualifications') AND policyname = 's5_read' AND cmd = 'SELECT') ||
  ' · members can write=' || (has_table_privilege('authenticated', 'public.sales_company_scores', 'INSERT, UPDATE, DELETE')::int + has_table_privilege('authenticated', 'public.sales_visit_qualifications', 'INSERT, UPDATE, DELETE')::int)
ORDER BY 1;
