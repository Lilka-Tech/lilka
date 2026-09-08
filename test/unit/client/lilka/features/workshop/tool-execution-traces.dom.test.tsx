import { expect, it, mock } from 'bun:test';
import { QueryClient, QueryClientProvider, useMutation, useQuery } from '@tanstack/react-query';
import { Window } from 'happy-dom';
import { act, useState } from 'react';

const cache = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false }, mutations: { retry: false } } });
const tool = { ref: 'qa-script', name: 'QA script', description: 'test', version: '1.0.0', status: 'ready', executor: { type: 'script', runtime: 'python' } };
let traces: any[] = [];
let fail = false;
mock.module('@/client/lilka/components/atoms/Button', () => ({ Button: ({ children, variant, ...props }: any) => <button {...props}>{children}</button> }));
mock.module('@/client/lilka/features/workshop/ResourceEditorShell', () => ({
  ResourceEditorShell: ({ children, onSectionChange }: any) => (
    <div>
      <button type="button" onClick={() => onSectionChange('test')}>
        Testar
      </button>
      <button type="button" onClick={() => onSectionChange('traces')}>
        Execuções
      </button>
      {children}
    </div>
  ),
}));
const unused = { useMutation: () => ({ mutate: () => {}, isPending: false }) };
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      customToolRouter: {
        traces: { invalidate: (input: any) => cache.invalidateQueries({ queryKey: ['traces', input.projectId, input.toolRef] }) },
        list: { invalidate: async () => {} },
      },
      toolRouter: { queryCapabilityCatalog: { invalidate: async () => {} } },
    }),
    customToolRouter: {
      list: { useQuery: () => ({ data: { tools: [tool] } }) },
      test: {
        useMutation: (options: any) =>
          useMutation({
            ...options,
            mutationFn: async () => {
              const trace = {
                id: String(traces.length),
                status: fail ? 'failed' : 'succeeded',
                source: 'workshop',
                executor: 'script',
                enforcement: 'degraded',
                durationMs: 10,
                createdAt: new Date().toISOString(),
                digest: 'sha256:fixture',
              };
              traces = [...traces, trace];
              if (fail) throw new Error('controlled failure');
              return { output: { ok: true }, trace };
            },
          }),
      },
      traces: { useQuery: (input: any) => useQuery({ queryKey: ['traces', input.projectId, input.toolRef], queryFn: async () => traces }) },
      revisions: { useQuery: () => ({ data: [] }) },
      secretStatus: { useQuery: () => ({ data: [] }) },
      saveTool: unused,
      setSecret: unused,
      removeSecret: unused,
      approve: unused,
      bindMcp: unused,
    },
  },
}));
it('refreshes the mounted trace query after successful and failed Workshop executions', async () => {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { ToolEditorShell } = await import('@/client/lilka/features/workshop/editors/tools/ToolEditorShell');
  function App() {
    const [section, setSection] = useState('test');
    return (
      <ToolEditorShell
        projectId="a"
        toolRef="qa-script"
        section={section}
        onSectionChange={setSection}
        toast={{ showError: () => {}, showSuccess: () => {} }}
      />
    );
  }
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
  const click = async (label: string) => {
    await act(async () => {
      const button = [...container.querySelectorAll('button')].find((b) => b.textContent === label);
      expect(button).toBeTruthy();
      button!.click();
    });
    await settle();
  };
  try {
    await act(async () =>
      root.render(
        <QueryClientProvider client={cache}>
          <App />
        </QueryClientProvider>,
      ),
    );
    await settle();
    await click('Executar com identidade de teste');
    await click('Execuções');
    expect(container.textContent).toContain('succeeded');
    expect(container.textContent).toContain('degraded');
    await click('Testar');
    fail = true;
    await click('Executar com identidade de teste');
    await click('Execuções');
    expect(container.textContent).toContain('failed');
  } finally {
    await act(async () => root.unmount());
    cache.clear();
    container.remove();
    window.happyDOM.abort();
  }
});
