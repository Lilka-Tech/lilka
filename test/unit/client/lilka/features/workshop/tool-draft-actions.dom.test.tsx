import { expect, it, mock } from 'bun:test';
import { QueryClient, QueryClientProvider, useMutation, useQuery } from '@tanstack/react-query';
import { Window } from 'happy-dom';
import { act, useState } from 'react';

const cache = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false }, mutations: { retry: false } } });
let tool = {
  ref: 'qa-script',
  name: 'QA script',
  description: 'test',
  version: '1.0.0',
  status: 'needs-approval',
  executor: { type: 'script', runtime: 'python' },
};
let traces: any[] = [];
const fail = false;
mock.module('@/client/lilka/components/atoms/Button', () => ({ Button: ({ children, variant, ...props }: any) => <button {...props}>{children}</button> }));
mock.module('@/client/lilka/features/workshop/ResourceEditorShell', () => ({
  ResourceEditorShell: ({ children, headerActions, onSectionChange }: any) => (
    <div>
      <button type="button" onClick={() => onSectionChange('test')}>
        Test
      </button>
      <button type="button" onClick={() => onSectionChange('traces')}>
        Runs
      </button>
      {headerActions}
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
    localSecretRouter: {
      listUserProjectSecrets: { useQuery: () => ({ data: [] }) },
    },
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
it('requires saving draft changes before approval or execution and preserves the draft on status refresh', async () => {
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
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const render = async (section: string) =>
    act(async () =>
      root.render(
        <QueryClientProvider client={cache}>
          <ToolEditorShell
            projectId="a"
            toolRef="qa-script"
            section={section}
            onSectionChange={() => {}}
            toast={{ showError: () => {}, showSuccess: () => {} }}
          />
        </QueryClientProvider>,
      ),
    );
  const button = (name: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === name)!;
  try {
    await render('overview');
    await act(async () => button('Advanced JSON').click());
    const field = container.querySelector('textarea[aria-label="Tool JSON definition"]') as HTMLTextAreaElement;
    const draft = JSON.stringify({ ...JSON.parse(field.value), version: '1.0.1', description: 'Unsaved draft' });
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')!.set!.call(field, draft);
      field.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    expect(button('Approve capabilities').disabled).toBe(true);
    await render('test');
    expect(button('Run with test identity').disabled).toBe(true);
    tool = { ...tool, status: 'ready' };
    await render('overview');
    expect((container.querySelector('textarea[aria-label="Tool JSON definition"]') as HTMLTextAreaElement).value).toBe(draft);
    expect(container.textContent).toContain('Unsaved changes');
  } finally {
    await act(async () => root.unmount());
    cache.clear();
    container.remove();
    window.happyDOM.abort();
  }
});
