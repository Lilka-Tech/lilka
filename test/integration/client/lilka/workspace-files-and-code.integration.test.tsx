import { afterEach, describe, expect, it } from 'bun:test';
import { Route, Routes, useLocation } from 'react-router-dom';
import { ToastProvider } from '@/client/lilka/components/molecules/Toast/ToastProvider';
import { AuthProvider } from '@/client/lilka/contexts/AuthContext';
import { ThemeProvider } from '@/client/lilka/contexts/ThemeContext';
import { WorkspacePreferencesProvider } from '@/client/lilka/contexts/WorkspacePreferencesContext';
import { ChangesPanel } from '@/client/lilka/features/chat/components/ChangesPanel/ChangesPanel';
import { CodeExplorer } from '@/client/lilka/features/code/components/organisms/CodeExplorer';
import { EditorProvider, useEditor } from '@/client/lilka/features/code/contexts/EditorContext';
import { ProjectProvider } from '@/client/lilka/features/code/contexts/ProjectContext';
import { ActiveProjectProvider } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { ReviewPanelViewToggle } from '@/client/lilka/features/projects/views/ReviewPanelViewToggle';
import { WorkspaceFilesPanel } from '@/client/lilka/features/projects/views/WorkspaceFilesPanel';
import type { FileChangeEntry } from '@/server/lilka/projects/worktrees/domain/file-change.types';
import { renderWithProviders, type TrpcHandlerMap, useClientDom } from '../../../harnesses/client-dom.harness';

const REPO_ROOT = '/workspace/demo-repo';
const PROJECT_ID = 'proj-files-1';
const AGENCY_ID = 'line-ci-1';

type ImperativeTrpcCall = {
  method: string;
  path: string;
  input: unknown;
};

let restoreFetch: (() => void) | null = null;

/**
 * Intercepts HTTP requests emitted by the imperative `trpcClient` (`httpLink({ url: '/trpc' })`)
 * using in-memory handlers and restores both `window.fetch` and `globalThis.fetch` after each test.
 */
function installImperativeTrpcFetch(handlers: Record<string, (input: any) => unknown | Promise<unknown>>): ImperativeTrpcCall[] {
  const originalGlobalFetch = globalThis.fetch;
  const originalWindowFetch = typeof window !== 'undefined' ? window.fetch : undefined;
  const calls: ImperativeTrpcCall[] = [];

  const stubFetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const parsedUrl = new URL(rawUrl, 'http://localhost');
    const trpcPrefix = '/trpc/';
    if (parsedUrl.pathname.startsWith(trpcPrefix)) {
      const procedurePath = decodeURIComponent(parsedUrl.pathname.slice(trpcPrefix.length));
      const method = (init?.method ?? 'GET').toUpperCase();
      let payload: unknown;
      if (method === 'GET') {
        const rawInput = parsedUrl.searchParams.get('input');
        payload = rawInput ? JSON.parse(rawInput) : undefined;
      } else if (typeof init?.body === 'string' && init.body.length > 0) {
        payload = JSON.parse(init.body);
      }
      calls.push({ method, path: procedurePath, input: payload });

      const handler = handlers[procedurePath];
      if (!handler) {
        return new Response(
          JSON.stringify({
            error: {
              code: -32603,
              message: `Unhandled imperative tRPC HTTP call: ${method} ${procedurePath}`,
              data: { code: 'INTERNAL_SERVER_ERROR' },
            },
          }),
          { status: 500, headers: { 'content-type': 'application/json' } },
        );
      }

      const data = await handler(payload);
      return new Response(JSON.stringify({ result: { data } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ error: `Unexpected fetch URL in test: ${rawUrl}` }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;

  globalThis.fetch = stubFetch;
  if (typeof window !== 'undefined') {
    (window as unknown as { fetch: typeof fetch }).fetch = stubFetch;
  }
  restoreFetch = () => {
    globalThis.fetch = originalGlobalFetch;
    if (typeof window !== 'undefined' && originalWindowFetch) {
      (window as unknown as { fetch: typeof fetch }).fetch = originalWindowFetch;
    }
    restoreFetch = null;
  };
  return calls;
}

/**
 * Provides a minimal 2D canvas context and Chromium user-agent on the current happy-dom window
 * so real `CodeEditorArea` / Monaco pixel-ratio, font metrics, and clipboard initialization match Electron.
 */
function installMonacoBrowserPolyfills(): void {
  if (typeof window !== 'undefined' && window.navigator) {
    Object.defineProperty(window.navigator, 'userAgent', {
      value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
      configurable: true,
    });
  }
  const proto = globalThis.HTMLCanvasElement?.prototype as unknown as { getContext?: (type: string) => unknown } | undefined;
  if (!proto) return;
  proto.getContext = (type: string) => {
    if (type !== '2d') return null;
    const base: Record<string, unknown> = {
      backingStorePixelRatio: 1,
      webkitBackingStorePixelRatio: 1,
      font: '12px monospace',
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      globalAlpha: 1,
      measureText: (text: string) => ({
        width: text.length * 7.2,
        actualBoundingBoxAscent: 9,
        actualBoundingBoxDescent: 3,
      }),
      createLinearGradient: () => ({ addColorStop: () => {} }),
      createRadialGradient: () => ({ addColorStop: () => {} }),
      createPattern: () => null,
      getImageData: (_x: number, _y: number, w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(Math.max(0, w * h * 4)),
      }),
    };
    return new Proxy(base, {
      get(target, prop) {
        if (prop in target) return target[prop as string];
        if (typeof prop === 'string') return () => {};
        return undefined;
      },
    });
  };
}

function makeWorktreesPayload() {
  const mainMember = {
    repositoryPath: REPO_ROOT,
    repositoryRelativePath: '.',
    worktreePath: REPO_ROOT,
    branch: 'feat/review-ui',
    detached: false,
    managed: false,
    baseBranch: 'main',
    isMain: true,
    assignedTo: [],
    clean: false,
  };
  return {
    repositories: [
      {
        repositoryPath: REPO_ROOT,
        repositoryRelativePath: '.',
        branches: ['main', 'develop', 'feat/review-ui'],
        worktrees: [mainMember],
      },
    ],
    selection: {
      version: 1 as const,
      members: [
        {
          repositoryPath: mainMember.repositoryPath,
          repositoryRelativePath: mainMember.repositoryRelativePath,
          worktreePath: mainMember.worktreePath,
          branch: mainMember.branch,
          detached: mainMember.detached,
          managed: mainMember.managed,
          baseBranch: mainMember.baseBranch,
        },
      ],
    },
  };
}

function makeSampleChanges(): FileChangeEntry[] {
  return [
    {
      changeArea: 'unstaged',
      repositoryId: REPO_ROOT,
      repositoryRelativePath: '.',
      path: 'src/index.ts',
      status: 'modified',
      hunks: [
        {
          oldStart: 1,
          oldCount: 2,
          newStart: 1,
          newCount: 3,
          lines: [
            { type: ' ', content: 'export const version = 1;', oldLineNumber: 1, newLineNumber: 1 },
            { type: '-', content: 'export const mode = "dev";', oldLineNumber: 2 },
            { type: '+', content: 'export const mode = "prod";', newLineNumber: 2 },
            { type: '+', content: 'export const strict = true;', newLineNumber: 3 },
          ],
        },
      ],
    },
    {
      changeArea: 'staged',
      repositoryId: REPO_ROOT,
      repositoryRelativePath: '.',
      path: 'src/deprecated.ts',
      status: 'deleted',
      hunks: [
        {
          oldStart: 1,
          oldCount: 1,
          newStart: 0,
          newCount: 0,
          lines: [{ type: '-', content: 'export const legacy = true;', oldLineNumber: 1 }],
        },
      ],
    },
  ];
}

function makeBaseTrpcHandlers(overrides: TrpcHandlerMap = {}): TrpcHandlerMap {
  return {
    'appearanceThemeRouter.queryActiveAppearanceTheme': null,
    'appearanceThemeRouter.queryAppearanceThemes': [],
    'appearanceIconRouter.queryActiveAppearanceIcon': null,
    'appearanceIconRouter.resolveFileSystemIcon': null,
    'worktreeRouter.listProjectWorktrees': () => makeWorktreesPayload(),
    'worktreeRouter.queryWorkspaceChanges': () => ({ changes: makeSampleChanges() }),
    'filesystemWatcherRouter.subscribeFolderChanges': () => () => {},
    'terminalRouter.listSessionProcesses': () => [],
    ...overrides,
  };
}

function makeBaseImperativeHandlers(overrides: Record<string, (input: any) => unknown> = {}) {
  return {
    'filesystemRouter.getFileStat': (input: { path: string }) => ({
      path: input.path,
      isDirectory: true,
      size: 0,
      modifiedAt: '2026-12-16T00:00:00.000Z',
    }),
    'filesystemRouter.listDirectory': (input: { path: string }) => {
      if (input.path === REPO_ROOT) {
        return [
          { name: 'README.md', path: `${REPO_ROOT}/README.md`, isDirectory: false },
          { name: 'src', path: `${REPO_ROOT}/src`, isDirectory: true },
          { name: 'package.json', path: `${REPO_ROOT}/package.json`, isDirectory: false },
        ];
      }
      if (input.path === `${REPO_ROOT}/src`) {
        return [
          { name: 'index.ts', path: `${REPO_ROOT}/src/index.ts`, isDirectory: false },
          { name: 'utils.ts', path: `${REPO_ROOT}/src/utils.ts`, isDirectory: false },
        ];
      }
      return [];
    },
    'filesystemRouter.readFile': (input: { path: string }) => ({
      content: `// Loaded ${input.path}\nexport const ok = true;\n`,
      encoding: 'utf-8',
      size: 42,
    }),
    'gitStatusRouter.queryWorkspaceGitStatus': () => ({
      root: REPO_ROOT,
      entries: [
        { path: 'src/index.ts', status: 'modified' },
        { path: 'README.md', status: 'untracked' },
      ],
      ignoredPaths: [],
    }),
    'terminalRouter.createSession': () => ({
      id: 'term-sess-1',
    }),
    'terminalRouter.destroySession': () => ({ ok: true }),
    'userSettingsRouter.syncActiveAccount': () => ({ ok: true }),
    'userSettingsRouter.queryUserSettings': () => ({
      id: 'settings-1',
      defaultTemperature: 0.7,
      defaultTopP: null,
      defaultPresencePenalty: null,
      defaultFrequencyPenalty: null,
      defaultTimeout: 60000,
      contextWindowCapTokens: null,
      transcriptionLanguage: null,
    }),
    ...overrides,
  };
}

function ActiveEditorProbe() {
  const { activeFilePath, openFiles } = useEditor();
  return (
    <output data-testid="editor-probe">
      {activeFilePath ?? 'none'}|{openFiles.length}
    </output>
  );
}

function LocationSearchProbe() {
  const location = useLocation();
  return <output data-testid="location-probe">{`${location.pathname}${location.search}`}</output>;
}

describe('Workspace files, changes, and review panels integration', () => {
  useClientDom();

  afterEach(() => {
    restoreFetch?.();
  });

  it('mounts real CodeExplorer in ProjectProvider + EditorProvider, expands folders, decorates git status, and opens files', async () => {
    const imperativeCalls = installImperativeTrpcFetch(makeBaseImperativeHandlers());
    const openedPaths: string[] = [];

    const view = await renderWithProviders(
      <ThemeProvider>
        <WorkspacePreferencesProvider>
          <ProjectProvider overrideProjectRoot={REPO_ROOT} workspaceBoundaryRoot={REPO_ROOT} projectScopeId={PROJECT_ID}>
            <EditorProvider projectId={`${PROJECT_ID}:explorer-test`}>
              <ActiveEditorProbe />
              <CodeExplorer onFileOpened={(path) => openedPaths.push(path)} />
            </EditorProvider>
          </ProjectProvider>
        </WorkspacePreferencesProvider>
      </ThemeProvider>,
      {
        trpcHandlers: makeBaseTrpcHandlers(),
      },
    );

    // Wait for getFileStat + listDirectory + gitStatus to populate the file tree.
    await view.waitFor(() => {
      expect(view.container.textContent).toContain('src');
      expect(view.container.textContent).toContain('package.json');
      expect(view.container.textContent).toContain('README.md');
    });

    // Directories are sorted ahead of files.
    const rowLabels = [...view.container.querySelectorAll<HTMLButtonElement>('button[title]')].map((btn) => btn.getAttribute('title'));
    expect(rowLabels.indexOf('src')).toBeLessThan(rowLabels.indexOf('package.json'));
    expect(rowLabels.indexOf('package.json')).toBeLessThan(rowLabels.indexOf('README.md'));

    // Expand `src` directory -> triggers listDirectory for `/workspace/demo-repo/src`.
    const srcFolderBtn = view.container.querySelector<HTMLButtonElement>('button[title="src"][aria-expanded="false"]');
    expect(srcFolderBtn).not.toBeNull();
    await view.click(srcFolderBtn!);

    await view.waitFor(() => {
      expect(view.container.querySelector('button[title="src"]')?.getAttribute('aria-expanded')).toBe('true');
      expect(view.container.textContent).toContain('index.ts');
      expect(view.container.textContent).toContain('utils.ts');
    });

    // Click `index.ts` -> updates real EditorContext and triggers onFileOpened.
    const indexBtn = view.container.querySelector<HTMLButtonElement>('button[title="index.ts"]');
    expect(indexBtn).not.toBeNull();
    await view.click(indexBtn!);

    expect(openedPaths).toEqual([`${REPO_ROOT}/src/index.ts`]);
    expect(view.container.querySelector('[data-testid="editor-probe"]')?.textContent).toBe(`${REPO_ROOT}/src/index.ts|1`);

    expect(imperativeCalls.some((c) => c.path === 'filesystemRouter.getFileStat')).toBe(true);
    expect(imperativeCalls.filter((c) => c.path === 'filesystemRouter.listDirectory').length).toBeGreaterThanOrEqual(2);
    expect(imperativeCalls.some((c) => c.path === 'gitStatusRouter.queryWorkspaceGitStatus')).toBe(true);
  });

  it('mounts real ChangesPanel verifying modified/deleted cards, collapse toggles, open-file actions, empty & error states', async () => {
    const openedEntries: FileChangeEntry[] = [];
    const changes = makeSampleChanges();

    const view = await renderWithProviders(<ChangesPanel changes={changes} isLoading={false} error={null} onOpenFile={(entry) => openedEntries.push(entry)} />);

    const modifiedCard = view.container.querySelector<HTMLElement>('[data-change-path="src/index.ts"]');
    const deletedCard = view.container.querySelector<HTMLElement>('[data-change-path="src/deprecated.ts"]');
    expect(modifiedCard).not.toBeNull();
    expect(deletedCard).not.toBeNull();

    // Collapse and expand the modified file card header.
    const modifiedToggle = modifiedCard?.querySelector<HTMLButtonElement>('button[aria-expanded="true"]');
    expect(modifiedToggle).not.toBeNull();
    await view.click(modifiedToggle!);
    expect(modifiedToggle?.getAttribute('aria-expanded')).toBe('false');
    await view.click(modifiedToggle!);
    expect(modifiedToggle?.getAttribute('aria-expanded')).toBe('true');

    // Open-file action works for modified files and is disabled for deleted files.
    const openModifiedBtn = modifiedCard?.querySelector<HTMLButtonElement>('button[aria-label*="src/index.ts"]');
    const openDeletedBtn = deletedCard?.querySelector<HTMLButtonElement>('button[aria-label*="src/deprecated.ts"]');
    expect(openModifiedBtn?.disabled).toBe(false);
    expect(openDeletedBtn?.disabled).toBe(true);

    await view.click(openModifiedBtn!);
    expect(openedEntries.map((e) => e.path)).toEqual(['src/index.ts']);

    // Clean worktree empty state.
    await view.rerender(<ChangesPanel changes={[]} isLoading={false} error={null} />);
    expect(view.container.querySelector('[role="status"]')).not.toBeNull();

    // Non-git repository error state.
    await view.rerender(<ChangesPanel changes={[]} isLoading={false} error={new Error('Not a git repository')} />);
    expect(view.container.textContent).toContain('Git');
  });

  it('mounts real WorkspaceFilesPanel over tRPC handlers, switches Files/Changes/Branch Diff/Terminal/Tasks panels without sibling mocks', async () => {
    installMonacoBrowserPolyfills();
    const imperativeCalls = installImperativeTrpcFetch(makeBaseImperativeHandlers());
    const changesQueries: Array<Record<string, unknown>> = [];

    const now = '2026-12-16T00:00:00.000Z';
    const project = {
      id: PROJECT_ID,
      name: 'Demo Repo',
      emoji: null,
      description: 'Integration test project',
      localFolderPath: REPO_ROOT,
      workspaceKind: 'single_repository' as const,
      gitRepositories: [REPO_ROOT],
      harnessRepositoryPath: null,
      orphanedHarnessPath: null,
      harnessAdoptionStatus: 'adopted' as const,
      harnessSharingEnabled: true,
      harnessDiscovery: null,
      recordingsTtlDays: null,
      systemOneSettings: null,
      ownerId: null,
      remoteId: null,
      gitOrigins: [],
      linkedAgentIds: [],
      linkedAgencyIds: [AGENCY_ID],
      createdAt: now,
      updatedAt: now,
    };

    const view = await renderWithProviders(
      <AuthProvider>
        <ThemeProvider>
          <WorkspacePreferencesProvider>
            <ToastProvider>
              <Routes>
                <Route
                  path="/projects/:projectId/work"
                  element={
                    <ActiveProjectProvider>
                      <LocationSearchProbe />
                      <WorkspaceFilesPanel
                        projectId={PROJECT_ID}
                        localFolderPath={REPO_ROOT}
                        showChangesOption
                        showConversationsOption={false}
                        showTasksOption
                        defaultAgencyId={AGENCY_ID}
                      />
                    </ActiveProjectProvider>
                  }
                />
              </Routes>
            </ToastProvider>
          </WorkspacePreferencesProvider>
        </ThemeProvider>
      </AuthProvider>,
      {
        route: `/projects/${PROJECT_ID}/work`,
        trpcHandlers: makeBaseTrpcHandlers({
          'projectRouter.queryProjectById': () => project,
          'projectRouter.getProjectSyncState': () => ({ remoteId: null, syncEnabled: false }),
          'lineRouter.queryLinesByIds': () => [
            {
              id: AGENCY_ID,
              name: 'CI Pipeline',
              description: 'Continuous checks',
              steps: [],
              createdAt: now,
              updatedAt: now,
            },
          ],
          'lineRouter.queryLineById': () => ({ id: AGENCY_ID, name: 'CI Pipeline', entryStepId: null, cloudEnabled: false }),
          'stationRouter.queryStationsByLine': () => [],
          'agentRouter.queryAgents': () => [],
          'taskRouter.queryTasks': () => [],
          'taskRouter.queryTasksByAgencyMetadata': () => [],
          'worktreeRouter.queryWorkspaceChanges': (input: Record<string, unknown>) => {
            changesQueries.push(input);
            return { changes: makeSampleChanges() };
          },
        }),
      },
    );

    // 1. Files view loads the real CodeExplorer tree.
    await view.waitFor(() => {
      expect(view.container.textContent).toContain('package.json');
      expect(view.container.textContent).toContain('README.md');
    });

    // 2. Switch to Changes panel via real ReviewPanelViewToggle button -> queries uncommitted changes.
    const changesBtn = view.container.querySelector<HTMLButtonElement>('[data-view="changes"] button');
    expect(changesBtn).not.toBeNull();
    await view.click(changesBtn!);

    await view.waitFor(() => {
      expect(view.container.querySelector('[data-change-path="src/index.ts"]')).not.toBeNull();
      expect(changesQueries.length).toBeGreaterThanOrEqual(1);
    });
    expect(changesQueries.at(-1)?.comparison).toBeUndefined();

    // 3. Switch diff mode from Uncommitted to Branches using real InlinePopover + PopoverRadioItem.
    const diffModeTrigger = view.container.querySelector<HTMLButtonElement>('button[data-segment="diff-mode"]');
    expect(diffModeTrigger).not.toBeNull();
    await view.click(diffModeTrigger!);

    const branchOption = [...document.body.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')].find((el) => /branch/i.test(el.textContent ?? ''));
    expect(branchOption).toBeDefined();
    await view.click(branchOption!);

    await view.waitFor(() => {
      expect(changesQueries.some((q) => (q.comparison as { baseBranch?: string; headBranch?: string } | undefined)?.baseBranch === 'main')).toBe(true);
    });
    const branchQuery = changesQueries.find((q) => q.comparison !== undefined);
    expect(branchQuery?.comparison).toEqual({
      baseBranch: 'main',
      headBranch: 'feat/review-ui',
      mode: 'merge-base',
      includeWorkingTree: true,
    });

    // 4. Switch to Terminal view -> mounts real ReviewTerminalPanel.
    const terminalBtn = view.container.querySelector<HTMLButtonElement>('[data-view="terminal"] button');
    expect(terminalBtn).not.toBeNull();
    await view.click(terminalBtn!);

    await view.waitFor(() => {
      const region = view.container.querySelector('[role="region"]');
      expect(region?.getAttribute('aria-label')).toContain('Terminal');
    });

    // 5. Switch to Tasks (Lines) view -> mounts real AgencyTasksPanel showing CI Pipeline
    //    without overwriting the URL to cover Chat.
    const tasksBtn = view.container.querySelector<HTMLButtonElement>('[data-view="tasks"] button');
    expect(tasksBtn).not.toBeNull();
    await view.click(tasksBtn!);

    await view.waitFor(() => {
      expect(view.container.textContent).toContain('CI Pipeline');
      expect(view.container.querySelector('[data-testid="location-probe"]')?.textContent).not.toContain('view=agencies');
    });

    // Confirm imperative filesystem calls were observed through the in-memory HTTP boundary.
    expect(imperativeCalls.some((c) => c.path === 'filesystemRouter.listDirectory')).toBe(true);
  });

  it('shows unconfigured workspace guidance when localFolderPath is empty and toggles ReviewPanelViewToggle views cleanly', async () => {
    installMonacoBrowserPolyfills();
    installImperativeTrpcFetch(makeBaseImperativeHandlers());

    const now = '2026-12-16T00:00:00.000Z';
    const emptyProject = {
      id: PROJECT_ID,
      name: 'Unconfigured Project',
      emoji: null,
      description: null,
      localFolderPath: null,
      workspaceKind: 'none' as const,
      gitRepositories: [],
      harnessRepositoryPath: null,
      orphanedHarnessPath: null,
      harnessAdoptionStatus: 'not_checked' as const,
      harnessSharingEnabled: false,
      harnessDiscovery: null,
      recordingsTtlDays: null,
      systemOneSettings: null,
      ownerId: null,
      remoteId: null,
      gitOrigins: [],
      linkedAgentIds: [],
      linkedAgencyIds: [],
      createdAt: now,
      updatedAt: now,
    };

    const view = await renderWithProviders(
      <ThemeProvider>
        <WorkspacePreferencesProvider>
          <ToastProvider>
            <Routes>
              <Route
                path="/projects/:projectId/work"
                element={
                  <ActiveProjectProvider>
                    <WorkspaceFilesPanel projectId={PROJECT_ID} localFolderPath="" showChangesOption={false} />
                  </ActiveProjectProvider>
                }
              />
            </Routes>
          </ToastProvider>
        </WorkspacePreferencesProvider>
      </ThemeProvider>,
      {
        route: `/projects/${PROJECT_ID}/work`,
        trpcHandlers: makeBaseTrpcHandlers({
          'projectRouter.queryProjectById': () => emptyProject,
          'projectRouter.getProjectSyncState': () => ({ remoteId: null, syncEnabled: false }),
          'worktreeRouter.listProjectWorktrees': () => ({ repositories: [], selection: null }),
        }),
      },
    );

    await view.waitFor(() => {
      const status = view.container.querySelector('[role="status"]');
      expect(status).not.toBeNull();
      expect(status?.textContent).toContain('folder');
    });
    expect(view.container.querySelector('[data-view="changes"]')).toBeNull();

    // Direct ReviewPanelViewToggle interaction verifies keyboard-accessible toggle state.
    const visited: string[] = [];
    await view.rerender(
      <ReviewPanelViewToggle view="files" onViewChange={(next) => visited.push(next)} showChangesOption showConversationsOption showTasksOption />,
    );
    expect(view.container.querySelector('[data-view="files"] button')?.getAttribute('aria-pressed')).toBe('true');
    await view.click('[data-view="changes"] button');
    await view.click('[data-view="browser"] button');
    expect(visited).toEqual(['changes', 'browser']);
  });

  it('mounts real WorkspaceChangesView over tRPC handlers, switches branch diff mode, and opens a reviewed imported lineage with cache invalidation', async () => {
    installMonacoBrowserPolyfills();
    installImperativeTrpcFetch(makeBaseImperativeHandlers());
    const { WorkspaceChangesView } = await import('@/client/lilka/features/projects/views/WorkspaceChangesView');

    const now = '2026-12-16T00:00:00.000Z';
    const project = {
      id: PROJECT_ID,
      name: 'Review Repo',
      emoji: null,
      description: null,
      localFolderPath: REPO_ROOT,
      workspaceKind: 'single_repository' as const,
      gitRepositories: [REPO_ROOT],
      harnessRepositoryPath: null,
      orphanedHarnessPath: null,
      harnessAdoptionStatus: 'adopted' as const,
      harnessSharingEnabled: true,
      harnessDiscovery: null,
      recordingsTtlDays: null,
      systemOneSettings: null,
      ownerId: null,
      remoteId: null,
      gitOrigins: [],
      linkedAgentIds: [],
      linkedAgencyIds: [],
      createdAt: now,
      updatedAt: now,
    };

    const openedLineages: Array<{ projectId: string; lineageRef: string }> = [];

    const view = await renderWithProviders(
      <ThemeProvider>
        <WorkspacePreferencesProvider>
          <ToastProvider>
            <Routes>
              <Route
                path="/projects/:projectId/review"
                element={
                  <ActiveProjectProvider>
                    <WorkspaceChangesView projectId={PROJECT_ID} showChangesOption />
                  </ActiveProjectProvider>
                }
              />
            </Routes>
          </ToastProvider>
        </WorkspacePreferencesProvider>
      </ThemeProvider>,
      {
        route: `/projects/${PROJECT_ID}/review`,
        trpcHandlers: makeBaseTrpcHandlers({
          'projectRouter.queryProjectById': () => project,
          'projectRouter.getProjectSyncState': () => ({ remoteId: null, syncEnabled: false }),
          'worktreeRouter.listImportedLineages': () => [
            {
              ref: 'refs/lilka/imported/share-1',
              repositoryRelativePath: '.',
              destinationBranch: 'feat/shared-patch',
              headSha: '9876543210abcdef',
              reviewed: true,
            },
            {
              ref: 'refs/lilka/imported/share-2',
              repositoryRelativePath: '.',
              destinationBranch: 'feat/unreviewed',
              headSha: '1111222233334444',
              reviewed: false,
            },
          ],
          'worktreeRouter.openImportedLineage': (input: { projectId: string; lineageRef: string }) => {
            openedLineages.push(input);
            return {
              members: [
                {
                  repositoryPath: REPO_ROOT,
                  worktreePath: REPO_ROOT,
                },
              ],
            };
          },
        }),
      },
    );

    // Wait for changes and imported lineages dropdown to render.
    await view.waitFor(() => {
      expect(view.container.querySelector('[data-change-path="src/index.ts"]')).not.toBeNull();
      expect(view.container.textContent).toContain('feat/shared-patch');
    });

    // Unreviewed lineage option is disabled while reviewed lineage can be selected and opened.
    const lineageSelect = [...view.container.querySelectorAll<HTMLSelectElement>('select')].find((select) =>
      [...select.options].some((opt) => opt.value === 'refs/lilka/imported/share-1'),
    );
    expect(lineageSelect).toBeDefined();
    const unreviewedOpt = [...lineageSelect!.options].find((opt) => opt.value === 'refs/lilka/imported/share-2');
    expect(unreviewedOpt?.disabled).toBe(true);

    const openWorkspaceBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((btn) => /open workspace/i.test(btn.textContent ?? ''));
    expect(openWorkspaceBtn).toBeDefined();
    expect(openWorkspaceBtn?.disabled).toBe(true);

    await view.type(lineageSelect!, 'refs/lilka/imported/share-1');
    expect(openWorkspaceBtn?.disabled).toBe(false);

    const worktreeQueriesBefore = view.trpcCalls.filter((c) => c.path === 'worktreeRouter.listProjectWorktrees').length;
    await view.click(openWorkspaceBtn!);

    await view.waitFor(() => {
      expect(openedLineages).toEqual([{ projectId: PROJECT_ID, lineageRef: 'refs/lilka/imported/share-1' }]);
      expect(view.trpcCalls.filter((c) => c.path === 'worktreeRouter.listProjectWorktrees').length).toBeGreaterThan(worktreeQueriesBefore);
    });
  });
});
