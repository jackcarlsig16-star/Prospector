import React, { useRef, useState } from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import FixtureDrawer, { FIXTURES, FIXTURE_OPEN } from './FixtureDrawer';
import Modal, { modalDepth } from './Modal';
import DirtyGuard, { UNSAVED_COPY } from './DirtyGuard';
import Popover, { usePopoverDraft, clearPopoverDrafts } from './Popover';
import { toast, ToastHost, TOAST_MS } from './Toast';
import { OVERLAY_Z } from './overlayCss';

// facade-v1 P2 - the overlay primitives: the fixture drawer (three fixtures, one at a time), the modal with THE dirty
// guard, the popover, the one toast.
afterEach(() => { clearPopoverDrafts(); jest.useRealTimers(); });

test('tiers: fixture under popover under modal under toast, all above the page surfaces (4010)', () => {
  expect(OVERLAY_Z.fixture).toBeLessThan(OVERLAY_Z.popover);
  expect(OVERLAY_Z.popover).toBeLessThan(OVERLAY_Z.modal);
  expect(OVERLAY_Z.modal).toBeLessThan(OVERLAY_Z.toast);
  expect(OVERLAY_Z.popover).toBeGreaterThan(4010);
});

test('fixture drawer: exactly three fixtures with their widths; a fourth is refused', () => {
  expect(FIXTURES).toEqual({ scout: 640, attention: 440, tasks: 380 });
  const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
  expect(() => render(<FixtureDrawer id="campaign" label="Campaign" open onClose={() => {}} />)).toThrow(/not a fixture/);
  quiet.mockRestore();
});

test('fixture drawer: a labelled region under the header with no backdrop; Esc and Close shut it; opening another fixture shuts this one', () => {
  const closeA = jest.fn(), closeS = jest.fn();
  function Two() {
    const [scout, setScout] = useState(false);
    return <><FixtureDrawer id="attention" label="Needs attention" open onClose={closeA}>feeds</FixtureDrawer><FixtureDrawer id="scout" label="Scout" open={scout} onClose={closeS}>thread</FixtureDrawer><button type="button" onClick={() => setScout(true)}>open scout</button></>;
  }
  const { container } = render(<Two />);
  const a = screen.getByRole('complementary', { name: 'Needs attention' });
  expect(a.dataset.fixtureShape).toBe('drawer');
  expect(a.style.width).toBe('440px');
  expect(container.querySelector('.ov-scrim')).toBeNull();
  expect(container.querySelector('[data-ui-fixture=scout]').hidden).toBe(true);
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(closeA).toHaveBeenCalledWith(true);
  fireEvent.click(screen.getByRole('button', { name: 'Close Needs attention' }));
  expect(closeA).toHaveBeenCalledTimes(2);
  closeA.mockClear();
  fireEvent.click(screen.getByRole('button', { name: 'open scout' }));
  expect(closeA).toHaveBeenCalledWith(false);
  expect(closeS).not.toHaveBeenCalled();
});

test('fixture drawer on a phone: a full sheet (a modal dialog) with Back; shut, it hears no key', () => {
  const onClose = jest.fn();
  const { rerender } = render(<FixtureDrawer id="tasks" label="Tasks" open compact onClose={onClose}>list</FixtureDrawer>);
  const sheet = screen.getByRole('dialog', { name: 'Tasks' });
  expect(sheet.dataset.fixtureShape).toBe('sheet');
  expect(sheet.getAttribute('aria-modal')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: /Back/ }));
  expect(onClose).toHaveBeenCalledWith(true);
  onClose.mockClear();
  rerender(<FixtureDrawer id="tasks" label="Tasks" open={false} compact onClose={onClose}>list</FixtureDrawer>);
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(onClose).not.toHaveBeenCalled();
});

test('modal: a labelled dialog with a backdrop and a real Close; it locks the page scroll, traps Tab and hands focus back', () => {
  const onClose = jest.fn();
  function Page() {
    const [open, setOpen] = useState(false);
    return <main id="main-content"><button type="button" onClick={() => setOpen(true)}>opener</button>{open && <Modal label="Add partner" onClose={() => { onClose(); setOpen(false); }} footer={<button type="button">Save</button>}><input aria-label="Name" /></Modal>}</main>;
  }
  const { container } = render(<Page />);
  const opener = screen.getByRole('button', { name: 'opener' });
  opener.focus();
  fireEvent.click(opener);
  const dlg = screen.getByRole('dialog', { name: 'Add partner' });
  expect(dlg.getAttribute('aria-modal')).toBe('true');
  expect(dlg.dataset.modalShape).toBe('centre');
  expect(container.querySelector('[data-ui-modal-scrim]')).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Name' }));
  expect(document.getElementById('main-content').style.overflow).toBe('hidden');
  expect(document.body.style.overflow).toBe('hidden');
  expect(modalDepth()).toBe(1);
  // Tab from the last control wraps to the first; Shift+Tab from the first to the last
  screen.getByRole('button', { name: 'Save' }).focus();
  fireEvent.keyDown(window, { key: 'Tab' });
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close Add partner' }));
  fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Save' }));
  fireEvent.click(screen.getByRole('button', { name: 'Close Add partner' }));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.getElementById('main-content').style.overflow).toBe('');
  expect(document.activeElement).toBe(opener);
  expect(modalDepth()).toBe(0);
});

test('modal with typed text: Esc, the backdrop and Close each show THE guard, never a silent loss; Keep editing, Save and Discard do what they say', () => {
  const onClose = jest.fn(), onSave = jest.fn();
  const { container } = render(<Modal label="Write email" dirty onSave={onSave} onClose={onClose}><textarea aria-label="Body" defaultValue="Hi" /></Modal>);
  const guard = () => container.querySelector('[data-ui-dirty-guard]');
  for (const press of [() => fireEvent.keyDown(window, { key: 'Escape' }), () => fireEvent.mouseDown(container.querySelector('[data-ui-modal-scrim]')), () => fireEvent.click(screen.getByRole('button', { name: 'Close Write email' }))]) {
    press();
    expect(onClose).not.toHaveBeenCalled();
    expect(guard().textContent).toContain(UNSAVED_COPY);
    expect(guard().getAttribute('role')).toBe('alertdialog');
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(guard()).toBeNull();
  }
  fireEvent.keyDown(window, { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(onSave).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('modal: its Escape reaches nothing underneath (a window, a fixture); a clean modal closes on it', () => {
  const under = jest.fn(), onClose = jest.fn(), fixtureClose = jest.fn();
  window.addEventListener('keydown', under);
  render(<><FixtureDrawer id="scout" label="Scout" open onClose={fixtureClose}>thread</FixtureDrawer><Modal label="Note" onClose={onClose}><input aria-label="Note text" /></Modal></>);
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Note text' }), { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(under).not.toHaveBeenCalled();
  expect(fixtureClose).not.toHaveBeenCalled();
  window.removeEventListener('keydown', under);
});

test('modal: on a phone it is a full sheet; a modal on a modal is reported', () => {
  const err = jest.spyOn(console, 'error').mockImplementation(() => {});
  render(<><Modal label="One" compact onClose={() => {}}>a</Modal><Modal label="Two" onClose={() => {}}>b</Modal></>);
  expect(screen.getByRole('dialog', { name: 'One' }).dataset.modalShape).toBe('sheet');
  expect(err.mock.calls.some(c => /never stacked/.test(String(c[0])))).toBe(true);
  err.mockRestore();
});

test('the dirty guard is one component: no Save without a save; its first button takes the focus', () => {
  const onDiscard = jest.fn();
  render(<DirtyGuard onDiscard={onDiscard} onKeep={() => {}} />);
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Discard' }));
  fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
  expect(onDiscard).toHaveBeenCalledTimes(1);
});

function Menu({ onClose, compact }) {
  const ref = useRef(null);
  const [open, setOpen] = useState(true);
  return <><button ref={ref} type="button" onClick={() => setOpen(o => !o)}>opener</button><button type="button">elsewhere</button>
    {open && <Popover anchorRef={ref} role="menu" label="Owner" roving="[role=menuitem]" compact={compact} onClose={r => { onClose(r); setOpen(false); }}><button type="button" role="menuitem">Ana</button><button type="button" role="menuitem">Ben</button></Popover>}</>;
}
test('popover: anchored, no backdrop; arrows move through its rows; a press outside closes it; Esc closes it and hands focus to the opener', () => {
  const onClose = jest.fn();
  const { container, unmount } = render(<Menu onClose={onClose} />);
  const pop = screen.getByRole('menu', { name: 'Owner' });
  expect(pop.dataset.popoverShape).toBe('anchored');
  expect(container.querySelector('.ov-scrim')).toBeNull();
  expect(document.activeElement.textContent).toBe('Ana');
  fireEvent.keyDown(pop, { key: 'ArrowDown' });
  expect(document.activeElement.textContent).toBe('Ben');
  fireEvent.keyDown(pop, { key: 'ArrowDown' });
  expect(document.activeElement.textContent).toBe('Ana');
  fireEvent.keyDown(pop, { key: 'ArrowUp' });
  expect(document.activeElement.textContent).toBe('Ben');
  fireEvent.mouseDown(screen.getByRole('button', { name: 'opener' }));
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.mouseDown(screen.getByRole('button', { name: 'elsewhere' }));
  expect(onClose).toHaveBeenCalledWith(false);
  unmount();
  onClose.mockClear();
  render(<Menu onClose={onClose} />);
  fireEvent.keyDown(screen.getByRole('menu', { name: 'Owner' }), { key: 'Escape' });
  expect(onClose).toHaveBeenCalledWith(true);
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'opener' }));
});

test('popover on a phone: a bottom sheet over a scrim', () => {
  const onClose = jest.fn();
  const { container } = render(<Menu onClose={onClose} compact />);
  expect(screen.getByRole('menu', { name: 'Owner' }).dataset.popoverShape).toBe('sheet');
  fireEvent.mouseDown(container.querySelector('.ov-scrim'));
  expect(onClose).toHaveBeenCalledWith(false);
});

test('a one-line form keeps what was typed through a press outside, until it is saved or the page changes', () => {
  function Reason({ onSaved }) {
    const [text, setText, clear] = usePopoverDraft('pin:employer-1');
    return <><input aria-label="Reason" value={text} onChange={e => setText(e.target.value)} /><button type="button" onClick={() => { onSaved(text); clear(); }}>Save</button></>;
  }
  const saved = jest.fn();
  const first = render(<Reason onSaved={saved} />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Reason' }), { target: { value: 'asked for a deck' } });
  first.unmount();
  const second = render(<Reason onSaved={saved} />);
  expect(screen.getByRole('textbox', { name: 'Reason' }).value).toBe('asked for a deck');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(saved).toHaveBeenCalledWith('asked for a deck');
  second.unmount();
  const third = render(<Reason onSaved={saved} />);
  expect(screen.getByRole('textbox', { name: 'Reason' }).value).toBe('');
  fireEvent.change(screen.getByRole('textbox', { name: 'Reason' }), { target: { value: 'half a thought' } });
  third.unmount();
  clearPopoverDrafts();
  render(<Reason onSaved={saved} />);
  expect(screen.getByRole('textbox', { name: 'Reason' }).value).toBe('');
});

test('the one toast: a polite status; Undo runs once and clears it; a new one replaces the last; it leaves on its own', () => {
  jest.useFakeTimers();
  const undo = jest.fn();
  const { container } = render(<ToastHost />);
  expect(container.querySelector('[data-ui-toast-host]').getAttribute('role')).toBe('status');
  expect(container.querySelector('[data-ui-toast]')).toBeNull();
  act(() => toast('Pinned Hilton', { undo }));
  expect(container.querySelector('[data-ui-toast]').textContent).toContain('Pinned Hilton');
  act(() => toast('Could not save', { tone: 'bad' }));
  expect(container.querySelectorAll('[data-ui-toast]')).toHaveLength(1);
  expect(container.querySelector('[data-ui-toast]').className).toContain('ov-toast--bad');
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  act(() => toast('Pinned Hilton', { undo }));
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(undo).toHaveBeenCalledTimes(1);
  expect(container.querySelector('[data-ui-toast]')).toBeNull();
  act(() => toast('Saved'));
  act(() => { jest.advanceTimersByTime(TOAST_MS + 10); });
  expect(container.querySelector('[data-ui-toast]')).toBeNull();
  act(() => toast('Saved'));
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(container.querySelector('[data-ui-toast]')).toBeNull();
});

// facade-v1 Stage 2 - a popover inside a modal or a fixture takes its own Esc first, wherever focus is; the draft guard.
test('Esc with a popover open closes the popover only - not the modal under it, not the fixture', () => {
  function Both() {
    const ref = useRef(null);
    const [pop, setPop] = useState(true);
    const [modal, setModal] = useState(true);
    return modal && (
      <Modal label="Quick capture" onClose={() => setModal(false)}>
        <button ref={ref} type="button">opener</button>
        {pop && <Popover anchorRef={ref} label="Due" onClose={() => setPop(false)}><button type="button">Tomorrow</button></Popover>}
      </Modal>
    );
  }
  render(<Both />);
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(screen.queryByRole('dialog', { name: 'Due' })).toBeNull();
  expect(screen.getByRole('dialog', { name: 'Quick capture' })).toBeInTheDocument();
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(screen.queryByRole('dialog', { name: 'Quick capture' })).toBeNull();
});

test('T2: the draft guard - Copy where Save sits, its own words; a form-raised ask shows the guard in the footer and Discard runs the ask', () => {
  const onCopy = jest.fn(), onClose = jest.fn(), onDiscard = jest.fn();
  const { rerender } = render(<Modal label="Write email" dirty onCopy={onCopy} onClose={onClose} footer={<span>foot</span>}><textarea aria-label="Body" data-guard-focus /></Modal>);
  fireEvent.keyDown(document.body, { key: 'Escape' });
  const guard = screen.getByRole('alertdialog', { name: 'Draft not kept' });
  expect(guard).toHaveTextContent("This draft isn't kept anywhere. Copy it, or Discard.");
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
  expect(onCopy).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
  expect(screen.getByLabelText('Body')).toHaveFocus();
  rerender(<Modal label="Write email" onCopy={onCopy} onClose={onClose} ask={{ onDiscard }} footer={<span>foot</span>}><textarea aria-label="Body" /></Modal>);
  expect(screen.queryByText('foot')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
  expect(onDiscard).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
});

test('hold: while a paid call lands, Esc and the backdrop do nothing; Close still closes', () => {
  const onClose = jest.fn();
  render(<Modal label="Write email" hold onClose={onClose}><p>Drafting…</p></Modal>);
  fireEvent.keyDown(document.body, { key: 'Escape' });
  fireEvent.mouseDown(document.querySelector('[data-ui-modal-scrim]'));
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Close Write email' }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('a rewrite asked while the close guard is up: the guard becomes the rewrite\'s - Discard runs it and closes nothing', () => {
  const onClose = jest.fn(), onDiscard = jest.fn();
  const { rerender } = render(<Modal label="Write email" dirty onCopy={jest.fn()} onClose={onClose}><textarea aria-label="Body" /></Modal>);
  fireEvent.mouseDown(document.querySelector('[data-ui-modal-scrim]'));
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  rerender(<Modal label="Write email" dirty onCopy={jest.fn()} onClose={onClose} ask={{ onDiscard }}><textarea aria-label="Body" /></Modal>);
  fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
  expect(onDiscard).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
});
