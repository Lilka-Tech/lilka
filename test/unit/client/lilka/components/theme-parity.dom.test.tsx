import { afterEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import type { ReactNode } from 'react';
import { act } from 'react';

// Derived from spec RBUI-02 (edge: dark/light) + T18 Done-when:
// - the key reskinned components (Button, Card, EmptyState) render without error
//   in BOTH the dark and light themes (the .dark class on <html> is the theme
//   switch), and
// - they carry no hard-coded colors: every color-bearing inline style resolves a
//   design token via var(--...) / color-mix(... var(--...)), never a raw hex or
//   rgb() literal. Token-driven color is what lets a single markup work in both
//   themes.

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

// A raw color literal is a hex (#abc / #aabbcc) or an rgb()/rgba()/hsl() literal
// that is NOT wrapped by a token. Token usage (var(--...)) and color-mix over a
// token are allowed. Property-name substrings that merely contain letters like
// "grid" are not colors, so we only scan the inline style's color-bearing values.
const RAW_HEX = /#[0-9a-fA-F]{3,8}\b/;
const RAW_RGB_HSL = /\b(?:rgb|rgba|hsl|hsla)\(/;

function collectStyledElements(root: HTMLElement): HTMLElement[] {
  const withStyle = [...root.querySelectorAll<HTMLElement>('[style]')];
  return root.getAttribute('style') ? [root, ...withStyle] : withStyle;
}

function assertNoHardCodedColors(root: HTMLElement) {
  for (const el of collectStyledElements(root)) {
    const style = el.getAttribute('style') ?? '';
    // color literals only matter if they are not part of a var()/color-mix token.
    // If a hex or rgb literal appears at all, it is a hard-coded color.
    expect(style).not.toMatch(RAW_HEX);
    expect(style).not.toMatch(RAW_RGB_HSL);
  }
}

async function loadComponents() {
  const { Button } = await import('@/client/lilka/components/atoms/Button');
  const { Card } = await import('@/client/lilka/components/molecules/Card/Card');
  const { EmptyState } = await import('@/client/lilka/components/ui/empty-state');
  return { Button, Card, EmptyState };
}

function Sample({ Button, Card, EmptyState }: Awaited<ReturnType<typeof loadComponents>>) {
  return (
    <div>
      <Button variant="accent">Go</Button>
      <Card title="Card title" subtitle="Sub">
        <span>body</span>
      </Card>
      <EmptyState icon="Agents" title="Nothing here" description="Create one to get started" />
    </div>
  );
}

it('renders Button, Card and EmptyState in the dark theme with token-only colors', async () => {
  installDom();
  stubMatchMedia(true); // reduced-motion on keeps the render deterministic
  document.documentElement.classList.add('dark');
  const parts = await loadComponents();
  const view = await render(<Sample {...parts} />);
  expect(document.documentElement.classList.contains('dark')).toBe(true);
  expect(view.container.querySelector('button.lk-btn')).not.toBeNull();
  expect(view.container.textContent).toContain('Card title');
  expect(view.container.textContent).toContain('Nothing here');
  assertNoHardCodedColors(view.container);
  document.documentElement.classList.remove('dark');
  await view.unmount();
});

it('renders the same components in the light theme with token-only colors', async () => {
  installDom();
  stubMatchMedia(true);
  document.documentElement.classList.remove('dark');
  const parts = await loadComponents();
  const view = await render(<Sample {...parts} />);
  expect(document.documentElement.classList.contains('dark')).toBe(false);
  expect(view.container.querySelector('button.lk-btn')).not.toBeNull();
  expect(view.container.textContent).toContain('Card title');
  expect(view.container.textContent).toContain('Nothing here');
  assertNoHardCodedColors(view.container);
  await view.unmount();
});
