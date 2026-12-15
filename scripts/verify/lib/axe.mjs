// axe-core from node_modules, injected once per document.
//   await axe(page)                          -> the violations count on the whole page
//   await axe(page, '[data-home]')           -> ... inside one root (or an array of roots)
//   await axeViolations(page, sel)           -> one line per violation: "<rule> (<nodes>) <first target>"
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..', '..');
let source = null;

export async function axeViolations(page, include = null) {
  source ||= fs.readFileSync(path.join(ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
  if (!await page.evaluate(() => !!window.axe)) await page.addScriptTag({ content: source });
  const roots = include ? [].concat(include).map(s => [s]) : null;
  return page.evaluate(async roots => {
    const run = roots ? window.axe.run({ include: roots }, { resultTypes: ['violations'] }) : window.axe.run({ resultTypes: ['violations'] });
    return (await run).violations.map(v => `${v.id} (${v.nodes.length}) ${v.nodes[0]?.target?.join(' ')}`);
  }, roots);
}

export const axe = async (page, include = null) => (await axeViolations(page, include)).length;
