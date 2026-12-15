// N2: px of sideways scroll (documentElement.scrollWidth - window.innerWidth), per width. 0 or less = none.
//   await overflow(page, [1440, 390])  -> { 1440: 0, 390: 0 }    the viewport is put back afterwards
//   await overflow(page)               -> { <the page's own width>: px }   (no resize: for a context built at one width)
//   overflowLine({ 1440: 0, 390: 0 })  -> "N2 0 px @1440 · 0 px @390"
export async function overflow(page, widths = null) {
  const measure = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  const size = page.viewportSize();
  if (!widths) return { [size.width]: await measure() };
  const out = {};
  for (const width of widths) {
    await page.setViewportSize({ width, height: size.height });
    await page.waitForTimeout(150);
    out[width] = await measure();
  }
  await page.setViewportSize(size);
  return out;
}

export const overflowLine = px => `N2 ${Object.entries(px).sort((a, b) => b[0] - a[0]).map(([w, n]) => `${Math.max(0, n)} px @${w}`).join(' · ')}`;
