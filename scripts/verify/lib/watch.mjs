// Watched tables: counted before and after a run. "restored: yes" only when every count is as before, or the table
// that moved was DECLARED as a kept write. A count that moved undeclared is not proof the run wrote it (Jack and
// Cyrus click in the live app while checks run): the line names the table so the writer can be checked.
//   const w = await watch(svc, ['sales_targets', { table: 'sales_scout_asks', where: q => q.eq('user_id', id) }]);
//   const r = await w.done({ kept: { sales_scout_asks: 'the stored asks, kept by rule' } });
//   console.log(r.tables); console.log(r.line);     r.restored -> true | false
//     -> "watched tables: unchanged"  /  "watched tables: sales_scout_asks 12 -> 16 (kept: the stored asks, kept by rule)"
//     -> "restored: yes"              /  "restored: NO - sales_targets 40 -> 41 (check who wrote it)"
export async function watch(svc, tables) {
  const specs = tables.map(t => (typeof t === 'string' ? { table: t } : t));
  const count = async ({ table, where }) => {
    const q = svc.from(table).select('*', { count: 'exact', head: true });
    const { count: n, error } = await (where ? where(q) : q);
    if (error) throw new Error(`watch ${table}: ${error.message}`);
    return n;
  };
  const counts = () => Promise.all(specs.map(count));
  const before = await counts();
  return {
    before: Object.fromEntries(specs.map((s, i) => [s.table, before[i]])),
    async done({ kept = {} } = {}) {
      const after = await counts();
      const moved = specs.map((s, i) => ({ table: s.table, before: before[i], after: after[i] })).filter(m => m.before !== m.after);
      const declared = moved.filter(m => m.table in kept), undeclared = moved.filter(m => !(m.table in kept));
      const show = m => `${m.table} ${m.before} -> ${m.after}`;
      return {
        restored: undeclared.length === 0,
        moved,
        tables: moved.length ? `watched tables: ${[...declared.map(m => `${show(m)} (kept: ${kept[m.table]})`), ...undeclared.map(show)].join(' · ')}` : 'watched tables: unchanged',
        line: undeclared.length ? `restored: NO - ${undeclared.map(show).join(' · ')} (check who wrote it)` : 'restored: yes',
      };
    },
  };
}
