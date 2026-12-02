-- qualification-score-v1 Stage 1 (rulings 1245 + size rulings 1305) - the qualification score's storage.
-- Supabase SQL editor: paste -> Run. Idempotent (IF NOT EXISTS everywhere; the seed only fills NULL rows).
-- 1. web_visits: Apollo's HQ place from the visitor search (organization_country / _city / _state) and a size band
--    from two filtered searches (US 501-10,000 and US 10,001+). Apollo's visitor search returns no headcount (probed
--    Dec 2), so a band is the only size fact for a company without a record; it is never summed as lives.
-- 2. sales_company_scores: the qual_* columns, written by the daily recompute beside the intent score.
-- 3. sales_visit_qualifications: the same columns for visiting companies with no record, keyed by company_key; archived
--    (never deleted) when a record for the company appears.
-- 4. sales_settings.qualification_rules: the Dec 2 framework (Jack + Seif). NULL = the same values, in code.
ALTER TABLE public.web_visits ADD COLUMN IF NOT EXISTS hq_country text CHECK (hq_country IS NULL OR length(hq_country) <= 60);
ALTER TABLE public.web_visits ADD COLUMN IF NOT EXISTS hq_city    text CHECK (hq_city IS NULL OR length(hq_city) <= 80);
ALTER TABLE public.web_visits ADD COLUMN IF NOT EXISTS hq_state   text CHECK (hq_state IS NULL OR length(hq_state) <= 60);
ALTER TABLE public.web_visits ADD COLUMN IF NOT EXISTS size_band  text CHECK (size_band IS NULL OR size_band IN ('500_10k', '10k_plus'));

ALTER TABLE public.sales_company_scores ADD COLUMN IF NOT EXISTS qual_tier        text CHECK (qual_tier IS NULL OR qual_tier IN ('A', 'B', 'C', 'NQ'));
ALTER TABLE public.sales_company_scores ADD COLUMN IF NOT EXISTS qual_points      smallint CHECK (qual_points IS NULL OR qual_points BETWEEN 0 AND 7);
ALTER TABLE public.sales_company_scores ADD COLUMN IF NOT EXISTS qual_parts       jsonb;
ALTER TABLE public.sales_company_scores ADD COLUMN IF NOT EXISTS qual_reason      text CHECK (qual_reason IS NULL OR qual_reason IN ('non_us', 'partner_kind', 'upside', 'under_500', 'size_unknown', 'country_unknown', 'low_intent'));
ALTER TABLE public.sales_company_scores ADD COLUMN IF NOT EXISTS qual_always_on   boolean;
ALTER TABLE public.sales_company_scores ADD COLUMN IF NOT EXISTS qual_computed_at timestamptz;

CREATE TABLE IF NOT EXISTS public.sales_visit_qualifications (
  business_id      uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  company_key      text NOT NULL CHECK (length(company_key) BETWEEN 1 AND 200),
  company_name     text NOT NULL CHECK (length(btrim(company_name)) BETWEEN 1 AND 160),
  qual_tier        text NOT NULL CHECK (qual_tier IN ('A', 'B', 'C', 'NQ')),
  qual_points      smallint NOT NULL CHECK (qual_points BETWEEN 0 AND 7),
  qual_parts       jsonb NOT NULL DEFAULT '{}'::jsonb,
  qual_reason      text CHECK (qual_reason IS NULL OR qual_reason IN ('non_us', 'partner_kind', 'upside', 'under_500', 'size_unknown', 'country_unknown', 'low_intent')),
  qual_always_on   boolean NOT NULL DEFAULT false,
  qual_computed_at timestamptz NOT NULL DEFAULT now(),
  archived_at      timestamptz,
  PRIMARY KEY (business_id, company_key)
);
CREATE INDEX IF NOT EXISTS sales_visit_qualifications_tier_idx ON public.sales_visit_qualifications (business_id, qual_tier) WHERE archived_at IS NULL;
ALTER TABLE public.sales_visit_qualifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS s5_read ON public.sales_visit_qualifications;
CREATE POLICY s5_read ON public.sales_visit_qualifications FOR SELECT TO authenticated USING (public.is_member(business_id));
REVOKE ALL ON public.sales_visit_qualifications FROM anon;

ALTER TABLE public.sales_settings ADD COLUMN IF NOT EXISTS qualification_rules jsonb;
UPDATE public.sales_settings SET qualification_rules = '{
  "version": 1,
  "tracking_start": "2026-10-16",
  "gate": {
    "country": "United States",
    "min_employees": 500,
    "excluded_verticals": ["real_estate", "brokers_consultants", "peo_platforms"],
    "excluded_name_words": ["mortgage", "lending", "lender"],
    "upside_teams": ["upside", "both"]
  },
  "points": {
    "size": { "mid": 1, "large": 2, "large_over": 10000 },
    "repeat": { "1": 1, "2": 2, "3": 3 },
    "people": { "min": 2, "points": 1, "window_days": 90 },
    "decider": 1
  },
  "tiers": { "A": 6, "B": 4, "C": 2 },
  "low_points": "NQ",
  "decider": {
    "exclude": ["assistant", "executive assistant", "ea", "coordinator", "admin", "administrator", "intern"],
    "senior": ["chief", "cxo", "vp", "vice president", "head", "director", "svp", "evp", "president"],
    "family": ["hr", "human resources", "benefits", "people", "talent", "total rewards", "chro", "chief people officer",
               "finance", "financial", "cfo", "strategy", "corporate development", "chief strategy officer"]
  },
  "always_on": { "pull_within_days": 7 }
}'::jsonb
WHERE qualification_rules IS NULL;

-- Proof (expected: 4 · 6 · 10 · 1 · <the number of sales_settings rows> = <the same number>).
SELECT (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'web_visits' AND column_name IN ('hq_country', 'hq_city', 'hq_state', 'size_band'))
    || ' · ' || (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_company_scores' AND column_name LIKE 'qual\_%')
    || ' · ' || (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_visit_qualifications')
    || ' · ' || (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_settings' AND column_name = 'qualification_rules')
    || ' · ' || (SELECT count(*)::text FROM public.sales_settings)
    || ' = ' || (SELECT count(*)::text FROM public.sales_settings WHERE qualification_rules->>'version' = '1') AS "web_visits · scores · sibling cols · rules col · settings rows = seeded";
