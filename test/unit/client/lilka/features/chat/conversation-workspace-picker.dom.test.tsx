import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { WorkspaceSelection } from '@/server/lilka/worktrees/domain/workspace-selection';

let existing: WorkspaceSelection | null = null;
const checkout = {
  repositoryPath: '/local-b/repo',
  repositoryRelativePath: '.',
  worktreePath: '/local-b/repo',
  branch: 'main',
  detached: false,
  managed: false,
};
const isolated = { ...checkout, worktreePath: '/local-b/worktree', branch: 'review', managed: true };
let repositories = [{ repositoryPath: checkout.repositoryPath, repositoryRelativePath: '.', branches: ['main', 'review'], worktrees: [checkout, isolated] }];
const mutations: Array<{ kind: string; id: string; selection: WorkspaceSelection }> = [];
let mutationError: Error | null = null;
const setData = mock(() => undefined);
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      worktreeRouter: { getOwnerWorkspace: { setData } },
      conversationRouter: { queryConversationById: { invalidate: async () => undefined } },
    }),
    worktreeRouter: {
      getOwnerWorkspace: { useQuery: () => ({ data: existing, error: null }) },
      listProjectWorktrees: { useQuery: () => ({ data: { repositories }, error: null }) },
      setOwnerWorkspace: {
        useMutation: (options: { onSuccess: (selection: WorkspaceSelection) => void }) => ({
          isPending: false,
          error: mutationError,
          mutate: (input: { kind: string; id: string; selection: WorkspaceSelection }) => {
            mutations.push(input);
            if (!mutationError) options.onSuccess(input.selection);
          },
        }),
      },
    },
  },
}));
const { ConversationWorkspacePicker } = await import('@/client/lilka/features/chat/components/ConversationWorkspacePicker/ConversationWorkspacePicker');

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    HTMLSelectElement: browser.HTMLSelectElement,
    Node: browser.Node,
    Event: browser.Event,
    navigator: browser.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  existing = null;
  mutationError = null;
  mutations.length = 0;
  repositories = [{ repositoryPath: checkout.repositoryPath, repositoryRelativePath: '.', branches: ['main', 'review'], worktrees: [checkout, isolated] }];
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('conversation local workspace binding', () => {
  it('requires explicit local checkout selection and assigns only that installation through the real owner API contract', async () => {
    const ready = mock((_value: boolean) => undefined);
    await act(async () => root.render(<ConversationWorkspacePicker conversationId="shared-conversation" projectId="local-project-b" onReadyChange={ready} />));
    expect(ready).toHaveBeenLastCalledWith(false);
    expect(mutations).toHaveLength(0);
    expect(container.querySelector('button')?.disabled).toBe(true);
    const select = container.querySelector('select');
    await act(async () => {
      if (select) {
        select.value = isolated.worktreePath;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    expect(container.querySelector('button')?.disabled).toBe(false);
    await act(async () => container.querySelector<HTMLButtonElement>('button')?.click());
    expect(mutations).toEqual([{ kind: 'conversation', id: 'shared-conversation', selection: { version: 1, members: [isolated] } }]);
    expect(ready).toHaveBeenLastCalledWith(true);
    expect(container.querySelector('section')).toBeNull();
  });

  it('keeps an existing local assignment and plain-folder conversations usable without inventing a checkout', async () => {
    const ready = mock((_value: boolean) => undefined);
    existing = { version: 1, members: [checkout] };
    await act(async () => root.render(<ConversationWorkspacePicker conversationId="existing" projectId="project-b" onReadyChange={ready} />));
    expect(ready).toHaveBeenLastCalledWith(true);
    expect(mutations).toHaveLength(0);
    existing = null;
    repositories = [];
    await act(async () => root.render(<ConversationWorkspacePicker key="plain" conversationId="plain" projectId="project-b" onReadyChange={ready} />));
    expect(ready).toHaveBeenLastCalledWith(true);
    expect(mutations).toHaveLength(0);
  });

  it('keeps execution blocked and shows the error when assigning the chosen checkout fails', async () => {
    const ready = mock((_value: boolean) => undefined);
    mutationError = new Error('Checkout was removed');
    await act(async () => root.render(<ConversationWorkspacePicker conversationId="failed" projectId="project-b" onReadyChange={ready} />));
    const select = container.querySelector('select');
    await act(async () => {
      if (select) {
        select.value = checkout.worktreePath;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    await act(async () => container.querySelector<HTMLButtonElement>('button')?.click());
    expect(ready).toHaveBeenLastCalledWith(false);
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('Checkout was removed');
  });
});
