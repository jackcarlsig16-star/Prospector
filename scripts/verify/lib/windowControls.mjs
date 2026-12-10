// The visible controls inside the open company window (and any menu / popover / modal it opened), counted in the page:
// buttons, links, inputs, selects, textareas, summaries and role=button|menuitem|option|radio elements with a box.
// -> { n, labels }. The audit's method (facade-v1 Stage 0), scoped to the window.
export const countWindowControls = page => page.evaluate(() => {
  const roots = [...document.querySelectorAll('[data-center-window], [data-ui-popover], [data-ui-modal], [role=menu], [role=listbox]')];
  const seen = new Set();
  const labels = [];
  for (const root of roots) {
    for (const el of root.querySelectorAll('button, a[href], input, select, textarea, summary, [role=button], [role=menuitem], [role=menuitemradio], [role=option], [role=radio]')) {
      if (seen.has(el)) continue;
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || cs.visibility === 'hidden' || cs.display === 'none') continue;
      seen.add(el);
      labels.push((el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || el.getAttribute('title') || el.tagName).replace(/\s+/g, ' ').trim().slice(0, 40));
    }
  }
  return { n: labels.length, labels };
});
