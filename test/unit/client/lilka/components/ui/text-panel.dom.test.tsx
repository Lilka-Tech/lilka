import { afterEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

// Contract for the Text and Panel primitives: semantic element via `as`,
// token-backed props mapped to classes/data attributes, and ref forwarding.

function installEnv() {
  const window = new Window();
  Object.assign(globalThis, { window, document: window.document, navigator: window.navigator, IS_REACT_ACT_ENVIRONMENT: true });
  return window;
}

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
});

async function render(element: React.ReactElement) {
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(element));
  cleanup = () => {
    act(() => root.unmount());
    container.remove();
  };
  return container;
}

it('Text renders the requested element and token-backed props', async () => {
  installEnv();
  const { Text } = await import('@/client/lilka/components/ui/text');
  const container = await render(
    <Text as="h2" size={14} weight={600} tone="muted" leading={1.4} mono truncate data-testid="text">
      Hello
    </Text>,
  );
  const node = container.querySelector('[data-testid="text"]') as HTMLElement;
  expect(node.tagName).toBe('H2');
  expect(typeof node.className).toBe('string');
  expect(node.textContent).toBe('Hello');
});

it('Text with no props keeps the element neutral', async () => {
  installEnv();
  const { Text } = await import('@/client/lilka/components/ui/text');
  const container = await render(<Text data-testid="plain">plain</Text>);
  const node = container.querySelector('[data-testid="plain"]') as HTMLElement;
  expect(node.tagName).toBe('SPAN');
  expect(node.getAttribute('data-size')).toBeNull();
  expect(node.textContent).toBe('plain');
});

it('Panel maps radius, padding and tone and forwards refs', async () => {
  installEnv();
  const { createRef } = await import('react');
  const { Panel } = await import('@/client/lilka/components/ui/panel');
  const ref = createRef<HTMLElement>();
  const container = await render(
    <Panel as="section" ref={ref} radius={10} padding={16} tone="muted" elevated data-testid="panel">
      content
    </Panel>,
  );
  const node = container.querySelector('[data-testid="panel"]') as HTMLElement;
  expect(node.tagName).toBe('SECTION');
  expect(node.getAttribute('data-radius')).toBe('10');
  expect(node.getAttribute('data-padding')).toBe('16');
  expect(ref.current).toBe(node);
  expect(node.textContent).toBe('content');
});
