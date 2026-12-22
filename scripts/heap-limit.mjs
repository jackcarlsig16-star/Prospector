import 'dotenv/config';
import { heapLimitFor } from '../api/lib/memory.js';

// sync-memory-v1 D2 - prints the --max-old-space-size for scripts/start.sh, or nothing. One process serves every
// workspace, so the smallest typed render_memory_mb is the one that binds. One read, 5 s at most, and it exits before
// the server starts.
const { SUPABASE_URL: url, SUPABASE_SERVICE_KEY: key } = process.env;
try {
  const res = await fetch(`${url}/rest/v1/sales_settings?select=render_memory_mb&render_memory_mb=not.is.null&order=render_memory_mb.asc&limit=1`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(5000),
  });
  const rows = res.ok ? await res.json() : [];
  const limit = heapLimitFor(rows[0]?.render_memory_mb);
  if (limit) console.log(limit);
} catch { /* no limit read: start without the flag */ }
