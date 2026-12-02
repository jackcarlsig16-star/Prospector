import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { KIT2, kit2Ink, kit2Contrast, PRESET_SWATCH_COLORS } from './tokens';
import { KIT2_CSS, KitPage, useKitVersion, FadedLine, SectionHead, OutlinedBox, BoxCell, FilledCard, DotGrid, K2Button, K2Seg, K2Pill, K2Tag, Eyebrow } from './kit2';
import Card from './Card';

// facade-v1 P10 - Kit v2: the tokens, the three primitives, the three control shapes and the page-level switch.
const rule = sel => { const m = new RegExp(`${sel.replace(/[.[\]=]/g, '\\$&')}\\{([^}]*)\\}`).exec(KIT2_CSS); return m ? m[1] : null; };

test('tokens: text, body and muted read on the ground and on a filled surface; the line is stronger than the hairline', () => {
  for (const ink of ['text', 'body', 'muted', 'link']) for (const on of ['ground', 'track']) expect([ink, on, kit2Contrast(KIT2[ink], KIT2[on]) >= 4.5]).toEqual([ink, on, true]);
  expect(kit2Contrast(KIT2.ground, KIT2.text)).toBeGreaterThanOrEqual(4.5); // the inverted primary's label
  expect(KIT2.line).toMatch(/\.42\)$/);
  expect(KIT2.hairline).toMatch(/\.20\)$/);
  expect(KIT2.radius).toEqual({ box: 10, card: 16, soft: 8, softInner: 5, round: 999, square: 0 });
});

test('the eyebrow ink: every workspace colour of the picker reaches 4.5:1 on the ground; a readable one is left alone', () => {
  for (const c of PRESET_SWATCH_COLORS) expect([c, kit2Contrast(kit2Ink(c), KIT2.ground) >= 4.5]).toEqual([c, true]);
  expect(kit2Ink('#E2418A')).toBe('#e2418a');
  expect(kit2Ink('#8B4513')).not.toBe('#8b4513');
  expect(kit2Ink('nope')).toBe(KIT2.muted);
});

test('the three primitives: a faded line (solid a third, then gone), an outlined box (10 px, no fill), a filled card (16 px, a wash)', () => {
  const { container } = render(<><FadedLine /><SectionHead title="By month" scope="of 466" /><OutlinedBox columns={3} label="Totals"><BoxCell>a</BoxCell><BoxCell>b</BoxCell><BoxCell>c</BoxCell></OutlinedBox><FilledCard tone="scout" label="Scout suggests" dots>pop</FilledCard></>);
  expect(rule('.k2-fade')).toMatch(/linear-gradient\(90deg,.*35%,rgba\(120,130,144,0\) 100%\)/);
  expect(container.querySelectorAll('hr.k2-fade')).toHaveLength(2);
  expect(screen.getByRole('heading', { name: 'By month' })).toBeTruthy();
  const box = screen.getByRole('group', { name: 'Totals' });
  expect(box.dataset.k2).toBe('box');
  expect(box.style.gridTemplateColumns).toBe('repeat(3,minmax(0,1fr))');
  expect(rule('.k2-box')).toMatch(/border-radius:10px/);
  expect(rule('.k2-box')).not.toMatch(/background/);
  const card = screen.getByRole('group', { name: 'Scout suggests' });
  expect(card.className).toBe('k2-pop k2-pop--scout');
  expect(rule('.k2-pop')).toMatch(/border-radius:16px/);
  expect(card.querySelector('[data-k2=dots]').getAttribute('aria-hidden')).toBe('true');
  expect(render(<FilledCard tone="nope">x</FilledCard>).container.firstChild.className).toBe('k2-pop k2-pop--teal');
  expect(render(<DotGrid />).container.firstChild.className).toBe('k2-dots');
});

test('the three control shapes: round (the inverted primary, a state pill), soft (a button, a segmented control), square (a tag)', () => {
  const onChange = jest.fn(), onClick = jest.fn();
  render(<><K2Button shape="round" onClick={onClick}>Send</K2Button><K2Button>Export</K2Button><K2Seg label="Month" items={[['all', 'All'], ['oct', 'Oct']]} value="all" onChange={onChange} /><K2Pill color="#3DD68C">Ahead</K2Pill><K2Tag>All cohorts</K2Tag><Eyebrow color="#E2418A">Funnel</Eyebrow></>);
  expect(screen.getByRole('button', { name: 'Send' }).dataset.k2Shape).toBe('round');
  expect(screen.getByRole('button', { name: 'Export' }).dataset.k2Shape).toBe('soft');
  expect(rule('.k2-btn--round')).toMatch(/border-radius:999px/);
  expect(rule('.k2-btn--round')).toMatch(new RegExp(`background:${KIT2.text};.*color:${KIT2.ground}`));
  expect(rule('.k2-btn')).toMatch(/border-radius:8px/);
  expect(rule('.k2-tag')).toMatch(/border-radius:0px/);
  expect(rule('.k2-pill')).toMatch(/border-radius:999px/);
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(onClick).toHaveBeenCalledTimes(1);
  const seg = screen.getByRole('group', { name: 'Month' });
  expect(seg.querySelector('[aria-pressed=true]').textContent).toBe('All');
  fireEvent.click(screen.getByRole('button', { name: 'Oct' }));
  expect(onChange).toHaveBeenCalledWith('oct');
  expect(screen.getByText('All cohorts').dataset.k2Shape).toBe('square');
  expect(screen.getByText('Ahead').dataset.k2Shape).toBe('round');
});

test('the page-level switch: a page is v1 unless it opts in whole; on a v2 page the default card is the outlined box', () => {
  const Seen = () => <span data-testid="v">{useKitVersion()}</span>;
  const v1 = render(<><Seen /><Card title="Old">x</Card></>);
  expect(v1.getByTestId('v').textContent).toBe('1');
  expect(v1.container.querySelector('.ui-card').dataset.kitCard).toBe('1');
  expect(v1.container.querySelector('[data-kit]')).toBeNull();
  v1.unmount();
  const v2 = render(<KitPage version={2}><Seen /><Card title="New">x</Card></KitPage>);
  expect(v2.getByTestId('v').textContent).toBe('2');
  expect(v2.container.querySelector('[data-kit]').dataset.kit).toBe('2');
  const card = v2.container.querySelector('.ui-card');
  expect(card.dataset.kitCard).toBe('2');
  expect(card.style.background).toBe('transparent');
  expect(card.style.borderRadius).toBe('10px');
  v2.unmount();
  expect(render(<KitPage version={7}><Seen /></KitPage>).getByTestId('v').textContent).toBe('1');
});
