import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, type ReactNode } from 'react';
import type { Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { buildGroupedProjects, formatProjectScope, shortenProjectPath } from '@/client/lilka/features/projects/projectsListHelpers';
import type { ProjectListItemResponse } from '@/server/lilka/projects/inbound/dtos/project.dto';
import { GitWorkspaceKind } from '@/server/shared/helpers/git-workspace.helper';

const noop = async () => undefined;
const toastSuccess = mock(() => undefined);
const toastError = mock(() => undefined);
const createMutateMock = mock((_payload: unknown, _opts?: unknown) => undefined);
const initializeHarnessMock = mock(async (_input: { projectId: string }) => ({
  projectId: _input.projectId,
  projectRef: 'ref',
  events: 1,
  status: {},
}));

const nowIso = new Date().toISOString();
const hourAgoIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
const twoDaysAgoIso = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();

const fixtureProjects: ProjectListItemResponse[] = [
  {
    id: 'proj-alpha',
    name: 'Alpha Workspace',
    description: 'Primary app',
    localFolderPath: '/Users/dev/Documents/Work/Projects/alpha',
    workspaceKind: GitWorkspaceKind.SingleRepository,
    gitRepositories: ['/Users/dev/Documents/Work/Projects/alpha'],
    harnessRepositoryPath: null,
    orphanedHarnessPath: null,
    harnessAdoptionStatus: 'adopted',
    harnessSharingEnabled: true,
    harnessDiscovery: null,
    ownerId: null,
    remoteId: null,
    gitOrigins: [],
    linkedAgentIds: [],
    linkedAgencyIds: ['line-1', 'line-2'],
    subprojectPaths: ['packages/web', 'packages/api'],
    linesCount: 2,
    tasksCount: 5,
    lastActivityAt: nowIso,
    createdAt: twoDaysAgoIso,
    updatedAt: twoDaysAgoIso,
  },
  {
    id: 'proj-beta',
    name: 'Beta Service',
    description: 'Background jobs',
    localFolderPath: '/Users/dev/work/beta',
    workspaceKind: GitWorkspaceKind.PlainFolder,
    gitRepositories: [],
    harnessRepositoryPath: '/Users/dev/.agents',
    orphanedHarnessPath: null,
    harnessAdoptionStatus: 'adopted',
    harnessSharingEnabled: true,
    harnessDiscovery: null,
    ownerId: null,
    remoteId: null,
    gitOrigins: [],
    linkedAgentIds: [],
    linkedAgencyIds: [],
    subprojectPaths: [],
    linesCount: 1,
    tasksCount: 3,
    lastActivityAt: hourAgoIso,
    createdAt: twoDaysAgoIso,
    updatedAt: hourAgoIso,
  },
  {
    id: 'proj-gamma',
    name: 'Gamma Notes',
    description: 'Docs workspace',
    localFolderPath: null,
    workspaceKind: GitWorkspaceKind.Unconfigured,
    gitRepositories: [],
    harnessRepositoryPath: null,
    orphanedHarnessPath: null,
    harnessAdoptionStatus: 'absent',
    harnessSharingEnabled: false,
    harnessDiscovery: null,
    ownerId: null,
    remoteId: null,
    gitOrigins: [],
    linkedAgentIds: [],
    linkedAgencyIds: [],
    subprojectPaths: [],
    linesCount: 0,
    tasksCount: 0,
    lastActivityAt: twoDaysAgoIso,
    createdAt: twoDaysAgoIso,
    updatedAt: twoDaysAgoIso,
  },
];

mock.module('@/client/lilka/lib/routePrefetch', () => ({ prefetchRouteChunk: noop }));
mock.module('@/client/lilka/contexts/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: false, isLoading: false, isAuthEnabled: false }),
}));
mock.module('@/client/lilka/components/molecules/Toast/ToastProvider', () => ({
  useAppToast: () => ({ success: toastSuccess, error: toastError, info: noop }),
}));
mock.module('@/client/lilka/components/shells/WorkspaceShell', () => ({
  WorkspaceShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
mock.module('@/client/lilka/components/shells/ContentShell', () => ({
  ContentShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
mock.module('@/client/lilka/layouts/AutoUpdateNotice/HomeUpdateButton', () => ({
  HomeUpdateButton: () => null,
}));
mock.module('@/client/lilka/features/home/HomePage', () => ({ HomePage: () => <div data-testid="home-chat-view">Home</div> }));
mock.module('@/client/lilka/features/home/LilkagentSettings', () => ({
  LilkagentSettings: ({ onBackToChat }: { onBackToChat?: () => void }) => (
    <div data-testid="lilkagent-settings-view">
      <span>LilkagentSettings</span>
      <button type="button" data-testid="mock-back-to-chat" onClick={onBackToChat}>
        Back to chat
      </button>
    </div>
  ),
}));
mock.module('@/client/lilka/features/ambient-capture/GlobalCapturesView', () => ({ GlobalCapturesView: () => <div>Captures</div> }));
mock.module('@/client/lilka/features/usage/UsageView', () => ({ UsageView: () => <div>Usage</div> }));
mock.module('@/client/lilka/features/console/ConsolePage', () => ({ ConsoleContent: () => <div>Console</div> }));
mock.module('@/client/lilka/features/settings/SettingsPage', () => ({ SettingsContent: () => <div>Settings</div> }));
mock.module('@/client/lilka/features/console/views/MarketView/MarketView', () => ({ MarketView: () => <div>Market</div> }));
mock.module('@/client/lilka/hooks/useProjects', () => ({
  useProjects: () => ({
    projects: fixtureProjects,
    isLoading: false,
    isError: false,
    error: null,
    refetch: noop,
    create: { mutate: createMutateMock },
  }),
}));
mock.module('@/client/lilka/features/projects/sync/ProjectSyncOrchestrator', () => ({
  projectSyncOrchestrator: { importRemoteProjects: noop, markDirtyAndSchedule: noop },
}));
mock.module('@/client/lilka/service', () => ({
  apiTrpcClient: {},
  trpcClient: {},
  trpc: {
    useUtils: () => ({
      projectRouter: {
        queryProjects: { invalidate: noop },
        queryProjectById: { prefetch: noop, invalidate: noop },
        getProjectSyncState: { prefetch: noop },
      },
      agentRouter: { queryAgentsByIds: { invalidate: noop }, queryAgentsByProject: { invalidate: noop } },
      lineRouter: { queryLinesByIds: { invalidate: noop }, queryLinesByProject: { invalidate: noop } },
      conversationRouter: { queryConversations: { invalidate: noop } },
      taskRouter: { queryTasks: { invalidate: noop } },
      harnessRouter: { status: { invalidate: noop } },
    }),
    notificationRouter: {
      queryProjectActivity: {
        useQuery: () => ({
          data: {
            unreadTotal: 4,
            projects: [{ projectId: 'proj-beta', runningConversations: 1, runningTasks: 1, unreadCount: 4 }],
          },
          isLoading: false,
        }),
      },
    },
    projectRouter: {
      readProjectsCatalog: {
        useQuery: () => ({
          data: {
            version: 1,
            projects: [
              { id: 'proj-alpha', name: 'Alpha Workspace', path: '/Users/dev/Documents/Work/Projects/alpha', subprojects: ['packages/web', 'packages/api'] },
            ],
          },
        }),
      },
    },
    harnessRouter: {
      initialize: {
        useMutation: () => ({
          mutateAsync: initializeHarnessMock,
        }),
      },
    },
  },
}));

const browser = new Window();
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  HTMLElement: browser.HTMLElement,
  HTMLInputElement: browser.HTMLInputElement,
  Node: browser.Node,
  MouseEvent: browser.MouseEvent,
  Event: browser.Event,
  localStorage: browser.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
});

const { createRoot } = await import('react-dom/client');
const { ProjectsListLayout } = await import('@/client/lilka/features/projects/ProjectsListLayout');
const { writeProjectLastLocation } = await import('@/client/lilka/lib/projectWorkspaceStorage');

let root: Root;
let container: HTMLDivElement;

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location-probe">{`${location.pathname}${location.search}`}</output>;
}

describe('projectsListHelpers', () => {
  it('shortens home and deep paths cleanly while keeping .agents/ clear', () => {
    expect(shortenProjectPath('/Users/dev/.agents')).toBe('~/.agents/');
    expect(shortenProjectPath('/Users/dev/Documents/Work/Projects/lilka')).toBe('~/…/Projects/lilka');
    expect(shortenProjectPath('/Users/dev/work/beta')).toBe('~/work/beta');
    expect(shortenProjectPath('/opt/org/team/repo/api')).toBe('/…/repo/api');
    expect(shortenProjectPath(null)).toBeNull();
  });

  it('formats scope with short path, .agents/, and subprojects count', () => {
    const scope = formatProjectScope(fixtureProjects[0]!);
    expect(scope.label).toBe('~/…/Projects/alpha · .agents/ · 2 subprojects');
    expect(scope.hasDotAgents).toBe(true);
    expect(scope.subprojects).toEqual(['packages/web', 'packages/api']);

    const dedicatedScope = formatProjectScope(fixtureProjects[1]!);
    expect(dedicatedScope.label).toBe('~/work/beta · ~/.agents/');
  });

  it('groups Pinned and Active at top and searches across subprojects and paths', () => {
    const activity = new Map([['proj-beta', { projectId: 'proj-beta', runningConversations: 1, runningTasks: 0, runningCount: 1, unreadCount: 2 }]]);
    const grouped = buildGroupedProjects({
      projects: fixtureProjects,
      activityByProjectId: activity,
      pinnedIds: new Set(['proj-gamma']),
      query: '',
    });
    expect(grouped.pinned.map((item) => item.project.id)).toEqual(['proj-gamma']);
    expect(grouped.active.map((item) => item.project.id)).toEqual(['proj-beta']);
    expect(grouped.other.map((item) => item.project.id)).toEqual(['proj-alpha']);

    const bySubproject = buildGroupedProjects({
      projects: fixtureProjects,
      activityByProjectId: activity,
      pinnedIds: new Set(),
      query: 'packages/api',
    });
    expect(bySubproject.total).toBe(1);
    expect(bySubproject.other[0]!.project.id).toBe('proj-alpha');
  });
});

describe('ProjectsListLayout', () => {
  beforeEach(() => {
    browser.localStorage.clear();
    toastSuccess.mockClear();
    toastError.mockClear();
    createMutateMock.mockClear();
    initializeHarnessMock.mockClear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    browser.localStorage.clear();
  });

  it('renders activity, short scope, running/unread indicators, and groups Active at top', async () => {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={['/projects']}>
          <ProjectsListLayout />
          <LocationProbe />
        </MemoryRouter>,
      ),
    );

    // Active section appears at top because proj-beta has running + unread activity
    const activeSection = container.querySelector('[data-testid="projects-section-active"]');
    expect(activeSection).not.toBeNull();
    expect(activeSection?.querySelector('[data-testid="project-card-proj-beta"]')).not.toBeNull();
    expect(activeSection?.querySelector('[data-testid="project-card-running-proj-beta"]')).not.toBeNull();
    expect(activeSection?.querySelector('[data-testid="project-card-unread-proj-beta"]')?.textContent).toBe('4');

    // Card signals: short path + .agents/ + subprojects, and lines · tasks activity
    expect(container.querySelector('[data-testid="project-card-scope-proj-alpha"]')?.textContent).toBe('~/…/Projects/alpha · .agents/ · 2 subprojects');
    expect(container.querySelector('[data-testid="project-card-activity-proj-alpha"]')?.textContent).toContain('2 lines · 5 tasks');
    expect(container.querySelector('[data-testid="project-card-scope-proj-beta"]')?.textContent).toBe('~/work/beta · ~/.agents/');
    expect(container.querySelector('[data-testid="project-card-activity-proj-beta"]')?.textContent).toContain('1 line · 3 tasks');
  });

  it('supports pinning into the Pinned section, toggling Grid | List, and searching', async () => {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={['/projects']}>
          <ProjectsListLayout />
          <LocationProbe />
        </MemoryRouter>,
      ),
    );

    // Pin Gamma Notes
    const pinBtn = container.querySelector<HTMLButtonElement>('[data-testid="project-action-pin-proj-gamma"]')!;
    await act(async () => pinBtn.click());

    const pinnedSection = container.querySelector('[data-testid="projects-section-pinned"]');
    expect(pinnedSection?.querySelector('[data-testid="project-card-proj-gamma"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="project-card-proj-gamma"]')?.getAttribute('data-pinned')).toBe('true');

    // Toggle to List view and verify persistence
    const listToggle = container.querySelector<HTMLButtonElement>('[data-testid="projects-view-list"]')!;
    await act(async () => listToggle.click());
    expect(listToggle.getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('[data-testid="project-card-proj-alpha"]')?.getAttribute('data-view-mode')).toBe('list');
    expect(browser.localStorage.getItem('lilka:projects:viewMode')).toBe('list');

    // Search filters by subproject path
    const searchInput = container.querySelector<HTMLInputElement>('input[placeholder*="Search projects"]')!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')!.set!;
      setter.call(searchInput, 'packages/web');
      searchInput.dispatchEvent(new browser.Event('input', { bubbles: true }));
    });
    expect(container.querySelector('[data-testid="project-card-proj-alpha"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="project-card-proj-beta"]')).toBeNull();
  });

  it('resumes last active tab/thread from card/open action and navigates to Harness from gear shortcut', async () => {
    writeProjectLastLocation('proj-alpha', '/projects/proj-alpha/work', '?conversation=conv-99');

    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={['/projects']}>
          <ProjectsListLayout />
          <LocationProbe />
        </MemoryRouter>,
      ),
    );

    const openBtn = container.querySelector<HTMLButtonElement>('[data-testid="project-action-open-proj-alpha"]')!;
    await act(async () => openBtn.click());
    expect(container.querySelector('[data-testid="location-probe"]')?.textContent).toBe('/projects/proj-alpha/work?conversation=conv-99');

    const harnessBtn = container.querySelector<HTMLButtonElement>('[data-testid="project-action-harness-proj-beta"]')!;
    await act(async () => harnessBtn.click());
    expect(container.querySelector('[data-testid="location-probe"]')?.textContent).toBe('/projects/proj-beta/harness/resources/agents');
  });

  it('clearly exposes the + Folder / .agents action and initializes .agents/ when selected', async () => {
    createMutateMock.mockImplementation((_payload: unknown, opts?: any) => {
      opts?.onSuccess?.({
        id: 'proj-new',
        name: 'New Repo',
        localFolderPath: '/Users/dev/new-repo',
        harnessAdoptionStatus: 'absent',
        harnessDiscovery: null,
      });
    });

    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={['/projects']}>
          <ProjectsListLayout />
          <LocationProbe />
        </MemoryRouter>,
      ),
    );

    const addBtn = container.querySelector<HTMLButtonElement>('[data-testid="projects-add-button"]')!;
    expect(addBtn.textContent).toContain('.agents');
    await act(async () => addBtn.click());

    const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('form input[type="text"], form input:not([type])'));
    const nameInput = inputs[0]!;
    const folderInput = inputs[1]!;
    const initCheckbox = document.querySelector<HTMLInputElement>('form input[type="checkbox"]')!;
    expect(initCheckbox.disabled).toBe(true);

    const setter = Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(nameInput, 'New Repo');
      nameInput.dispatchEvent(new browser.Event('input', { bubbles: true }));
      setter.call(folderInput, '/Users/dev/new-repo');
      folderInput.dispatchEvent(new browser.Event('input', { bubbles: true }));
    });
    expect(initCheckbox.disabled).toBe(false);

    await act(async () => {
      initCheckbox.click();
    });

    const submitBtn = document.querySelector<HTMLButtonElement>('form button[type="submit"]')!;
    await act(async () => submitBtn.click());

    expect(createMutateMock).toHaveBeenCalledTimes(1);
    expect(initializeHarnessMock).toHaveBeenCalledWith({ projectId: 'proj-new' });
    expect(container.querySelector('[data-testid="location-probe"]')?.textContent).toBe('/projects/proj-new/work');
  });

  it('exposes a dedicated settings button exclusively on the Lil K-agent sidebar item and opens its configuration view', async () => {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={['/projects']}>
          <ProjectsListLayout />
          <LocationProbe />
        </MemoryRouter>,
      ),
    );

    const sidebar = container.querySelector('aside.lk-projects-sidebar')!;
    const lilkagentSettingsButtons = sidebar.querySelectorAll<HTMLButtonElement>('[data-testid="sidebar-lilkagent-settings"]');
    expect(lilkagentSettingsButtons).toHaveLength(1);

    const gearBtn = lilkagentSettingsButtons[0]!;
    expect(gearBtn.getAttribute('aria-label')).toBe('Configure Lil K-agent');
    // Must not collide with the global Settings nav button selector.
    const exactGlobalSettingsButtons = [...sidebar.querySelectorAll<HTMLButtonElement>('button')].filter(
      (btn) => btn.getAttribute('aria-label') === 'Settings',
    );
    expect(exactGlobalSettingsButtons).toHaveLength(1);

    // Clicking the gear opens Lil K-agent settings directly under the Home hub route.
    await act(async () => gearBtn.click());
    expect(container.querySelector('[data-testid="location-probe"]')?.textContent).toBe('/projects?view=home&section=lilkagent');
    expect(container.querySelector('[data-testid="lilkagent-settings-view"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="home-chat-view"]')).toBeNull();
    expect(gearBtn.getAttribute('aria-current')).toBe('page');

    const homeBtn = [...sidebar.querySelectorAll<HTMLButtonElement>('button')].find((btn) => btn.getAttribute('aria-label') === 'Lil K-agent')!;
    expect(homeBtn.getAttribute('aria-current')).toBeNull();

    // Clicking the Lil K-agent primary item returns to the Home chat view.
    await act(async () => homeBtn.click());
    expect(container.querySelector('[data-testid="location-probe"]')?.textContent).toBe('/projects?view=home');
    expect(container.querySelector('[data-testid="home-chat-view"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="lilkagent-settings-view"]')).toBeNull();
    expect(homeBtn.getAttribute('aria-current')).toBe('page');
    expect(gearBtn.getAttribute('aria-current')).toBeNull();

    // Back-to-chat callback inside LilkagentSettings also returns to Home chat.
    await act(async () => gearBtn.click());
    expect(container.querySelector('[data-testid="lilkagent-settings-view"]')).not.toBeNull();
    const backBtn = container.querySelector<HTMLButtonElement>('[data-testid="mock-back-to-chat"]')!;
    await act(async () => backBtn.click());
    expect(container.querySelector('[data-testid="location-probe"]')?.textContent).toBe('/projects?view=home');
    expect(container.querySelector('[data-testid="home-chat-view"]')).not.toBeNull();
  });
});
