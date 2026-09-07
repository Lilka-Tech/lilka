import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

it('shows active silence without declaring an error or reading decorative completion as factual status', async () => {
  const window = new Window();
  Object.assign(globalThis, { window, document: window.document, navigator: window.navigator, IS_REACT_ACT_ENVIRONMENT: true });
  mock.module('@/client/lilka/service', () => ({
    trpc: {
      systemBehaviorRouter: {
        querySystemBehaviors: {
          useQuery: () => ({ data: [{ key: 'streaming-status', enabled: true, prompts: { connecting: 'Concluído — frase decorativa' } }] }),
        },
      },
    },
  }));
  const { createRoot } = await import('react-dom/client');
  const { StreamingIndicator } = await import('@/client/lilka/components/molecules/StreamingIndicator/StreamingIndicator');
  const { ConversationProgressContext } = await import('@/client/lilka/contexts/ConversationProgressContext');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const now = Date.now();
  try {
    await act(async () =>
      root.render(
        <ConversationProgressContext.Provider
          value={{ phase: 'waiting-provider', startedAt: new Date(now - 20000).toISOString(), lastEventAt: new Date(now - 16000).toISOString() }}
        >
          <StreamingIndicator />
        </ConversationProgressContext.Provider>,
      ),
    );
    expect(container.querySelector('[role="status"]')!.textContent).toContain('Aguardando eventos do provedor');
    expect(container.querySelector('[role="status"]')!.textContent).toContain('continua ativa');
    expect(container.querySelector('[role="status"]')!.textContent).not.toContain('Concluído');
    expect(container.querySelector('[aria-hidden="true"]')!.textContent).toContain('frase decorativa');
    expect(container.querySelector('[aria-live="off"]')!.textContent).toContain('Sem novos eventos há 16 s');
    expect(container.querySelector('[role="alert"]')).toBeNull();
    await act(async () =>
      root.render(
        <ConversationProgressContext.Provider
          value={{ phase: 'generating', startedAt: new Date(now - 20000).toISOString(), lastEventAt: new Date(now).toISOString() }}
        >
          <StreamingIndicator />
        </ConversationProgressContext.Provider>,
      ),
    );
    expect(container.textContent).not.toContain('Sem novos eventos há');
    await act(async () =>
      root.render(
        <ConversationProgressContext.Provider
          value={{ phase: 'finalizing', startedAt: new Date(now - 20000).toISOString(), lastEventAt: new Date(now).toISOString() }}
        >
          <StreamingIndicator />
        </ConversationProgressContext.Provider>,
      ),
    );
    expect(container.querySelector('[role="status"]')!.textContent).toContain('Finalizando o registro');
    expect(container.querySelector('[role="status"]')!.textContent).not.toContain('Concluído');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});
