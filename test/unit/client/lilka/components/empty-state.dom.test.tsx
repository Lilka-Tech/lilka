import { afterEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

// Derived from spec RBUI-01/02/05/06 + T7 Done-when:
// - EmptyState pilot keeps its public API (props/aria) and renders content
// - reduced-motion on disables the introduced animation (static render)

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
  const listeners = new Set<ChangeListener>();
  const mql = {
    matches,
    media: '(prefers-reduced-motion: reduce)',
    addEventListener: (_t: string, cb: ChangeListener) => listeners.add(cb),
    removeEventListener: (_t: string, cb: ChangeListener) => listeners.delete(cb),
  };
  (window as unknown as { matchMedia: (q: string) => typeof mql }).matchMedia = () => mql;
}

afterEach(() => {
  const w = globalThis.window as unknown as { happyDOM?: { abort: () => void } };
  w.happyDOM?.abort();
});

async function renderEmptyState(onClick: () => void) {
  const { createRoot } = await import('react-dom/client');
  const { EmptyState } = await import('@/client/lilka/components/ui/empty-state');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <EmptyState
        icon="Sparkles"
        title="Nothing here yet"
        description="Create your first item to get started."
        role="status"
        actions={[{ label: 'Create', variant: 'primary', onClick }]}
      />,
    ),
  );
  return {
    container,
    async unmount() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

it('preserves public API (title, description, role, action callback) with motion on', async () => {
  installDom();
  stubMatchMedia(false);
  let clicks = 0;
  const view = await renderEmptyState(() => {
    clicks += 1;
  });
  expect(view.container.textContent).toContain('Nothing here yet');
  expect(view.container.textContent).toContain('Create your first item to get started.');
  const statusEl = view.container.querySelector('[role="status"]') as HTMLElement;
  expect(statusEl).not.toBeNull();
  expect(statusEl.getAttribute('data-motion')).toBe('reveal');
  const button = [...view.container.querySelectorAll('button')].find((b) => b.textContent === 'Create') as HTMLButtonElement;
  expect(button).toBeTruthy();
  await act(async () => button.click());
  expect(clicks).toBe(1);
  await view.unmount();
});

it('disables the introduced animation when reduced-motion is on', async () => {
  installDom();
  stubMatchMedia(true);
  const view = await renderEmptyState(() => {});
  const statusEl = view.container.querySelector('[role="status"]') as HTMLElement;
  expect(statusEl).not.toBeNull();
  expect(statusEl.getAttribute('data-motion')).toBe('static');
  expect(statusEl.style.transition).toBe('');
  expect(view.container.textContent).toContain('Nothing here yet');
  await view.unmount();
});
