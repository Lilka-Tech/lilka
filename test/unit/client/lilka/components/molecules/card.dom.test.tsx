import { afterEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import type { ReactNode } from 'react';
import { act } from 'react';

// Derived from spec RBUI-07/08/10 + T10 Done-when:
// - slots/props preserved (title/subtitle/right/children)
// - entry animated when motion on (data-motion=reveal); static when reduced
// - CollapsibleCard toggles body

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

it('Card preserves title/subtitle/right/children slots and animates on entry', async () => {
  installDom();
  stubMatchMedia(false);
  const { Card } = await import('@/client/lilka/components/molecules/Card/Card');
  const view = await render(
    <Card title="Title" subtitle="Sub" right={<span>R</span>}>
      <p>body</p>
    </Card>,
  );
  const el = view.container.querySelector('[data-motion]') as HTMLElement;
  expect(el.getAttribute('data-motion')).toBe('reveal');
  expect(view.container.textContent).toContain('Title');
  expect(view.container.textContent).toContain('Sub');
  expect(view.container.textContent).toContain('R');
  expect(view.container.textContent).toContain('body');
  await view.unmount();
});

it('Card renders static (no entry animation) under reduced-motion, content intact', async () => {
  installDom();
  stubMatchMedia(true);
  const { Card } = await import('@/client/lilka/components/molecules/Card/Card');
  const view = await render(
    <Card title="T">
      <p>keep</p>
    </Card>,
  );
  const el = view.container.querySelector('[data-motion]') as HTMLElement;
  expect(el.getAttribute('data-motion')).toBe('static');
  expect(view.container.textContent).toContain('T');
  expect(view.container.textContent).toContain('keep');
  await view.unmount();
});

it('CollapsibleCard toggles body via chevron, preserving aria-expanded', async () => {
  installDom();
  stubMatchMedia(false);
  const { CollapsibleCard } = await import('@/client/lilka/components/molecules/Card/Card');
  const view = await render(
    <CollapsibleCard title="Section" defaultExpanded={true}>
      <p>content</p>
    </CollapsibleCard>,
  );
  const chevron = view.container.querySelector('[aria-expanded]') as HTMLButtonElement;
  expect(chevron.getAttribute('aria-expanded')).toBe('true');
  expect(view.container.textContent).toContain('content');
  expect(view.container.querySelector('[data-motion="reveal"]')).not.toBeNull();
  await act(async () => chevron.click());
  expect(chevron.getAttribute('aria-expanded')).toBe('false');
  expect(view.container.textContent).not.toContain('content');
  await view.unmount();
});
