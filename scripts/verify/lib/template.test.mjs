// The /live template must keep loading: every helper it imports exists and exports the names it uses.
// (Verify scripts whose imports went missing are the "cannot load" pile; the template must never join it.)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { execFileSync } from 'child_process';

const TEMPLATE = new URL('../_template.mjs', import.meta.url);
const source = fs.readFileSync(TEMPLATE, 'utf8');

test('the template parses', () => {
  execFileSync(process.execPath, ['--check', TEMPLATE.pathname]);
});

test('every helper the template imports exists and exports the names used', async () => {
  const imports = [...source.matchAll(/^import \{ ([^}]+) \} from '(\.\/lib\/[^']+)';$/gm)];
  assert.deepEqual(imports.map(m => m[2]), ['./lib/readOnlyBrowser.mjs', './lib/axe.mjs', './lib/overflow.mjs', './lib/ledger.mjs', './lib/watch.mjs']);
  for (const [, names, file] of imports) {
    const mod = await import(new URL(file, TEMPLATE));
    for (const name of names.split(',').map(s => s.trim())) assert.equal(typeof mod[name], 'function', `${file} exports ${name}`);
  }
});

test('the template carries no helper of its own: axe, the ledger and the table counts come from lib', () => {
  assert.doesNotMatch(source, /axe\.min\.js|window\.axe|scrollWidth - window\.innerWidth|count: 'exact'|ledger\.json'\)\s*\?/);
});
