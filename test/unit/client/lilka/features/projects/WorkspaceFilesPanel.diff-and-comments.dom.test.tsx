import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { highlightDiffLines } from '@/client/lilka/features/chat/components/ChangesPanel/diffSyntaxHighlight';

const changesFixture = [
  {
    repositoryId: '/repo',
    repositoryRelativePath: '.',
    path: 'src/example.ts',
    status: 'modified' as const,
    changeArea: 'unstaged' as const,
    hunks: [
      {
        oldStart: 10,
        oldCount: 1,
        newStart: 10,
        newCount: 1,
        lines: [{ type: '+' as const, content: 'const answer = 42', newLineNumber: 10 }],
      },
    ],
  },
];

let routeParams = new URLSearchParams('conversation=parent-conv-1');
const setRouteParams = mock((next: URLSearchParams) => {
  routeParams = next;
});
const queryInputs: Array<{ repositoryPath?: string; comparison?: { baseBranch: string; headBranch: string; mode?: string; includeWorkingTree?: boolean } }> =
  [];
const watcherSubscriptions: Array<{ path: string; recursive: boolean }> = [];
const createdSideChats: string[] = [];

class SyntaxWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  postMessage({ id, lines, filePath }: { id: number; lines: Parameters<typeof highlightDiffLines>[0]; filePath: string }) {
    queueMicrotask(() => this.onmessage?.({ data: { id, tokens: highlightDiffLines(lines, filePath) } }));
  }
  terminate() {}
}

mock.module('@/client/lilka/features/chat/components/ChangesPanel/diffSyntaxHighlight.worker?worker', () => ({ default: SyntaxWorker }));
mock.module('@/client/lilka/features/code/hooks/useMonacoEditor', () => ({ useMonacoEditor: () => ({}) }));
mock.module('react-router-dom', () => ({
  useSearchParams: () => [routeParams, setRouteParams],
  useLocation: () => ({ pathname: '/projects/p1/work', search: `?${routeParams.toString()}` }),
  useNavigate: () => () => {},
}));

const codeEditorAreaMock = () => ({
  CodeEditorArea: ({ auxiliaryActive, auxiliaryContent }: { auxiliaryActive?: boolean; auxiliaryContent?: ReactNode }) => (
    <div data-editor-area>{auxiliaryActive ? <div data-auxiliary-slot>{auxiliaryContent}</div> : <div>editor</div>}</div>
  ),
  EXPLORER_TAB_KEY: 'explorer',
});
mock.module('@/client/lilka/features/code/components/organisms/CodeEditorArea', codeEditorAreaMock);
mock.module('@/client/lilka/features/code/components/organisms/CodeEditorArea/CodeEditorArea.js', codeEditorAreaMock);
mock.module('@/client/lilka/features/code/contexts/ProjectContext', () => ({
  ProjectProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useProject: () => ({ projectRoot: '/worktrees/feat-wave5', projectRootStatus: 'ready', workspaceBoundaryRoot: '/repo', projectId: 'p1' }),
}));
mock.module('@/client/lilka/features/code/contexts/EditorContext', () => ({
  EditorProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useEditor: () => ({ openFile: () => {}, openTerminal: () => {}, setActiveTab: () => {}, openScratchDocument: () => {} }),
  isFileTab: () => false,
  isTerminalTab: () => false,
  tabKey: () => '',
}));
mock.module('@/client/lilka/features/code/components/TerminalSessionLifetimeOwner', () => ({ EditorTerminalSessionLifetimeOwner: () => null }));
mock.module('@/client/lilka/features/code/components/organisms/CodeExplorer', () => ({ CodeExplorer: () => <div>explorer</div> }));
mock.module('@/client/lilka/features/code/components/molecules/CodeExplorerToolbar', () => ({ CodeExplorerToolbarControls: () => <div>tools</div> }));
mock.module('@/client/lilka/features/code/utils/resolveTerminalWorktreePath', () => ({
  resolveCodeExplorerRoot: () => '/worktrees/feat-wave5',
  resolveTerminalWorktreePath: () => '/worktrees/feat-wave5',
  resolveProjectFolderPath: () => '/repo',
}));
mock.module('@/client/lilka/features/projects/hooks/useWorkCtrlTShortcut', () => ({
  resolveWorkSurfaceFromFocus: () => 'files',
  useWorkCtrlTShortcut: () => {},
}));
mock.module('@/client/lilka/features/projects/views/AgencyTasksPanel', () => ({ AgencyTasksPanel: () => <div>tasks</div> }));
mock.module('@/client/lilka/features/projects/views/browser/useWorkBrowserAgentActivity', () => ({ useWorkBrowserAgentActivity: () => {} }));
mock.module('@/client/lilka/features/projects/views/browser/WorkBrowserPanel', () => ({ WorkBrowserPanel: () => <div>browser</div> }));
mock.module('@/client/lilka/features/projects/views/ReviewTerminalPanel', () => ({ ReviewTerminalPanel: () => <div>terminal</div> }));
mock.module('@/client/lilka/features/projects/views/workAuxiliaryNavigation', () => ({ useWorkAuxiliaryNavigation: () => {} }));
mock.module('@/client/lilka/features/projects/sync/ProjectSyncOrchestrator', () => ({ projectSyncOrchestrator: { markDirtyAndSchedule: () => {} } }));
mock.module('@/client/lilka/features/chat/components/SideChatsDrawer/SubagentPane', () => ({
  SubagentPane: ({ conversation }: { conversation: { id: string } }) => <div data-subagent-pane={conversation.id} />,
  SubagentPaneLoading: () => <span role="status">Loading</span>,
}));

const sideChildren = [{ id: 'side-1', parentConversationId: 'parent-conv-1', title: 'Side Review', messages: [], targetId: null }];
const detailById = new Map<string, unknown>([['side-1', sideChildren[0]]]);

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      conversationRouter: {
        querySideChildren: {
          setData: () => {},
          invalidate: async () => {},
        },
        queryConversationById: {
          setData: ({ id }: { id: string }, data: unknown) => detailById.set(id, data),
        },
      },
    }),
    conversationRouter: {
      queryConversationById: { useQuery: ({ id }: { id: string }) => ({ data: detailById.get(id), isLoading: false, error: null, refetch: async () => {} }) },
      querySideChildren: {
        useQuery: ({ parentConversationId }: { parentConversationId: string }) => ({
          data: parentConversationId === 'parent-conv-1' ? sideChildren : [],
          isLoading: false,
          error: null,
        }),
      },
      createSideChat: {
        useMutation: () => ({
          isPending: false,
          mutateAsync: async ({ parentConversationId }: { parentConversationId: string }) => {
            const created = { id: `side-new-${createdSideChats.length + 1}`, parentConversationId, title: 'New Side', messages: [], targetId: null };
            createdSideChats.push(created.id);
            detailById.set(created.id, created);
            return created;
          },
        }),
      },
    },
    worktreeRouter: {
      listProjectWorktrees: {
        useQuery: () => ({
          data: {
            repositories: [
              {
                repositoryPath: '/repo',
                repositoryRelativePath: '.',
                branches: ['main', 'develop', 'feat/wave5', 'lilka/internal-branch'],
                worktrees: [
                  {
                    repositoryPath: '/repo',
                    repositoryRelativePath: '.',
                    worktreePath: '/repo',
                    branch: 'main',
                    detached: false,
                    managed: false,
                    isMain: true,
                    assignedTo: [],
                  },
                  {
                    repositoryPath: '/repo',
                    repositoryRelativePath: '.',
                    worktreePath: '/worktrees/feat-wave5',
                    branch: 'feat/wave5',
                    baseBranch: 'main',
                    detached: false,
                    managed: true,
                    isMain: false,
                    assignedTo: [],
                  },
                ],
              },
            ],
            selection: {
              version: 1,
              members: [
                {
                  repositoryPath: '/repo',
                  repositoryRelativePath: '.',
                  worktreePath: '/worktrees/feat-wave5',
                  branch: 'feat/wave5',
                  baseBranch: 'main',
                  detached: false,
                  managed: true,
                },
              ],
            },
          },
          refetch: async () => {},
        }),
      },
      queryWorkspaceChanges: {
        useQuery: (input: {
          repositoryPath?: string;
          comparison?: { baseBranch: string; headBranch: string; mode?: string; includeWorkingTree?: boolean };
        }) => {
          queryInputs.push({ repositoryPath: input.repositoryPath, comparison: input.comparison });
          return { data: { changes: changesFixture }, isLoading: false, error: null, refetch: async () => {} };
        },
      },
    },
    filesystemWatcherRouter: {
      subscribeFolderChanges: {
        useSubscription: (input: { path: string; recursive: boolean }, options?: { enabled?: boolean }) => {
          if (options?.enabled !== false) watcherSubscriptions.push({ path: input.path, recursive: input.recursive });
        },
      },
    },
  },
  trpcClient: {
    messageRouter: { queryActiveConversationGenerations: { query: async () => ({ conversationIds: [] }) } },
    conversationRouter: { queryConversationById: { query: async () => ({ messages: [] }) } },
  },
}));

function contentPoint(row: HTMLElement | null, offset: number): [Node, number] {
  const content = row?.querySelector('[data-selection-line]');
  if (!content) throw new Error('Missing diff content');
  const walker = document.createTreeWalker(content, 4);
  let remaining = offset;
  let node = walker.nextNode();
  while (node) {
    const length = node.textContent?.length ?? 0;
    if (remaining <= length) return [node, remaining];
    remaining -= length;
    node = walker.nextNode();
  }
  throw new Error('Offset outside diff content');
}

let container: HTMLDivElement;
let root: Root;

describe('WorkspaceFilesPanel Diff bottom bar & selection comment flow', () => {
  beforeEach(() => {
    routeParams = new URLSearchParams('conversation=parent-conv-1');
    setRouteParams.mockClear();
    queryInputs.length = 0;
    watcherSubscriptions.length = 0;
    createdSideChats.length = 0;

    const browser = new Window();
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      Element: browser.Element,
      HTMLElement: browser.HTMLElement,
      HTMLDivElement: browser.HTMLDivElement,
      HTMLButtonElement: browser.HTMLButtonElement,
      HTMLTextAreaElement: browser.HTMLTextAreaElement,
      HTMLSelectElement: browser.HTMLSelectElement,
      SVGElement: browser.SVGElement,
      Node: browser.Node,
      NodeFilter: browser.NodeFilter,
      Event: browser.Event,
      MouseEvent: browser.MouseEvent,
      KeyboardEvent: browser.KeyboardEvent,
      PointerEvent: browser.MouseEvent,
      CustomEvent: browser.CustomEvent,
      navigator: browser.navigator,
      sessionStorage: browser.sessionStorage,
      getComputedStyle: browser.getComputedStyle.bind(browser),
      requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(Date.now()), 0),
      cancelAnimationFrame: (id: number) => clearTimeout(id),
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    if (!globalThis.crypto?.randomUUID) {
      Object.assign(globalThis, { crypto: { randomUUID: () => `id-${Math.random().toString(16).slice(2)}` } });
    }
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('switches Diff bottom bar between Uncommitted and Compare branches (merge-base + working tree) and filters internal branches', async () => {
    const { WorkspaceFilesPanel } = await import('@/client/lilka/features/projects/views/WorkspaceFilesPanel');
    await act(async () => root.render(<WorkspaceFilesPanel projectId="p1" localFolderPath="/repo" showChangesOption />));

    // Watcher subscribes recursively so nested edits and .git ref changes trigger debounced refreshes.
    expect(watcherSubscriptions.some((sub) => sub.recursive === true)).toBe(true);

    // Open Changes view.
    const changesToggle = container.querySelector<HTMLButtonElement>('[aria-label="Changes"]');
    expect(changesToggle).not.toBeNull();
    await act(async () => changesToggle?.click());

    // Default mode is Uncommitted changes (no comparison object passed).
    const toolbar = container.querySelector<HTMLElement>('[role="toolbar"][aria-label="Diff mode"]');
    expect(toolbar).not.toBeNull();
    expect(queryInputs.at(-1)?.comparison).toBeUndefined();

    // Open mode popover and switch to "Compare branches".
    const modeSegment = toolbar?.querySelector<HTMLButtonElement>('[data-segment="diff-mode"]');
    expect(modeSegment).not.toBeNull();
    await act(async () => modeSegment?.click());
    const compareBranchesItem = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')].find((item) =>
      item.textContent?.includes('Compare branches'),
    );
    expect(compareBranchesItem).toBeDefined();
    await act(async () => compareBranchesItem?.click());

    // PR-style merge-base comparison with working tree is passed to queryWorkspaceChanges.
    expect(queryInputs.at(-1)?.comparison).toEqual({
      baseBranch: 'main',
      headBranch: 'feat/wave5',
      mode: 'merge-base',
      includeWorkingTree: true,
    });
    expect(toolbar?.querySelector('[data-diff-branch-target="feat/wave5"]')?.textContent).toContain('feat/wave5');

    // Open base branch selector: internal lilka/* branch is filtered out, user branches are listed.
    const baseSegment = toolbar?.querySelector<HTMLButtonElement>('[data-segment="diff-base"]');
    expect(baseSegment).not.toBeNull();
    await act(async () => baseSegment?.click());
    const branchLabels = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')].map((item) => item.textContent?.trim());
    expect(branchLabels).toContain('main');
    expect(branchLabels).toContain('develop');
    expect(branchLabels).not.toContain('lilka/internal-branch');

    // Switch base branch to develop.
    const developItem = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')].find((item) => item.textContent?.trim() === 'develop');
    await act(async () => developItem?.click());
    expect(queryInputs.at(-1)?.comparison).toEqual({
      baseBranch: 'develop',
      headBranch: 'feat/wave5',
      mode: 'merge-base',
      includeWorkingTree: true,
    });

    // Switch back to Uncommitted changes -> comparison becomes undefined again.
    await act(async () => toolbar?.querySelector<HTMLButtonElement>('[data-segment="diff-mode"]')?.click());
    const uncommittedItem = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')].find((item) =>
      item.textContent?.includes('Uncommitted changes'),
    );
    await act(async () => uncommittedItem?.click());
    expect(queryInputs.at(-1)?.comparison).toBeUndefined();
    expect(toolbar?.querySelector('[data-segment="diff-base"]')).toBeNull();
  });

  it('opens the Comment pill and DiffSelectionCommentPopover with Main + Side Chat targets from Git Diff while SubagentsPanel is hidden', async () => {
    const { WorkspaceFilesPanel } = await import('@/client/lilka/features/projects/views/WorkspaceFilesPanel');
    const reviewEvents: Array<{ filePath: string; content: string; comment: string; targetConversationId?: string }> = [];
    const onReview = (event: Event) => {
      reviewEvents.push((event as CustomEvent<{ filePath: string; content: string; comment: string; targetConversationId?: string }>).detail);
    };
    window.addEventListener('lilka:work:add-review-to-chat', onReview);

    try {
      await act(async () => root.render(<WorkspaceFilesPanel projectId="p1" localFolderPath="/repo" showChangesOption />));

      // Switch to Changes view (SubagentsPanel stays mounted with visible={false}).
      await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Changes"]')?.click());
      const subagentsSurface = container.querySelector<HTMLElement>('[data-work-surface="subagents"]');
      expect(subagentsSurface?.getAttribute('aria-hidden')).toBe('true');

      // Select "answer" in the diff line.
      const row = container.querySelector<HTMLElement>('.lk-diff-line-row');
      expect(row).not.toBeNull();
      const range = document.createRange();
      range.setStart(...contentPoint(row, 6));
      range.setEnd(...contentPoint(row, 12));
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      await act(async () => row?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));

      // Clear floating "Comment" pill appears and opens the modal on click.
      const commentPill = document.querySelector<HTMLButtonElement>('[data-diff-selection-ui="add"]');
      expect(commentPill).not.toBeNull();
      expect(commentPill?.textContent).toContain('Comment');
      await act(async () => commentPill?.click());

      // Popover offers Main chat + existing Side Review (published while hidden!) + New side chat.
      const select = document.querySelector<HTMLSelectElement>('[data-diff-selection-ui="comment"] select');
      expect(select).not.toBeNull();
      expect([...(select?.options ?? [])].map((option) => option.value)).toEqual(['main', 'side-1', 'new']);

      // Route comment to the existing side chat.
      await act(async () => {
        if (!select) return;
        select.value = 'side-1';
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      const textarea = document.querySelector<HTMLTextAreaElement>('textarea');
      expect(textarea).not.toBeNull();
      await act(async () => {
        const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
        setValue?.call(textarea, 'Check this diff line in side chat.');
        textarea?.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Add to chat"]')?.click());

      for (let attempt = 0; attempt < 30 && reviewEvents.length === 0; attempt += 1) {
        await act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
      }

      expect(reviewEvents).toHaveLength(1);
      expect(reviewEvents[0]).toMatchObject({
        filePath: 'src/example.ts',
        content: 'answer',
        comment: 'Check this diff line in side chat.',
        targetConversationId: 'side-1',
      });
      // Activating the side chat switched the auxiliary view to Subagents.
      expect(container.querySelector<HTMLElement>('[data-work-surface="subagents"]')?.getAttribute('aria-hidden')).toBe('false');
    } finally {
      window.removeEventListener('lilka:work:add-review-to-chat', onReview);
    }
  });
});
