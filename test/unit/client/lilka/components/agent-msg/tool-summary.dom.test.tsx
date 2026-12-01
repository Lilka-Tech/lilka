import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

mock.module('@/client/lilka/components/molecules/StreamingIndicator', () => ({ StreamingIndicator: () => null }));
const trpcClientStub: any = new Proxy(() => Promise.resolve({ items: [], nextCursor: null }), {
  get: () => trpcClientStub,
  apply: () => Promise.resolve({ items: [], nextCursor: null }),
});
mock.module('@/client/lilka/service', () => ({
  trpc: {
    systemBehaviorRouter: {
      querySystemBehaviors: { useQuery: () => ({ data: [] }) },
    },
  },
  trpcClient: trpcClientStub,
}));

it('shows real call duration and reported files, protects failures and keeps the final response visible', async () => {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    localStorage: window.localStorage,
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { ConversationPresentationProvider } = await import('@/client/lilka/contexts/ConversationPresentationContext');
  const { AgentMsg } = await import('@/client/lilka/components/molecules/AgentMsg/AgentMsg');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const parts = [
    {
      type: 'tool-call' as const,
      toolCall: {
        id: 'ok',
        name: 'write_file',
        input: '{"path":"qa.txt"}',
        out: '{"files":[{"path":"qa.txt","change":"modified"}]}',
        status: 'done' as const,
        startedAt: '2026-09-05T00:00:00Z',
        completedAt: '2026-09-05T00:00:01.500Z',
      },
    },
    { type: 'tool-call' as const, toolCall: { id: 'error', name: 'failed_tool', input: '{}', out: '{"error":"password=short-secret"}' } },
    { type: 'text' as const, text: 'FINAL_RESPONSE' },
  ];
  try {
    await act(async () =>
      root.render(
        <ConversationPresentationProvider principal="tool-summary">
          <AgentMsg agentName="QA" agentAvatar="Q" agentColor="blue" body="" hideIdentity executionKey="A:run" parts={parts} />
        </ConversationPresentationProvider>,
      ),
    );
    expect(container.textContent).not.toContain('short-secret');
    expect(container.textContent).not.toContain('qa.txt');
    const activityToggle = [...container.querySelectorAll('button')].find((button) =>
      button.getAttribute('aria-label')?.toLowerCase().includes('activity details'),
    );
    expect(activityToggle).not.toBeUndefined();
    await act(async () => activityToggle!.click());
    expect(container.textContent).toContain('Failed Tool');
    const writeFileHeader = container.querySelector('[data-tool-call-id="ok"] > button') as HTMLElement;
    await act(async () => writeFileHeader.click());
    expect(container.textContent).toContain('qa.txt');
    expect(container.textContent).toContain('modified');
    expect(container.querySelector('[data-tool-call-id="ok"]')).not.toBeNull();
    expect(container.querySelector('[data-tool-call-id="error"]')).not.toBeNull();
    expect(container.textContent).toContain('FINAL_RESPONSE');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});
