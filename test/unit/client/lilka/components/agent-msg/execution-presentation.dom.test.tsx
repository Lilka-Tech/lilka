import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

it('preserves stream order and attention without an execution toolbar in both presentation modes', async () => {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    localStorage: window.localStorage,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  mock.module('@/client/lilka/components/molecules/StreamingIndicator', () => ({ StreamingIndicator: () => null }));
  const { createRoot } = await import('react-dom/client');
  const { AgentMsg } = await import('@/client/lilka/components/molecules/AgentMsg');
  const { ConversationPresentationProvider } = await import('@/client/lilka/contexts/ConversationPresentationContext');
  const parts: any[] = [
    { type: 'reasoning', text: 'BACKEND_REASONING' },
    { type: 'tool-call', toolCall: { id: 'tool-a', name: 'read_file', input: '{}', out: 'OK', status: 'done' } },
    { type: 'tool-call', toolCall: { id: 'tool-b', name: 'failed_read', input: '{}', out: '{"error":"File missing"}', status: 'error' } },
    { type: 'text', text: 'FINAL_RESPONSE' },
  ];
  const container = document.createElement('div');
  document.body.append(container);
  let root = createRoot(container);
  const render = (streaming = false) =>
    act(async () =>
      root.render(
        <ConversationPresentationProvider principal="summary-test">
          <AgentMsg
            agentName="QA"
            agentColor="red"
            agentAvatar="Q"
            body="FINAL_RESPONSE"
            parts={parts}
            duration="8.0s"
            executionKey="A:chat:run"
            executionStatus={streaming ? 'running' : 'completed'}
            isStreaming={streaming}
          />
        </ConversationPresentationProvider>,
      ),
    );

  try {
    await render();
    expect(container.querySelector('[aria-label="Execution controls"]')).toBeNull();
    expect(container.textContent).not.toContain('Expand all');
    expect(container.textContent).toContain('FINAL_RESPONSE');
    expect(container.textContent).toContain('failed_read');
    expect(container.textContent).not.toContain('BACKEND_REASONING');
    await act(async () => root.unmount());
    localStorage.setItem('lilka:conversation-presentation:summary-test', JSON.stringify({ mode: 'detailed' }));
    root = createRoot(container);
    await render(true);
    expect(container.textContent).toContain('Reasoning');
    // Open reasoning's individual disclosure and verify its actual position.
    const reasoning = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Reasoning'));
    if (reasoning) await act(async () => reasoning.click());
    const text = container.textContent!;
    expect(text.indexOf('Reasoning')).toBeLessThan(text.indexOf('read_file'));
    expect(text.indexOf('read_file')).toBeLessThan(text.indexOf('failed_read'));
    expect(text.indexOf('failed_read')).toBeLessThan(text.indexOf('FINAL_RESPONSE'));
    await act(async () => root.unmount());
    root = createRoot(container);
    await render();
    expect(container.textContent!.indexOf('Reasoning')).toBeLessThan(container.textContent!.indexOf('FINAL_RESPONSE'));
    expect(container.textContent).not.toContain('Expand activity');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});
