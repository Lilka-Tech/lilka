import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

const server = { id: 'mcp-1', name: 'Single MCP', transport: 'stdio', command: 'node', toolCount: 13 };
let detailsReady = false;
const detailReads: boolean[] = [];
const query = (data: unknown) => ({ data, isLoading: !data, isError: false });
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({ mcpRouter: { queryMcpCatalog: { setData() {} }, queryMcpById: { invalidate: async () => {} } } }),
    mcpRouter: {
      queryMcpCatalog: { useQuery: () => query([server]) },
      subscribeMcpCatalog: { useSubscription() {} },
      queryMcpById: {
        useQuery: (_input: unknown, options: { enabled: boolean }) => {
          detailReads.push(options.enabled);
          return query(options.enabled && detailsReady ? { ...server, tools: [] } : undefined);
        },
      },
    },
  },
}));
mock.module('@/client/lilka/components/shells/ContentShell', () => ({
  ContentShell: ({ children, headerActions }: any) => (
    <div>
      {headerActions}
      {children}
    </div>
  ),
}));
mock.module('@/client/lilka/features/console/views/McpView/McpEditorPanel', () => ({
  McpEditorPanel: ({ server }: any) => <div>Editor for {server.name}</div>,
}));

it('shows inventory immediately and requests editor details only after selecting the MCP', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { McpLayout } = await import('@/client/lilka/features/console/views/McpView/McpLayout');
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<McpLayout />));
    expect(container.textContent).toContain('Single MCP');
    expect(container.textContent).toContain('13 tools');
    expect(detailReads.every((enabled) => !enabled)).toBe(true);
    expect(container.textContent).not.toContain('Editor for');
    await act(async () => (container.querySelector('[aria-label="Single MCP"]') as HTMLButtonElement).click());
    expect(detailReads.at(-1)).toBe(true);
    expect(container.textContent).not.toContain('Editor for');
    detailsReady = true;
    await act(async () => root.render(<McpLayout />));
    expect(container.textContent).toContain('Editor for Single MCP');
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});
