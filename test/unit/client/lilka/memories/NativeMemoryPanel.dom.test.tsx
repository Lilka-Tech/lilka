import { expect, it, mock } from 'bun:test';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Window } from 'happy-dom';
import { act } from 'react';

const cache = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
const files = new Map<string, string>([['notes/architecture.md', '# Architecture\nInitial content']]);
const capturedWrites: Array<{ relativePath: string; content: string }> = [];
const capturedFolders: string[] = [];

const query = (name: string, read: (input?: any) => unknown) => ({
  useQuery: (input?: any, options?: any) => useQuery({ queryKey: [name, input ?? null], queryFn: async () => read(input), enabled: options?.enabled }),
});

const utils = {
  memoryRouter: {
    listMemoryDirectoryTree: { invalidate: () => cache.invalidateQueries({ queryKey: ['listMemoryDirectoryTree'] }) },
    readMemoryFile: { invalidate: () => cache.invalidateQueries({ queryKey: ['readMemoryFile'] }) },
  },
};

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => utils,
    memoryRouter: {
      listMemoryDirectoryTree: query('listMemoryDirectoryTree', () => ({
        root: '/repo/.agents/memories',
        entries: [
          {
            kind: 'directory',
            name: 'notes',
            relativePath: 'notes',
            children: [{ kind: 'file', name: 'architecture.md', relativePath: 'notes/architecture.md', sizeBytes: 32 }],
          },
        ],
      })),
      readMemoryFile: query('readMemoryFile', (input) => {
        const content = files.get(input?.relativePath);
        if (content === undefined) return null;
        return { relativePath: input.relativePath, content, sizeBytes: content.length, updatedAt: '2026-12-15T00:00:00.000Z' };
      }),
      writeMemoryFile: {
        useMutation: (options: any) => ({
          isPending: false,
          mutate: (variables: any) => {
            capturedWrites.push({ relativePath: variables.relativePath, content: variables.content });
            files.set(variables.relativePath, variables.content);
            options?.onSuccess?.({ relativePath: variables.relativePath, sizeBytes: variables.content.length, updatedAt: '2026-12-15T00:00:00.000Z' });
          },
        }),
      },
      createMemoryDirectory: {
        useMutation: (options: any) => ({
          isPending: false,
          mutate: (variables: any) => {
            capturedFolders.push(variables.relativePath);
            options?.onSuccess?.({ relativePath: variables.relativePath });
          },
        }),
      },
      deleteMemoryEntry: {
        useMutation: (options: any) => ({
          isPending: false,
          mutate: (variables: any) => {
            files.delete(variables.relativePath);
            options?.onSuccess?.({ deleted: true });
          },
        }),
      },
    },
  },
}));

it('renders only real .agents/memories folders and files without injection toggle or virtual Principal memory', async () => {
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
          <NativeMemoryPanel target={{ scopeType: MemoryStoreScopeType.PROJECT, projectId: '00000000-0000-4000-8000-000000000001' }} editable />
        </QueryClientProvider>,
      ),
    );
    await flush();

    // No injection checkbox, no virtual Principal memory
    expect(host.querySelector('input[type="checkbox"]')).toBeNull();
    expect(host.textContent).not.toContain('Principal memory');
    expect(host.textContent).toContain('notes');
    expect(host.textContent).toContain('architecture.md');

    const fileBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'architecture.md');
    expect(fileBtn).toBeDefined();
    await act(async () => fileBtn?.click());
    await flush();

    const editor = host.querySelector('textarea') as HTMLTextAreaElement;
    expect(editor).not.toBeNull();
    expect(editor.value).toBe('# Architecture\nInitial content');

    await act(async () => {
      Object.getOwnPropertyDescriptor(browser.HTMLTextAreaElement.prototype, 'value')?.set?.call(editor, '# Architecture\nUpdated');
      editor.dispatchEvent(new browser.Event('input', { bubbles: true }));
    });
    const saveBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Save'));
    await act(async () => saveBtn?.click());
    await flush();
    expect(capturedWrites).toEqual([{ relativePath: 'notes/architecture.md', content: '# Architecture\nUpdated' }]);
  } finally {
    await act(async () => root.unmount());
    await browser.happyDOM.close();
  }
});
