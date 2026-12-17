import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

const writes: unknown[] = [];
const mutation = {
  isPending: false,
  mutate: () => {},
  mutateAsync: async (input: unknown) => {
    writes.push(input);
    return { id: 'mcp-a' };
  },
};
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      mcpRouter: {
        queryMcps: { invalidate: async () => {} },
        queryMcpCatalog: { invalidate: async () => {} },
        queryMcpById: { invalidate: async () => {} },
        queryMcpExplorationPreview: { invalidate: async () => {} },
      },
    }),
    mcpRouter: {
      securityPolicyInfo: { useQuery: () => ({ data: { allowedStdioCommands: ['node'] } }) },
      queryMcpExplorationPreview: { useQuery: () => ({ data: undefined }) },
      createMcp: { useMutation: () => mutation },
      updateMcp: { useMutation: () => mutation },
      connectMcp: { useMutation: () => mutation },
      disconnectMcp: { useMutation: () => mutation },
      deleteMcp: { useMutation: () => mutation },
    },
  },
}));
it('editing a legacy remote MCP preserves HTTPS transport and URL rather than silently replacing it with stdio', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { McpEditorPanel } = await import('@/client/lilka/features/console/views/McpView/McpEditorPanel');
  const host = browser.document.createElement('div');
  browser.document.body.append(host);
  const root = createRoot(host as never);
  try {
    await act(async () =>
      root.render(
        <McpEditorPanel
          server={{
            id: 'mcp-a',
            name: 'Remote fixture',
            transport: 'sse',
            url: 'https://example.invalid/mcp',
            command: 'legacy-unused',
            args: ['unused'],
            envData: { MCP_UNUSED: 'synthetic' },
          }}
          isCreating={false}
          onCreated={() => {}}
          onDeleted={() => {}}
        />,
      ),
    );
    expect(host.querySelector('select')?.value).toBe('streamable-http');
    expect(host.textContent).toContain('Remote HTTPS URL');
    expect(host.textContent).not.toContain('Allowed executables:');
    const save = [...host.querySelectorAll('button')].find((button) => button.textContent === 'Save')!;
    await act(async () => save.click());
    expect(writes).toEqual([
      {
        id: 'mcp-a',
        name: 'Remote fixture',
        transport: 'streamable-http',
        url: 'https://example.invalid/mcp',
        command: undefined,
        args: undefined,
        envData: undefined,
      },
    ]);
    const select = host.querySelector('select')!;
    await act(async () => {
      select.value = 'stdio';
      select.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    expect(host.textContent).toContain('Allowed executables:');
    expect(host.textContent).not.toContain('Remote HTTPS URL');
  } finally {
    await act(async () => root.unmount());
    await browser.happyDOM.abort();
  }
});
