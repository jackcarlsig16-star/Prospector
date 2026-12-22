import v8 from 'node:v8';

// sync-memory-v1 D1 / D2 - the process's memory, in MB, as the sync run row and the scheduler's job rows keep it.
// memoryLog() marks 'start' at once; mark(step) after each named step; done() marks 'end' and answers
// { unit, steps: [{ step, rss, heapUsed, heapTotal }], peak_rss, peak_heap_used }. The peaks include a sample taken
// every SAMPLE_MS between marks, since a step's high point falls inside it, not at its end. When the process runs under
// an old-space flag and the peak live heap passed NEAR_SHARE of it, done() adds near_limit: the sentence to report.
// The start command's two flags (rulings Dec 22 16:10, 4): old space = HEAP_SHARE x the plan limit and a
// SEMI_SPACE_MB semi-space, so the WHOLE limit V8 reports comes to about 0.6 x the plan (304 MB for 512).
const MB = 1024 * 1024;
const SAMPLE_MS = 250;
const SAMPLE_MAX_MS = 20 * 60e3;
export const HEAP_SHARE = 0.5;
export const SEMI_SPACE_MB = 16;
export const NEAR_SHARE = 0.7;

export function memoryNow() {
  const m = process.memoryUsage();
  return { rss: Math.round(m.rss / MB), heapUsed: Math.round(m.heapUsed / MB), heapTotal: Math.round(m.heapTotal / MB) };
}

export function memoryLog() {
  const steps = [];
  let peakRss = 0, peakHeap = 0;
  const see = m => { peakRss = Math.max(peakRss, m.rss); peakHeap = Math.max(peakHeap, m.heapUsed); return m; };
  const mark = step => { steps.push({ step, ...see(memoryNow()) }); };
  // A caller that throws never reaches done(); the sampler stops itself rather than tick for the life of the process.
  const began = Date.now();
  const timer = setInterval(() => { if (Date.now() - began > SAMPLE_MAX_MS) clearInterval(timer); else see(memoryNow()); }, SAMPLE_MS);
  timer.unref();
  mark('start');
  return {
    mark,
    done(oldSpace = heapLimitPassed()) {
      clearInterval(timer); mark('end');
      const near = nearLimit(peakHeap, oldSpace);
      return { unit: 'MB', steps, peak_rss: peakRss, peak_heap_used: peakHeap, ...(near ? { near_limit: near } : {}) };
    },
  };
}

// The --max-old-space-size the start command passes for a plan limit in MB; null = no flag.
export function heapLimitFor(planMb) {
  const n = Number(planMb);
  return planMb != null && Number.isFinite(n) && n > 0 ? Math.round(n * HEAP_SHARE) : null;
}

// 'heap near limit: …' once the peak live heap passed NEAR_SHARE of the old space; null under it or with no flag.
export const nearLimit = (peakHeap, oldSpace) => (oldSpace && peakHeap > NEAR_SHARE * oldSpace ? `heap near limit: live heap peaked at ${peakHeap} MB of ${oldSpace} MB old space` : null);

// The whole heap limit V8 reports for this process, in MB (old space + the young generation).
export const heapWholeLimit = () => Math.round(v8.getHeapStatistics().heap_size_limit / MB);

// The old-space limit this process was started with, read off its own flags; null = none passed.
export function heapLimitPassed(argv = process.execArgv) {
  const flag = argv.find(a => /^--max[-_]old[-_]space[-_]size=\d+$/.test(a));
  return flag ? Number(flag.split('=')[1]) : null;
}

// The step that added the most rss over the mark before it: { step, delta } or null.
export function largestStep(memory) {
  const steps = memory?.steps || [];
  let top = null;
  for (let i = 1; i < steps.length; i++) {
    const delta = steps[i].rss - steps[i - 1].rss;
    if (!top || delta > top.delta) top = { step: steps[i].step, delta };
  }
  return top;
}
