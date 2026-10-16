import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { SubagentTab, type SubagentTabAction } from '@/client/lilka/features/projects/views/SubagentTab';

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    SVGElement: browser.SVGElement,
    Node: browser.Node,
    Event: browser.Event,
    MouseEvent: browser.MouseEvent,
    KeyboardEvent: browser.KeyboardEvent,
    navigator: browser.navigator,
    getComputedStyle: browser.getComputedStyle.bind(browser),
    requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(Date.now()), 0),
    cancelAnimationFrame: (id: number) => clearTimeout(id),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const baseProps = {
  id: 'child-1',
  title: 'Researcher',
  selected: true,
  docked: false,
  tabIndex: 0,
  viewMode: 'conversation' as const,
  onSelect: () => {},
  onAction: (_id: string, _action: SubagentTabAction) => {},
};

describe('SubagentTab', () => {
  it('shows a generation dot while generating and no unread badge', async () => {
    await act(async () => root.render(<SubagentTab {...baseProps} generating unread />));
    const tab = container.querySelector('[role="tab"]');
    expect(tab?.getAttribute('data-generating')).toBe('true');
    expect(container.querySelector('[data-testid="subagent-generating-dot"]')).not.toBeNull();
    // While generating, the unread badge is suppressed (generation takes priority).
    expect(container.querySelector('[data-testid="subagent-unread-badge"]')).toBeNull();
  });

  it('shows an unread badge when idle with an unseen reply', async () => {
    await act(async () => root.render(<SubagentTab {...baseProps} generating={false} unread />));
    const tab = container.querySelector('[role="tab"]');
    expect(tab?.getAttribute('data-unread')).toBe('true');
    expect(container.querySelector('[data-testid="subagent-unread-badge"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="subagent-generating-dot"]')).toBeNull();
  });

  it('shows neither indicator when read and idle', async () => {
    await act(async () => root.render(<SubagentTab {...baseProps} generating={false} unread={false} />));
    expect(container.querySelector('[data-testid="subagent-generating-dot"]')).toBeNull();
    expect(container.querySelector('[data-testid="subagent-unread-badge"]')).toBeNull();
  });

  it('offers "show activity" in the 3-dot menu and emits the action', async () => {
    const actions: Array<{ id: string; action: SubagentTabAction }> = [];
    await act(async () => root.render(<SubagentTab {...baseProps} onAction={(id, action) => actions.push({ id, action })} />));
    const menuButton = [...container.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.getAttribute('aria-haspopup') === 'menu',
    );
    expect(menuButton).not.toBeNull();
    await act(async () => menuButton?.click());
    const showActivity = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((button) =>
      button.textContent?.includes('Show activity'),
    );
    expect(showActivity).not.toBeNull();
    await act(async () => showActivity?.click());
    expect(actions).toContainEqual({ id: 'child-1', action: 'show-activity' });
  });

  it('offers "show conversation" when already in activity mode', async () => {
    const actions: Array<{ id: string; action: SubagentTabAction }> = [];
    await act(async () =>
      root.render(<SubagentTab {...baseProps} viewMode="activity" onAction={(id, action) => actions.push({ id, action })} />),
    );
    const menuButton = [...container.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.getAttribute('aria-haspopup') === 'menu',
    );
    await act(async () => menuButton?.click());
    const showConversation = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((button) =>
      button.textContent?.includes('Show conversation'),
    );
    expect(showConversation).not.toBeNull();
    await act(async () => showConversation?.click());
    expect(actions).toContainEqual({ id: 'child-1', action: 'show-conversation' });
  });
});
