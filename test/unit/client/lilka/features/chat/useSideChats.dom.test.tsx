import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, StrictMode, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';

const childrenByParent = new Map<string, any[]>();
const detailById = new Map<string, any>();
const loadingParents = new Set<string>();
const creations: Array<{ parentId: string; resolve: (value: any) => void; reject: (cause: Error) => void }> = [];
const cacheUtils = {
  conversationRouter: {
    querySideChildren: {
      setData: ({ parentConversationId }: any, update: any) => childrenByParent.set(parentConversationId, update(childrenByParent.get(parentConversationId))),
      invalidate: async () => {},
    },
    queryConversationById: { setData: ({ id }: any, data: any) => detailById.set(id, data) },
  },
};
mock.module('@/client/lilka/service', () => ({
  trpcClient: {
    messageRouter: {
      queryActiveConversationGenerations: { query: async () => ({ conversationIds: [] as string[] }) },
    },
    conversationRouter: {
      queryConversationById: { query: async ({ id }: any) => detailById.get(id) ?? { messages: [] } },
    },
  },
  trpc: {
    useUtils: () => cacheUtils,
    conversationRouter: {
      queryConversationById: { useQuery: ({ id }: any) => ({ data: detailById.get(id), error: null, refetch: async () => {} }) },
      querySideChildren: {
        useQuery: ({ parentConversationId }: any) => ({
          data: childrenByParent.get(parentConversationId),
          isLoading: loadingParents.has(parentConversationId),
          error: null,
        }),
      },
      createSideChat: {
        useMutation: () => {
          const [isPending, setPending] = useState(false);
          return {
            isPending,
            mutateAsync: async ({ parentConversationId }: any) => {
              setPending(true);
              try {
                return await new Promise((resolve, reject) => creations.push({ parentId: parentConversationId, resolve, reject }));
              } finally {
                setPending(false);
              }
            },
          };
        },
      },
    },
  },
}));
mock.module('@/client/lilka/features/projects/sync/ProjectSyncOrchestrator', () => ({ projectSyncOrchestrator: { markDirtyAndSchedule: () => {} } }));
mock.module('@/client/lilka/features/chat/components/SideChatsDrawer/SubagentPane', () => ({
  SubagentPane: ({ conversation }: any) => <textarea aria-label={conversation.id} />,
  SubagentPaneLoading: () => <span role="status">Loading child</span>,
}));
mock.module('@/client/lilka/features/projects/views/WorkPanelTabBarPortal', () => ({
  WorkPanelTabBarPortal: ({ children }: any) => <div role="tablist">{children}</div>,
  useWorkPanelTabBarDock: () => ({ docked: false }),
}));
const { useSideChats } = await import('@/client/lilka/features/chat/hooks/useSideChats');
const { SubagentsPanel } = await import('@/client/lilka/features/projects/views/SubagentsPanel');
const { requestNewSideChat, getActiveParentConversationId } = await import('@/client/lilka/features/chat/sideChatTargets');
let latest: ReturnType<typeof useSideChats>;
let root: Root;
let container: HTMLElement;
function Harness({ parentId }: { parentId: string }) {
  latest = useSideChats(parentId);
  return (
    <output>
      {JSON.stringify({
        ids: latest.openTabIds,
        active: latest.activeTabId,
        loading: latest.isLoading,
        creating: latest.isCreating,
        error: latest.error?.message,
      })}
    </output>
  );
}
beforeEach(() => {
  const browser = new Window();
  for (const [key, value] of Object.entries({
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    sessionStorage: browser.sessionStorage,
    HTMLElement: browser.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  childrenByParent.clear();
  detailById.clear();
  loadingParents.clear();
  creations.length = 0;
  childrenByParent.set('parent-a', []);
  childrenByParent.set('parent-b', []);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
const child = (id: string, parentConversationId: string) => ({ id, parentConversationId, title: id, messages: [], targetId: null });

describe('side chat opening and parent isolation', () => {
  it('never creates a child when opening an empty or loading panel or navigating between parents', async () => {
    const render = async (parentId: string, visible = true) =>
      act(async () =>
        root.render(
          <StrictMode>
            <SubagentsPanel parentConversationId={parentId} parentAgentId="agent-a" visible={visible} />
          </StrictMode>,
        ),
      );
    await render('parent-a');
    expect(creations).toHaveLength(0);
    expect(container.querySelector('textarea')).toBeNull();
    expect([...container.querySelectorAll('button')].some((button) => button.textContent === 'New subagent')).toBe(true);
    loadingParents.add('parent-b');
    await render('parent-b');
    expect(creations).toHaveLength(0);
    expect(container.querySelector('[role="status"]')).not.toBeNull();
    loadingParents.delete('parent-b');
    await render('parent-b');
    await render('parent-a', false);
    await render('parent-a');
    expect(creations).toHaveLength(0);
  });

  it('creates exactly one child only after an explicit empty-panel action and exposes creation progress', async () => {
    await act(async () =>
      root.render(
        <StrictMode>
          <SubagentsPanel parentConversationId="parent-a" parentAgentId="agent-a" visible />
        </StrictMode>,
      ),
    );
    expect(creations).toHaveLength(0);
    const create = [...container.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent === 'New subagent');
    expect(create).toBeDefined();
    await act(async () => create!.click());
    expect(creations).toHaveLength(1);
    expect(creations[0].parentId).toBe('parent-a');
    expect(container.querySelector('[role="status"]')).not.toBeNull();
    await act(async () => creations[0].resolve(child('explicit-child', 'parent-a')));
    expect(container.querySelector('textarea')?.getAttribute('aria-label')).toBe('explicit-child');
    expect(creations).toHaveLength(1);
  });

  it('routes creation to the visible panel when another mounted panel is hidden', async () => {
    childrenByParent.set('parent-a', [child('restored-a', 'parent-a')]);
    sessionStorage.setItem('lilka:chat:sideChatTabs', JSON.stringify({ 'parent-a': ['restored-a'] }));
    detailById.set('restored-a', child('restored-a', 'parent-a'));
    await act(async () =>
      root.render(
        <>
          <SubagentsPanel parentConversationId="parent-a" visible />
          <SubagentsPanel parentConversationId="parent-b" visible={false} />
        </>,
      ),
    );
    expect(getActiveParentConversationId()).toBe('parent-a');
    expect(creations).toHaveLength(0);
    let request!: Promise<string | null>;
    await act(async () => {
      request = requestNewSideChat('parent-a');
      await Promise.resolve();
    });
    expect(creations).toHaveLength(1);
    expect(creations[0].parentId).toBe('parent-a');
    await act(async () => {
      creations[0].resolve(child('visible-child', 'parent-a'));
      await request;
    });
    expect(await request).toBe('visible-child');
    expect(getActiveParentConversationId()).toBe('parent-a');
  });

  it('deduplicates delayed creation and primes the child before its detail/history fetch', async () => {
    await act(async () => root.render(<Harness parentId="parent-a" />));
    let first!: Promise<string | null>;
    let second!: Promise<string | null>;
    await act(async () => {
      first = latest.createSideChat();
      second = latest.createSideChat();
    });
    expect(first).toBe(second);
    expect(creations).toHaveLength(1);
    expect(latest.isCreating).toBe(true);
    await act(async () => {
      creations[0].resolve(child('child-a', 'parent-a'));
      await first;
    });
    expect(latest.openTabIds).toEqual(['child-a']);
    expect(latest.activeTabId).toBe('child-a');
    expect(detailById.get('child-a').messages).toEqual([]);
    expect(latest.isCreating).toBe(false);
  });

  it('never carries tabs or a late creation response from parent A into parent B', async () => {
    childrenByParent.set('parent-a', [child('old-a', 'parent-a')]);
    sessionStorage.setItem('lilka:chat:sideChatTabs', JSON.stringify({ 'parent-a': ['old-a'] }));
    await act(async () => root.render(<Harness parentId="parent-a" />));
    expect(latest.openTabIds).toEqual(['old-a']);
    let request!: Promise<string | null>;
    await act(async () => {
      request = latest.createSideChat();
    });
    loadingParents.add('parent-b');
    await act(async () => root.render(<Harness parentId="parent-b" />));
    expect(latest.openTabIds).toEqual([]);
    expect(latest.isLoading).toBe(true);
    await act(async () => {
      creations[0].resolve(child('late-a', 'parent-a'));
      await request;
    });
    expect(latest.openTabIds).toEqual([]);
    expect(latest.activeTabId).toBeNull();
    expect(JSON.parse(sessionStorage.getItem('lilka:chat:sideChatTabs')!)['parent-a']).toContain('late-a');
    loadingParents.delete('parent-b');
    await act(async () => root.render(<Harness parentId="parent-b" />));
    expect(latest.isLoading).toBe(false);
    expect(latest.openTabIds).toEqual([]);
  });

  it('exposes a creation error and allows an explicit retry without leaving pending state', async () => {
    await act(async () => root.render(<Harness parentId="parent-a" />));
    let request!: Promise<string | null>;
    await act(async () => {
      request = latest.createSideChat();
    });
    await act(async () => {
      creations[0].reject(new Error('local service unavailable'));
      await request.catch(() => {});
    });
    expect(latest.error?.message).toBe('local service unavailable');
    expect(latest.isCreating).toBe(false);
    await act(async () => {
      request = latest.createSideChat();
    });
    expect(latest.error).toBeNull();
    await act(async () => {
      creations[1].resolve(child('retry-child', 'parent-a'));
      await request;
    });
    expect(latest.openTabIds).toEqual(['retry-child']);
  });
});
