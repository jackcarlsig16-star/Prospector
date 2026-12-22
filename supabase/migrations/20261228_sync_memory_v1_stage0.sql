-- sync-memory-v1 Stage 0 (D1 / D2)
-- sales_settings.render_memory_mb (int, null) - the hosting plan's memory limit in MB, typed by the workspace owner on
--   Home › Diagnostics. Null = not set, and then the start command passes no --max-old-space-size. With a value, the
--   start command passes 0.6 x it (512 -> 307). 128 to 65536 by the CHECK.
-- NOTHING IS SEEDED: no row is written or changed here.
-- RLS: unchanged. sales_settings keeps its s5_read policy (members read); every write is the server's, service key.
-- Proof (3 rows) - expected found:
--   1  column render_memory_mb is integer, nullable      -> integer / YES
--   2  its CHECK is in place                              -> 1
--   3  rows holding a value (nothing seeded)              -> 0
BEGIN;

ALTER TABLE public.sales_settings
  ADD COLUMN IF NOT EXISTS render_memory_mb int CHECK (render_memory_mb IS NULL OR render_memory_mb BETWEEN 128 AND 65536);

COMMIT;

SELECT 1 AS n, 'column render_memory_mb is integer, nullable' AS item,
       (SELECT data_type || ' / ' || is_nullable FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'sales_settings' AND column_name = 'render_memory_mb') AS found
UNION ALL
SELECT 2, 'its CHECK is in place',
       (SELECT count(*)::text FROM pg_constraint
         WHERE conrelid = 'public.sales_settings'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%render_memory_mb%')
UNION ALL
SELECT 3, 'rows holding a value (nothing seeded)',
       (SELECT count(*)::text FROM public.sales_settings WHERE render_memory_mb IS NOT NULL)
ORDER BY n;
