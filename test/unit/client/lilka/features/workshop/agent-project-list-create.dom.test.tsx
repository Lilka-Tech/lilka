import { expect, it, mock } from 'bun:test';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Window } from 'happy-dom';
import { act } from 'react';

const cache = new QueryClient({
  defaultOptions: { queries: { staleTime: Infinity, retry: false } },
});
const rows: Record<string, Array<{ id: string; name: string }>> = {
  a: [],
  b: [{ id: 'b1', name: 'Outro projeto' }],
};
mock.module('@/client/lilka/service', () => ({
  trpc: {
    acpRouter: { queryAcpProviders: { useQuery: () => ({ data: [] }) } },
    useUtils: () => ({
      agentRouter: {
        queryAgents: {
          invalidate: () => cache.invalidateQueries({ queryKey: ['global'] }),
        },
        queryAgentsByProject: {
          invalidate: ({ projectId }: { projectId: string }) => cache.invalidateQueries({ queryKey: ['project', projectId] }),
        },
      },
      projectRouter: {
        queryProjectById: { invalidate: () => {} },
        queryProjects: { invalidate: () => {} },
      },
    }),
    modelRouter: { queryModels: { useQuery: () => ({ data: [] }) } },
    freeSetupRouter: { describeFreeSetup: { useQuery: () => ({ data: undefined }) } },
    agentRouter: {
      createAgent: {
        useMutation: ({ onSuccess }: { onSuccess: (agent: { id: string }) => void }) => ({
          isPending: false,
          mutate: (input: { name: string; scopeProjectId: string }) => {
            rows[input.scopeProjectId] = [...rows[input.scopeProjectId], { id: 'new', name: input.name }];
            onSuccess({ id: 'new' });
          },
        }),
      },
    },
  },
}));
it('shows a newly created project agent in an already cached list without refreshing the page', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = require('react-dom/client');
  const { NewAgentDialog } = require('@/client/lilka/features/console/views/AgentsView/NewAgentDialog');
  function List({ project }: { project: string }) {
    const query = useQuery({
      queryKey: ['project', project],
      queryFn: async () => rows[project],
    });
    return <output data-project={project}>{query.data?.map((row) => row.name).join(',')}</output>;
  }
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <QueryClientProvider client={cache}>
          <List project="a" />
          <List project="b" />
          <NewAgentDialog scopeProjectId="a" onCreated={() => {}} onClose={() => {}} />
        </QueryClientProvider>,
      ),
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(container.querySelector('[data-project="a"]')?.textContent).toBe('');
    expect(container.querySelector('[data-project="b"]')?.textContent).toBe('Outro projeto');
    for (const [selector, value, prototype] of [
      ['input', 'Novo agente', browser.HTMLInputElement.prototype],
      ['textarea', 'Descrição do agente', browser.HTMLTextAreaElement.prototype],
    ] as const) {
      const field = container.querySelector(selector)!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(field, value);
        field.dispatchEvent(new browser.Event('input', { bubbles: true }) as unknown as Event);
      });
    }
    await act(async () =>
      container.querySelector('form')!.dispatchEvent(
        new browser.Event('submit', {
          bubbles: true,
          cancelable: true,
        }) as unknown as Event,
      ),
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(container.querySelector('[data-project="a"]')?.textContent).toBe('Novo agente');
    expect(container.querySelector('[data-project="b"]')?.textContent).toBe('Outro projeto');
  } finally {
    await act(async () => root.unmount());
    cache.clear();
    browser.happyDOM.abort();
    container.remove();
  }
});
