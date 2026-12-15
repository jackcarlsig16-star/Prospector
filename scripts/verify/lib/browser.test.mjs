// axe, overflow and sidebyside against pages built here: one local Chromium, no server, no network.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';
import { axe, axeViolations } from './axe.mjs';
import { overflow, overflowLine } from './overflow.mjs';
import { sidebyside, pairHtml } from './sidebyside.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-lib-'));
let browser, page;
before(async () => { browser = await chromium.launch(); page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); });
after(async () => { await browser?.close(); fs.rmSync(DIR, { recursive: true, force: true }); });

const doc = body => `<!doctype html><html lang="en"><head><title>t</title></head><body><main><h1>Fixture</h1>${body}</main></body></html>`;

test('axe: 0 on a clean page; an unnamed image is counted and named', async () => {
  await page.setContent(doc('<p>Plain text.</p>'));
  assert.equal(await axe(page), 0);
  await page.setContent(doc('<div id="bad"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></div><div id="good"><p>fine</p></div>'));
  const lines = await axeViolations(page);
  assert.ok(lines.some(l => l.startsWith('image-alt (1)')), lines.join(' | '));
  assert.equal(await axe(page, '#good'), 0);
  assert.ok(await axe(page, ['#good', '#bad']) >= 1);
});

test('overflow: 0 px on a page that fits, the excess on one that does not, and the viewport is put back', async () => {
  await page.setContent(doc('<div style="width:100%">fits</div>'));
  assert.deepEqual(await overflow(page, [1440, 390]), { 1440: 0, 390: 0 });
  await page.setContent(`<!doctype html><body style="margin:0"><div style="width:800px;height:10px"></div></body>`);
  const px = await overflow(page, [1440, 390]);
  assert.deepEqual(px, { 1440: 0, 390: 410 });
  assert.deepEqual(page.viewportSize(), { width: 1440, height: 900 });
  assert.deepEqual(await overflow(page), { 1440: 0 });
  assert.equal(overflowLine(px), 'N2 0 px @1440 · 410 px @390');
  assert.equal(overflowLine({ 1440: -15, 390: 0 }), 'N2 0 px @1440 · 0 px @390');
});

test('sidebyside: one PNG, both pictures at the asked width under their captions', async () => {
  const shot = async (name, colour) => { await page.setContent(`<body style="margin:0;background:${colour}"><div style="height:300px"></div></body>`); const f = path.join(DIR, name); await page.screenshot({ path: f }); return f; };
  const board = await shot('board-X.png', '#123456'), build = await shot('X-1440.png', '#654321');
  const out = await sidebyside(page, { board, build, out: path.join(DIR, 'sidebyside-X.png'), width: 400, boardLabel: 'BOARD · <deck>', buildLabel: 'BUILD · real rows' });
  const png = fs.readFileSync(out);
  assert.equal(png.readUInt32BE(16), 400 * 2 + 80);
  assert.ok(png.readUInt32BE(20) >= 250);
  assert.deepEqual(await page.evaluate(() => [...document.images].map(i => [i.width, i.naturalWidth > 0])), [[400, true], [400, true]]);
  assert.ok(!fs.existsSync(out.replace(/\.png$/, '.html')));
  assert.deepEqual(page.viewportSize(), { width: 1440, height: 900 });
  assert.match(pairHtml({ board: 'a.png', build: 'b.png', width: 390, boardLabel: 'BOARD · <deck>', buildLabel: 'B' }), /BOARD · &lt;deck&gt;.*width:390px/);
  await assert.rejects(sidebyside(page, { board: path.join(DIR, 'nope.png'), build, out }), /no such picture/);
});
