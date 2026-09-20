import { afterEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import type { ReactNode } from 'react';
import { act } from 'react';
import type { AgentSidebarItem } from '@/client/lilka/utils/agentPresentation';

// Derived from spec RBUI-07/08/10 + T15 Done-when:
// - the agents/workshop listing surface keeps its structure and interaction:
//   every list item renders and clicking one fires onSelectAgent;
// - the list gains incremental entry motion when motion is allowed
//   (items wrapped by the Stagger primitive expose data-motion=reveal) and
//   drops it under prefers-reduced-motion (data-motion=static), with the same
//   item order/props/aria preserved.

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

const agents: AgentSidebarItem[] = [
  { id: 'a1', name: 'Alpha', description: null, type: 'user', acpCommand: null, acpProvider: null, model: null, displayName: null },
  { id: 'a2', name: 'Beta', description: null, type: 'user', acpCommand: null, acpProvider: null, model: null, displayName: null },
];

it('renders every agent and fires selection on click, with staggered entry motion', async () => {
  installDom();
  stubMatchMedia(false);
  const { AgentsSidebar } = await import('@/client/lilka/features/chat/components/AgentsSidebar/AgentsSidebar');
  let selected: string | null = null;
  const view = await render(<AgentsSidebar agents={agents} activeAgentId={null} onSelectAgent={(id) => (selected = id)} onNewAgent={() => {}} />);
  const items = [...view.container.querySelectorAll('button[aria-label]')].filter((b) => (b.getAttribute('aria-label') ?? '').includes('Alpha'));
  expect(items.length).toBeGreaterThanOrEqual(1);
  // Each list item is wrapped by the Stagger/Reveal primitive when motion is on.
  const wrappers = [...view.container.querySelectorAll('[data-motion="reveal"]')];
  expect(wrappers.length).toBeGreaterThanOrEqual(2);
  await act(async () => (items[0] as HTMLButtonElement).click());
  expect(selected).toBe('a1');
  await view.unmount();
});

it('drops the entry motion under reduced-motion while keeping the same items and selection', async () => {
  installDom();
  stubMatchMedia(true);
  const { AgentsSidebar } = await import('@/client/lilka/features/chat/components/AgentsSidebar/AgentsSidebar');
  let selected: string | null = null;
  const view = await render(<AgentsSidebar agents={agents} activeAgentId={null} onSelectAgent={(id) => (selected = id)} onNewAgent={() => {}} />);
  expect(view.container.querySelectorAll('[data-motion="reveal"]').length).toBe(0);
  const statics = [...view.container.querySelectorAll('[data-motion="static"]')];
  expect(statics.length).toBeGreaterThanOrEqual(2);
  const beta = [...view.container.querySelectorAll('button[aria-label]')].find((b) => (b.getAttribute('aria-label') ?? '').includes('Beta'));
  await act(async () => (beta as HTMLButtonElement).click());
  expect(selected).toBe('a2');
  await view.unmount();
});
