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
    useUtils: () => ({
      agentRouter: {
        queryAgents: { invalidate: () => cache.invalidateQueries({ queryKey: ['global'] }) },
        queryAgentById: { invalidate: () => Promise.resolve() },
        queryAgentsByProject: { invalidate: () => cache.invalidateQueries({ queryKey: ['project'] }) },
      },
    }),
    agentRouter: {
      updateAgent: {
        useMutation: () => ({
          mutate: (input: { id: string; name: string }, callbacks: { onSuccess: () => void }) => {
            rows.a = rows.a.map((row) => (row.id === input.id ? { ...row, name: input.name } : row));
            callbacks.onSuccess();
          },
        }),
      },
    },
  },
}));
it('updates the cached project agent list after autosave without changing another project', async () => {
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
  const { useDebouncedAgentUpdate } = require('@/client/lilka/hooks/useDebouncedAgentUpdate');
  rows.a = [{ id: 'a1', name: 'Nome anterior' }];
  function Editor() {
    const save = useDebouncedAgentUpdate('a1');
    return (
      <button
        type="button"
        onClick={() => {
          save.updateField('name', 'Nome atualizado');
          save.flush();
        }}
      >
        Renomear
      </button>
    );
  }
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
          <Editor />
        </QueryClientProvider>,
      ),
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(container.querySelector('[data-project="a"]')?.textContent).toBe('Nome anterior');
    expect(container.querySelector('[data-project="b"]')?.textContent).toBe('Outro projeto');
    await act(async () => {
      container.querySelector('button')!.click();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(container.querySelector('[data-project="a"]')?.textContent).toBe('Nome atualizado');
    expect(container.querySelector('[data-project="b"]')?.textContent).toBe('Outro projeto');
  } finally {
    await act(async () => root.unmount());
    cache.clear();
    browser.happyDOM.abort();
    container.remove();
  }
});
