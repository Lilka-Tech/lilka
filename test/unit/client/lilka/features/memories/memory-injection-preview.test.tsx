import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

let retries = 0;
const warning = { scopeType: 'user', scopeId: 'fixture', reason: 'Store read unavailable', recovery: 'memory-settings' };
mock.module('@/client/lilka/service', () => ({
  trpc: {
    userSettingsRouter: { queryUserSettings: { useQuery: () => ({ data: { id: 'fixture' } }) } },
    memoryRouter: {
      buildMemoryContext: {
        useQuery: () => ({
          data: { context: '', warnings: [warning] },
          isLoading: false,
          isError: false,
          refetch: async () => {
            retries++;
          },
        }),
      },
    },
  },
}));
it('shows warning-only context as degraded and provides retry without claiming no memories exist', async () => {
  const w = new Window();
  Object.assign(globalThis, { window: w, document: w.document, navigator: w.navigator, HTMLElement: w.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const { MemoryInjectionPreview } = await import('@/client/lilka/features/memories/components/MemoryInjectionPreview');
  const { t } = await import('@/client/lilka/i18n');
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<MemoryInjectionPreview />));
    await act(async () => (host.querySelector('button') as HTMLButtonElement).click());
    expect(host.textContent).toContain(warning.reason);
    expect(host.textContent).not.toContain(t('memories.no.active.memory.to.inject.into.this.context.b92411'));
    expect(host.querySelector('pre')).toBeNull();
    await act(async () => (host.querySelectorAll('button')[1] as HTMLButtonElement).click());
    expect(retries).toBe(1);
  } finally {
    await act(async () => root.unmount());
    await w.happyDOM.abort();
  }
});
