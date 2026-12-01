import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

it('keeps the persisted selected child title visible beside its context policy and supports switching', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    localStorage: browser.localStorage,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    MouseEvent: browser.MouseEvent,
    requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(Date.now()), 0),
    cancelAnimationFrame: (id: number) => clearTimeout(id),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { SubagentTopBar } = await import('@/client/lilka/features/chat/components/SideChatsDrawer/SubagentTopBar');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const selected: string[] = [];
  try {
    const common = {
      shared: false,
      editableContext: false,
      locked: true,
      pending: false,
      onToggleContext: () => {},
      siblings: [
        { id: 'leader', title: 'Contract review team', generating: false, unread: false },
        { id: 'worker', title: 'Compatibility specialist', generating: false, unread: false },
      ],
      onSelectSibling: (id: string) => selected.push(id),
    };
    await act(async () => root.render(<SubagentTopBar {...common} title="Contract review team" activeId="leader" />));
    expect(container.querySelector('[data-testid="subagent-title"]')?.textContent).toBe('Contract review team');
    expect(container.querySelector('[data-testid="subagent-history-access"]')).not.toBeNull();
    const switcher = container.querySelector('button[aria-haspopup="menu"]');
    expect(switcher).not.toBeNull();
    await act(async () => switcher?.dispatchEvent(new browser.MouseEvent('click', { bubbles: true }) as unknown as MouseEvent));
    const worker = [...document.querySelectorAll('[role="menuitem"]')].find((item) => item.textContent?.includes('Compatibility specialist'));
    expect(worker).toBeDefined();
    await act(async () => worker?.dispatchEvent(new browser.MouseEvent('click', { bubbles: true }) as unknown as MouseEvent));
    expect(selected).toEqual(['worker']);
    await act(async () => root.render(<SubagentTopBar {...common} title="Compatibility specialist" activeId="worker" />));
    expect(container.querySelector('[data-testid="subagent-title"]')?.textContent).toBe('Compatibility specialist');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.happyDOM.abort();
  }
});

it('labels missing session controls separately while retaining reconnect for actual failures', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { AcpOptionsBar } = await import('@/client/lilka/features/chat/components/AcpOptionsBar');
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <AcpOptionsBar
          agentId="agent"
          acpProvider={{ id: 'provider', name: 'Cursor', command: 'cursor-agent' }}
          warmStatus="unsupported"
          discovery={null}
          onRefresh={() => {}}
        />,
      ),
    );
    expect(container.textContent).toContain('Session controls are unavailable on this server');
    expect(container.textContent).not.toContain('Session unavailable');
    expect(container.querySelector('button')).toBeNull();
    await act(async () =>
      root.render(
        <AcpOptionsBar
          agentId="agent"
          acpProvider={{ id: 'provider', name: 'Cursor', command: 'cursor-agent' }}
          warmStatus="error"
          discovery={{ ok: false, error: 'Authentication failed', configOptions: [], modes: null, availableCommands: [], agentCapabilities: null }}
          onRefresh={() => {}}
        />,
      ),
    );
    expect(container.textContent).toContain('Session unavailable');
    expect(container.querySelector('button')).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});
