import { expect, it, mock } from 'bun:test';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Window } from 'happy-dom';
import { act } from 'react';

const cache = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
let account = 'account-a';
let configurationPending = true;
let injectionEnabled = true;
const rows = new Map([
  ['account-a', { id: 'a', path: 'memory.md', body: 'Private A body', title: 'Principal A', revision: 3 }],
  ['account-b', { id: 'b', path: 'memory.md', body: 'Private B body', title: 'Principal B', revision: 7 }],
]);
const query = (name: string, read: (input?: any) => unknown) => ({
  useQuery: (input?: any) => useQuery({ queryKey: [name, input ?? null], queryFn: async () => read(input) }),
});
const pendingWrites: Array<() => void> = [];
const capturedWrites: Array<{ expectedPrincipal?: string }> = [];
const delayedWrite = {
  useMutation: (options: any) => ({
    isPending: false,
    mutate: (variables: any) => {
      capturedWrites.push(variables);
      const context = options.onMutate?.(variables);
      pendingWrites.push(() => options.onSuccess?.({}, variables, context));
    },
  }),
};
const noMutation = { useMutation: () => ({ mutate: () => {}, isPending: false }) };
const utils = {
  memoryRouter: Object.fromEntries(
    ['listMemories', 'readMemory', 'searchMemories', 'memorySyncStatus', 'queryPrincipalInjection', 'previewMemoryMigration'].map((name) => [
      name,
      { invalidate: () => cache.invalidateQueries({ queryKey: [name] }) },
    ]),
  ),
};
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => utils,
    userSettingsRouter: { queryUserSettings: query('settings', () => ({ id: 'offline', activeAccountId: account, activeAccountName: account })) },
    memoryRouter: {
      buildMemoryContext: query('context', (input) => ({ context: `private-context:${input?.expectedPrincipal}` })),
      listMemories: query('listMemories', () => ({ records: [rows.get(account)], total: 1 })),
      readMemory: query('readMemory', () => rows.get(account)),
      searchMemories: query('searchMemories', () => ({ records: [], total: 0 })),
      previewMemoryMigration: query('previewMemoryMigration', () => ({ files: [], conflicts: 0 })),
      memorySyncStatus: query('memorySyncStatus', () => ({ root: `/memory/${account}`, enabled: true, pending: 0, errors: [], conflicts: [] })),
      queryPrincipalInjection: query('queryPrincipalInjection', () => ({
        enabled: injectionEnabled,
        configurationConflict: { pending: configurationPending, disabledAgents: [{ id: 'old-agent', name: 'Agent with prior optout' }] },
      })),
      writeMemory: delayedWrite,
      deleteMemory: noMutation,
      moveMemory: noMutation,
      syncMemories: noMutation,
      resolveMemoryConflict: noMutation,
      resolveMemoryMigration: noMutation,
      updatePrincipalInjection: {
        useMutation: (options: any) => ({
          isPending: false,
          mutate: (variables: any) => {
            injectionEnabled = variables.enabled;
            configurationPending = false;
            options.onSuccess?.();
          },
        }),
      },
    },
  },
}));

it('hydrates the principal after initial identity refresh and replaces cached private content after an account switch', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { NativeMemoryPanel } = await import('@/client/lilka/features/memories/components/NativeMemoryPanel');
  const { MemoryStoreScopeType } = await import('@/server/lilka/memories/domain/memory-runtime.types');
  const host = browser.document.createElement('div');
  browser.document.body.append(host);
  const root = createRoot(host as unknown as HTMLElement);
  const flush = async () => {
    for (let i = 0; i < 4; i++)
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
  };
  try {
    await act(async () =>
      root.render(
        <QueryClientProvider client={cache}>
          <NativeMemoryPanel target={{ scopeType: MemoryStoreScopeType.USER, projectId: null }} editable />
        </QueryClientProvider>,
      ),
    );
    await flush();
    expect(host.querySelector('textarea')?.value).toBe('Private A body');
    expect(host.textContent).toContain('Agent with prior optout');
    const disable = [...host.querySelectorAll('button')].find((button) => button.textContent?.includes('Keep injection disabled'));
    await act(async () => {
      disable?.click();
    });
    await flush();
    expect(host.textContent).not.toContain('Agent with prior optout');
    expect(host.querySelector('input[type=checkbox]')?.checked).toBe(false);
    const editor = host.querySelector('textarea');
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(browser.HTMLTextAreaElement.prototype, 'value')?.set;
      set?.call(editor, 'Unsaved local draft');
      editor?.dispatchEvent(new browser.Event('input', { bubbles: true }));
    });
    rows.set('account-a', { id: 'a', path: 'memory.md', body: 'External edit', title: 'Principal A', revision: 4 });
    await act(async () => {
      await cache.invalidateQueries({ queryKey: ['readMemory'] });
    });
    await flush();
    expect(host.querySelector('textarea')?.value).toBe('Unsaved local draft');
    const save = [...host.querySelectorAll('button')].find((button) => button.textContent?.includes('Save memory'));
    await act(async () => {
      save?.click();
      save?.click();
    });
    expect(capturedWrites[0]?.expectedPrincipal).toBe('account-a');
    account = 'account-b';
    await act(async () => {
      await cache.invalidateQueries({ queryKey: ['settings'] });
    });
    await flush();
    expect(host.querySelector('textarea')?.value).toBe('Private B body');
    expect(host.textContent).toContain('/memory/account-b');
    expect(host.textContent).not.toContain('Private A body');
    const edit = async (value: string) => {
      await act(async () => {
        Object.getOwnPropertyDescriptor(browser.HTMLTextAreaElement.prototype, 'value')?.set?.call(host.querySelector('textarea'), value);
        host.querySelector('textarea')?.dispatchEvent(new browser.Event('input', { bubbles: true }));
      });
    };
    await edit('Unsaved B draft');
    await act(async () => {
      pendingWrites.shift()?.();
    });
    await flush();
    expect(host.querySelector('textarea')?.value).toBe('Unsaved B draft');
    account = 'account-a';
    await act(async () => {
      await cache.invalidateQueries({ queryKey: ['settings'] });
    });
    await flush();
    await edit('New A draft after switching back');
    await act(async () => {
      pendingWrites.shift()?.();
    });
    await flush();
    expect(host.querySelector('textarea')?.value).toBe('New A draft after switching back');
  } finally {
    await act(async () => root.unmount());
    cache.clear();
    await browser.happyDOM.close();
  }
});

it('partitions an expanded principal preview by the current private identity', async () => {
  account = 'account-a';
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { MemoryInjectionPreview } = await import('@/client/lilka/features/memories/components/MemoryInjectionPreview');
  const host = browser.document.createElement('div');
  browser.document.body.append(host);
  const root = createRoot(host as unknown as HTMLElement);
  const flush = async () => {
    for (let i = 0; i < 4; i++)
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
  };
  try {
    await act(async () =>
      root.render(
        <QueryClientProvider client={cache}>
          <MemoryInjectionPreview />
        </QueryClientProvider>,
      ),
    );
    await flush();
    await act(async () => host.querySelector('button')?.click());
    await flush();
    expect(host.textContent).toContain('private-context:account-a');
    account = 'account-b';
    await act(async () => {
      await cache.invalidateQueries({ queryKey: ['settings'] });
    });
    await flush();
    expect(host.textContent).toContain('private-context:account-b');
    expect(host.textContent).not.toContain('private-context:account-a');
  } finally {
    await act(async () => root.unmount());
    cache.clear();
    await browser.happyDOM.close();
  }
});
