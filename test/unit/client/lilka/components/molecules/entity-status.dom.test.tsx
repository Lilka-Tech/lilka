import { afterEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import type { ReactNode } from 'react';
import { act } from 'react';

// Derived from spec RBUI-07/08/10 + T12 Done-when:
// - EntityListItem preserves props/aria (aria-label, aria-current) and fires onClick
// - motion disabled under reduced-motion (row transition removed)
// - StatusChip preserves status label + aria-label

type ChangeListener = (event: { matches: boolean }) => void;

function installDom() {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  return window;
}

function stubMatchMedia(matches: boolean) {
  const mql = {
    matches,
    media: '(prefers-reduced-motion: reduce)',
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  (window as unknown as { matchMedia: (q: string) => typeof mql }).matchMedia = () => mql;
}

afterEach(() => {
  const w = globalThis.window as unknown as { happyDOM?: { abort: () => void } };
  w.happyDOM?.abort();
});

async function render(node: ReactNode) {
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(node));
  return {
    container,
    async unmount() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

it('EntityListItem preserves aria + active state and fires onClick', async () => {
  installDom();
  stubMatchMedia(false);
  const { EntityListItem } = await import('@/client/lilka/components/molecules/EntityListItem/EntityListItem');
  let clicked = 0;
  const view = await render(<EntityListItem name="Agent A" typeLabel="AGENTE" meta="ready" active onClick={() => (clicked += 1)} />);
  const btn = view.container.querySelector('button') as HTMLButtonElement;
  expect(btn.getAttribute('aria-current')).toBe('true');
  expect(btn.getAttribute('aria-label')).toContain('AGENTE');
  expect(btn.getAttribute('aria-label')).toContain('Agent A');
  await act(async () => btn.click());
  expect(clicked).toBe(1);
  await view.unmount();
});

it('EntityListItem removes transition under reduced-motion', async () => {
  installDom();
  stubMatchMedia(true);
  const { EntityListItem } = await import('@/client/lilka/components/molecules/EntityListItem/EntityListItem');
  const view = await render(<EntityListItem name="Agent B" onClick={() => {}} />);
  const btn = view.container.querySelector('button') as HTMLButtonElement;
  expect(btn.style.transition).toBe('none');
  await view.unmount();
});

it('StatusChip preserves status label and aria-label', async () => {
  installDom();
  stubMatchMedia(false);
  const { StatusChip } = await import('@/client/lilka/components/molecules/StatusChip/StatusChip');
  const view = await render(<StatusChip status="running" />);
  const chip = view.container.querySelector('.lk-chip') as HTMLElement;
  expect(chip).not.toBeNull();
  expect(chip.getAttribute('aria-label')).toBeTruthy();
  expect(chip.textContent && chip.textContent.length).toBeGreaterThan(0);
  await view.unmount();
});
