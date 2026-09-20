import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

const save = mock();
// Registry catalog exposes the real backends. Local providers carry real registryIds.
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({ invalidate: mock(async () => {}) }),
    acpRouter: {
      queryRegistryBindings: {
        useQuery: () => ({
          data: [
            { registryId: 'opencode', providerId: 'prov-opencode', name: 'OpenCode' },
            { registryId: 'cursor', providerId: 'prov-cursor', name: 'Cursor' },
          ],
        }),
      },
      queryAcpProviders: {
        useQuery: () => ({
          data: [
            { id: 'prov-opencode', name: 'OpenCode', registryId: 'opencode' },
            { id: 'prov-cursor', name: 'Cursor', registryId: 'cursor' },
          ],
        }),
      },
      queryAcpRegistry: {
        useQuery: () => ({
          data: {
            agents: [
              { id: 'opencode', name: 'OpenCode' },
              { id: 'cursor', name: 'Cursor' },
            ],
          },
        }),
      },
      setRegistryBinding: { useMutation: () => ({ mutate: save, isPending: false }) },
    },
  },
}));

const { AcpRegistryBindingsManager } = await import('@/client/lilka/features/console/views/AcpView/AcpRegistryBindingsManager');

it('shows one select per registry ACP', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<AcpRegistryBindingsManager />));
    const text = container.textContent ?? '';
    // Real registry entries are shown.
    expect(text).toContain('OpenCode');
    expect(text).toContain('Cursor');
    // Exactly one select per registry entry (opencode, cursor).
    expect(container.querySelectorAll('select').length).toBe(2);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});
