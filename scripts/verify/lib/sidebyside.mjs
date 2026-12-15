// One PNG, the board on the left and the build on the right, each under its own caption.
//   await sidebyside(page, { board: '<dir>/board-X.png', build: '<dir>/X-1440.png', out: '<dir>/sidebyside-X.png',
//                            width: 1100, boardLabel: 'BOARD · specs/design/…', buildLabel: 'BUILD · localhost, real rows' })
// width = the px each picture is drawn at (390 for a phone board). The page is navigated: pass one that is done.
import fs from 'fs';
import path from 'path';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function pairHtml({ board, build, width, boardLabel, buildLabel }) {
  const side = (label, src) => `<div><div style="padding:6px 0">${esc(label)}</div><img src="${esc(src)}" style="width:${width}px;border:1px solid #2E3540"></div>`;
  return `<!doctype html><body style="margin:0;background:#0B0E12;color:#A8B2C0;font:13px system-ui;padding:16px"><div style="display:flex;gap:24px;align-items:flex-start">${side(boardLabel, board)}${side(buildLabel, build)}</div></body>`;
}

export async function sidebyside(page, { board, build, out, width = 1100, boardLabel = 'BOARD', buildLabel = 'BUILD' }) {
  for (const f of [board, build]) if (!fs.existsSync(f)) throw new Error(`sidebyside: no such picture: ${f}`);
  const html = out.replace(/\.png$/, '.html');
  fs.writeFileSync(html, pairHtml({ board: `file://${path.resolve(board)}`, build: `file://${path.resolve(build)}`, width, boardLabel, buildLabel }));
  const size = page.viewportSize();
  await page.setViewportSize({ width: width * 2 + 80, height: 900 });
  await page.goto(`file://${path.resolve(html)}`);
  await page.waitForFunction(() => [...document.images].every(i => i.complete && i.naturalWidth > 0));
  await page.screenshot({ path: out, fullPage: true });
  fs.unlinkSync(html);
  if (size) await page.setViewportSize(size);
  return out;
}
