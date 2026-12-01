import { afterEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

const updates: any[] = [];
const mutation = {
  useMutation: () => ({
    isPending: false,
    mutate: () => {},
    mutateAsync: async (input: any) => {
      updates.push(input);
      return { id: input.id ?? 'created', envKeys: Object.keys(input.envData ?? {}) };
    },
  }),
};
mock.module('@/client/lilka/service', () => ({
  trpcClient: {},
  trpc: {
    useUtils: () => ({ acpRouter: { queryAcpProviders: { invalidate: async () => {} }, queryAcpRegistry: { invalidate: async () => {} } } }),
    acpRouter: {
      queryAcpRegistry: { useQuery: () => ({ data: { agents: [] } }) },
      createAcpProvider: mutation,
      updateAcpProvider: mutation,
      deleteAcpProvider: mutation,
      installFromRegistry: mutation,
      testAcpProvider: mutation,
      loginAcpProvider: mutation,
    },
  },
}));
const { AcpEditorPanel } = await import('@/client/lilka/features/console/views/AcpView/AcpEditorPanel');
let cleanup: () => Promise<void> = async () => {};
afterEach(async () => {
  await cleanup();
  updates.length = 0;
});
it('never prefills stored values and discards replacement/removal drafts without a write', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    HTMLTextAreaElement: browser.HTMLTextAreaElement,
    Event: browser.Event,
    MouseEvent: browser.MouseEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  const provider = { id: '00000000-0000-4000-8000-000000000501', name: 'QA', command: 'qa-acp', envKeys: ['API_KEY', 'OTHER'] };
  await act(async () => root.render(<AcpEditorPanel provider={provider} panelMode="detail" onCreated={() => {}} onDeleted={() => {}} />));
  expect(container.querySelector('textarea')!.value).toBe('');
  expect(container.textContent).toContain('API_KEY');
  const checks = [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
  expect(checks.every((input) => input.checked)).toBe(true);
  await act(async () => checks[0].click());
  const area = container.querySelector('textarea')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, 'API_KEY=candidate');
    area.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const discard = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Discard'))!;
  await act(async () => discard.click());
  expect(updates).toEqual([]);
  expect(area.value).toBe('');
  expect([...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].every((input) => input.checked)).toBe(true);
  await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  const save = [...container.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Save')!;
  expect(save).toBeDefined();
  await act(async () => save.click());
  expect(updates[0]).toMatchObject({ id: provider.id, envData: {}, preserveEnvKeys: ['OTHER'] });
});
