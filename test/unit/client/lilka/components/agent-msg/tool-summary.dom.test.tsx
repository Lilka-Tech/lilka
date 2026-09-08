import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

it('shows real call duration and reported files, protects failures and filters without hiding the response', async () => {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    localStorage: window.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  mock.module('@/client/lilka/components/molecules/StreamingIndicator', () => ({ StreamingIndicator: () => null }));
  const { createRoot } = await import('react-dom/client');
  const { AgentMsg } = await import('@/client/lilka/components/molecules/AgentMsg/AgentMsg');
  const { ConversationPresentationProvider } = await import('@/client/lilka/contexts/ConversationPresentationContext');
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
    expect(container.textContent).toContain('falhou');
    await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === 'Expandir atividade')!.click());
    expect(container.textContent).toContain('1.50 s');
    expect(container.textContent).toContain('Arquivos informados: qa.txt (modified)');
    await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    expect(container.querySelector('[data-tool-call-id="ok"]')).toBeNull();
    expect(container.querySelector('[data-tool-call-id="error"]')).not.toBeNull();
    expect(container.textContent).toContain('FINAL_RESPONSE');
    await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    expect(container.querySelector('[data-tool-call-id="ok"]')).not.toBeNull();
    await act(async () =>
      root.render(
        <ConversationPresentationProvider principal="tool-summary">
          <AgentMsg
            agentName="QA"
            agentAvatar="Q"
            agentColor="blue"
            body=""
            hideIdentity
            executionKey="pending:run"
            isStreaming
            awaitingUserPrompt
            awaitingToolCallId="permission"
            parts={[{ type: 'tool-call', toolCall: { id: 'permission', name: 'requires_permission', input: '{}', status: 'running' } }]}
          />
        </ConversationPresentationProvider>,
      ),
    );
    expect(container.textContent).toContain('aguardando confirmação');
    expect(container.textContent).toContain('0 falhas');
    expect(container.querySelector('[data-tool-error="true"]')).toBeNull();
    await act(async () =>
      root.render(
        <ConversationPresentationProvider principal="tool-summary">
          <AgentMsg
            agentName="QA"
            agentAvatar="Q"
            agentColor="blue"
            body=""
            hideIdentity
            executionKey="resolved:run"
            parts={[
              {
                type: 'acp-user-prompt',
                prompt: {
                  requestId: 'run:42',
                  runId: 'run',
                  toolCallId: 'permission',
                  method: 'cursor/ask_question',
                  status: 'pending',
                  questions: [{ id: 'allow', prompt: 'Autorizar?', allowMultiple: false, options: [{ id: 'no', label: 'Não autorizar' }] }],
                },
                resolved: { outcome: 'answered', answers: [{ questionId: 'allow', selectedOptionIds: ['no'] }] },
              },
              { type: 'tool-call', toolCall: { id: 'permission', name: 'requires_permission', input: '{}', status: 'denied' } },
            ]}
          />
        </ConversationPresentationProvider>,
      ),
    );
    await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === 'Expandir tudo')!.click());
    expect(container.textContent).toContain('Respondido');
    expect(container.textContent).toContain('Não autorizar');
    expect(container.textContent).not.toContain('aguardando confirmação');
    expect(container.querySelector('[role="form"]')).toBeNull();
    expect(container.textContent).toContain('1 falha');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});
