import { afterEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

// Contract for the layout primitives: they map props to data attributes (styled
// by layout.module.css), support `as`, and never swallow props or children.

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

it('Stack renders a vertical container and forwards layout props', async () => {
  installEnv();
  const { Stack } = await import('@/client/lilka/components/ui/layout');
  const container = await render(
    <Stack gap={8} padding={12} align="center" justify="between" className="extra" data-testid="stack">
      <span>child</span>
    </Stack>,
  );
  const node = container.querySelector('[data-testid="stack"]') as HTMLElement;
  expect(node.tagName).toBe('DIV');
  expect(node.className).toContain('extra');
  expect(node.getAttribute('data-gap')).toBe('8');
  expect(node.getAttribute('data-padding')).toBe('12');
  expect(node.getAttribute('data-align')).toBe('center');
  expect(node.getAttribute('data-justify')).toBe('between');
  expect(node.textContent).toBe('child');
});

it('Inline supports a custom element and wrapping', async () => {
  installEnv();
  const { Inline } = await import('@/client/lilka/components/ui/layout');
  const container = await render(
    <Inline as="nav" gap={6} wrap aria-label="toolbar">
      <button type="button">a</button>
    </Inline>,
  );
  const node = container.querySelector('nav') as HTMLElement;
  expect(node).not.toBeNull();
  expect(node.getAttribute('aria-label')).toBe('toolbar');
  expect(node.getAttribute('data-wrap')).toBe('true');
  expect(node.getAttribute('data-align')).toBe('center');
  expect(node.getAttribute('data-gap')).toBe('6');
});

it('Grid uses fixed columns or an auto-fill minimum width', async () => {
  installEnv();
  const { Grid } = await import('@/client/lilka/components/ui/layout');
  const container = await render(
    <div>
      <Grid columns={3} gap={12} data-testid="fixed" />
      <Grid minColumnWidth={260} gap={12} data-testid="auto" />
    </div>,
  );
  const fixed = container.querySelector('[data-testid="fixed"]') as HTMLElement;
  const auto = container.querySelector('[data-testid="auto"]') as HTMLElement;
  expect(fixed.getAttribute('data-columns')).toBe('3');
  expect(auto.getAttribute('data-columns')).toBeNull();
  expect(auto.style.gridTemplateColumns).toBe('repeat(auto-fill, minmax(260px, 1fr))');
});

it('forwards refs to the rendered element', async () => {
  installEnv();
  const { createRef } = await import('react');
  const { Stack } = await import('@/client/lilka/components/ui/layout');
  const ref = createRef<HTMLElement>();
  await render(<Stack ref={ref} data-testid="with-ref" />);
  expect(ref.current).toBe(document.querySelector('[data-testid="with-ref"]'));
});
