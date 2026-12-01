import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';

let cached = false;
let retries = 0;
const command = { id: 'command-a', name: 'Existing command', description: 'Preserved cached command' };
mock.module('react-router-dom', () => ({ useNavigate: () => () => {} }));
mock.module('@/client/lilka/features/projects/contexts/ActiveProjectContext', () => ({ useActiveProject: () => ({ scope: { projectId: 'project-a' } }) }));
const mutation = () => ({ mutate() {}, isPending: false, isError: false });
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({ commandRouter: { queryCommands: { invalidate() {} } } }),
    commandRouter: {
      queryCommands: {
        useQuery: () => {
          const [failed, setFailed] = useState(true);
          return {
            data: cached || !failed ? [command] : undefined,
            isLoading: false,
            isError: failed,
            error: failed ? new Error('Query unavailable') : null,
            refetch: async () => {
              retries++;
              setFailed(false);
            },
          };
        },
      },
      createCommand: { useMutation: mutation },
      updateCommand: { useMutation: mutation },
      deleteCommand: { useMutation: mutation },
    },
  },
}));

for (const withCache of [false, true]) {
  it(`distinguishes failed queries from empty results and retries with cache=${withCache}`, async () => {
    cached = withCache;
    retries = 0;
    const browser = new Window();
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      HTMLElement: browser.HTMLElement,
      Node: browser.Node,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    const { HarnessCommandsContent } = await import('@/client/lilka/features/projects/harness/sections/HarnessCommandsContent');
    const container = document.createElement('div');
    const root = createRoot(container);
    try {
      await act(async () => root.render(<HarnessCommandsContent />));
      expect(container.textContent).toContain('Query unavailable');
      expect(container.textContent).not.toContain('No commands in this project');
      if (withCache) expect(container.textContent).toContain(command.name);
      const retry = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Try again');
      expect(retry).toBeDefined();
      await act(async () => retry!.click());
      expect(retries).toBe(1);
      expect(container.textContent).toContain(command.name);
      expect(container.textContent).not.toContain('Query unavailable');
    } finally {
      await act(async () => root.unmount());
      browser.happyDOM.abort();
    }
  });
}
