import { describe, expect, it } from 'bun:test';
import { act } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { ToastProvider } from '@/client/lilka/components/molecules/Toast/ToastProvider';
import { AuthProvider } from '@/client/lilka/contexts/AuthContext';
import { WorkspaceChromeProvider } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { ActiveProjectProvider } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { HarnessLayout } from '@/client/lilka/features/projects/harness/HarnessLayout';
import { createWorkBrowserBookmark } from '@/client/lilka/features/projects/views/browser/workBrowserFavoritesStorage';
import { renderWithProviders, type TrpcHandlerMap, useClientDom } from '../../../harnesses/client-dom.harness';

const PROJECT_ID = 'proj-harness-1';
const NOW = '2026-12-16T00:00:00.000Z';

function makeHarnessProject(overrides: Record<string, unknown> = {}) {
  return {
    id: PROJECT_ID,
    name: 'Atlas Core',
    emoji: null,
    description: 'Core orchestration project',
    localFolderPath: '/workspace/atlas-core',
    workspaceKind: 'single_repository' as const,
    gitRepositories: ['/workspace/atlas-core'],
    harnessRepositoryPath: null as string | null,
    orphanedHarnessPath: null as string | null,
    harnessAdoptionStatus: 'adopted' as const,
    harnessSharingEnabled: true,
    harnessDiscovery: null,
    recordingsTtlDays: null,
    systemOneSettings: null,
    ownerId: null,
    remoteId: null,
    gitOrigins: [],
    linkedAgentIds: ['agent-1'],
    linkedAgencyIds: ['line-1'],
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeHarnessTrpcHandlers(overrides: TrpcHandlerMap = {}): TrpcHandlerMap {
  const project = makeHarnessProject();
  return {
    'projectRouter.queryProjectById': () => project,
    'projectRouter.queryProjects': () => [project],
    'projectRouter.getProjectSyncState': () => ({
      remoteId: null,
      syncEnabled: false,
    }),
    'projectRouter.listSubprojects': () => [],
    'projectRouter.listProjectFolderCandidates': () => [
      {
        name: 'packages/api',
        relativePath: 'packages/api',
        absolutePath: '/workspace/atlas-core/packages/api',
        hasDotAgents: true,
        isRegisteredSubproject: false,
        isControlFolder: false,
      },
    ],
    'projectRouter.updateProject': (input: Record<string, unknown>) => ({
      ...project,
      ...input,
    }),
    'projectRouter.setSubprojects': () => ({ ok: true }),
    'harnessRouter.status': () => ({
      configured: true,
      harnessMode: 'embedded',
      harnessPath: '/workspace/atlas-core/.agents',
      error: null,
      reconciliation: { acpBindings: [] },
    }),
    'harnessRouter.ensureSharingFromDisk': () => ({ adopted: false }),
    'harnessRouter.setHarnessRepository': () => ({ orphanedHarnessPath: null }),
    'agentRouter.queryAgentsByIds': () => [
      {
        id: 'agent-1',
        name: 'Release Engineer',
        description: 'Handles release verification',
        type: 'standard',
        acpProvider: null,
        executionSequence: null,
        model: null,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    'agentRouter.queryAgentsByProject': () => [
      {
        id: 'agent-1',
        name: 'Release Engineer',
        description: 'Handles release verification',
        type: 'standard',
        acpProvider: null,
        executionSequence: null,
        model: null,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    'lineRouter.queryLinesByIds': () => [
      {
        id: 'line-1',
        name: 'Deploy Pipeline',
        description: 'Automated staged rollout',
        steps: [{ id: 'st-1', name: 'Build' }],
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    'lineRouter.queryLinesByProject': () => [
      {
        id: 'line-1',
        name: 'Deploy Pipeline',
        description: 'Automated staged rollout',
        steps: [{ id: 'st-1', name: 'Build' }],
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    'conversationRouter.queryConversations': () => [],
    'commandRouter.queryCommands': () => [],
    'taskRouter.queryTasks': () => [],
    'knowledgeLabsRouter.queryLabs': () => [],
    'localSecretRouter.listUserProjectSecrets': () => [],
    'recordingRouter.listByProject': () => [],
    'skillRouter.querySkills': () => [
      {
        id: 'skill-1',
        name: 'architecture-audit',
        description: 'Validates hexagonal module boundaries',
        scopeTier: 'project',
        subprojectPath: null,
        readOnly: false,
      },
    ],
    'skillGroupRouter.querySkillGroups': () => [],
    'hookConfigurationRouter.listDotAgentsHookPacks': () => ({
      packs: [
        {
          scope: 'project',
          slug: 'guardrails',
          definition: {
            name: 'Guardrails Pack',
            description: 'Pre-commit policy hooks',
          },
          hooks: [{ slug: 'lint-check', event: 'pre_tool_use' }],
        },
      ],
    }),
    'triggerRouter.queryTriggers': () => [
      {
        id: 'trig-1',
        name: 'Nightly Regression Sweep',
        type: 'cron',
        enabled: true,
        cronExpression: '0 3 * * *',
        projectId: PROJECT_ID,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    'toolRouter.listScopedTools': () => ({
      packs: [
        {
          scope: 'project',
          slug: 'ci-tools',
          definition: {
            name: 'CI Tools',
            description: 'Build and release helpers',
          },
        },
      ],
      tools: [
        {
          scope: 'project',
          slug: 'run-smoke',
          packSlug: 'ci-tools',
          definition: {
            name: 'run-smoke',
            display_name: 'Run Smoke Suite',
            description: 'Executes release smoke checks',
          },
        },
      ],
    }),
    'memoryRouter.listMemoryDirectoryTree': () => ({
      entries: [
        {
          name: 'memory.md',
          relativePath: 'memory.md',
          isDirectory: false,
          size: 128,
        },
      ],
    }),
    'memoryRouter.readMemoryFile': () => ({
      relativePath: 'memory.md',
      content: '# Atlas Memory\nAlways run biome before release.',
      size: 48,
    }),
    'memoryRouter.readMemoryPolicy': () => ({
      maxInjectedBytes: 16_000,
      alwaysIncludePrincipal: true,
    }),
    'memoryRouter.buildMemoryContext': () => ({
      text: '# Atlas Memory',
      bytes: 14,
      files: ['memory.md'],
    }),
    'userSettingsRouter.queryUserSettings': () => ({
      id: 'settings-1',
      localDisplayName: 'QA Lead',
    }),
    'evalRouter.queryProposals': () => [],
    'evalRouter.listSuites': () => [],
    'evalRouter.listRuns': () => [],
    'evalRouter.listCombinedSignals': () => [],
    ...overrides,
  };
}

function PathProbe() {
  const { pathname } = useLocation();
  return <output data-testid="harness-path">{pathname}</output>;
}

function HarnessTestApp() {
  return (
    <AuthProvider>
      <ToastProvider>
        <WorkspaceChromeProvider>
          <PathProbe />
          <Routes>
            <Route
              path="/projects/:projectId/harness/*"
              element={
                <ActiveProjectProvider>
                  <HarnessLayout />
                </ActiveProjectProvider>
              }
            />
          </Routes>
        </WorkspaceChromeProvider>
      </ToastProvider>
    </AuthProvider>
  );
}

function findExplorerButton(container: HTMLElement, label: string): HTMLButtonElement | undefined {
  const explorer = container.querySelector('[data-harness-explorer]');
  if (!explorer) return undefined;
  return [...explorer.querySelectorAll<HTMLButtonElement>('button')].find((button) => {
    const firstSpan = button.querySelector('span');
    return firstSpan?.textContent?.trim() === label || button.textContent?.trim().startsWith(label);
  });
}

describe('Harness navigation, sections, .agents/ sync, and legacy redirects', () => {
  useClientDom();

  it('navigates across all 9 harness sections (agents, lines, skills, hooks, triggers, tools, memories, browser, general) via HarnessSectionExplorer', async () => {
    const view = await renderWithProviders(<HarnessTestApp />, {
      route: `/projects/${PROJECT_ID}/harness/resources/agents`,
      trpcHandlers: makeHarnessTrpcHandlers(),
    });

    // 1. Agents section + 4 grouped uppercase monochrome sidebar subsections
    await view.waitFor(() => {
      expect(view.container.querySelector('[data-testid="harness-path"]')?.textContent).toBe(`/projects/${PROJECT_ID}/harness/resources/agents`);
      expect(view.container.textContent).toContain('Release Engineer');
      expect(view.container.textContent).toContain('.agents/agents/');
    });
    expect(findExplorerButton(view.container, 'Agents')?.getAttribute('aria-pressed')).toBe('true');
    const sidebarGroupIds = [...view.container.querySelectorAll('[data-harness-sidebar-group]')].map((el) => el.getAttribute('data-harness-sidebar-group'));
    expect(sidebarGroupIds).toEqual(['orchestration', 'context-memory', 'extensions', 'operations']);
    expect(view.container.querySelector('[data-harness-scope-pill="true"]')?.textContent).toContain('.agents/agents/');

    // 2. Lines section
    const linesBtn = findExplorerButton(view.container, 'Lines');
    expect(linesBtn).toBeDefined();
    await view.click(linesBtn!);
    await view.waitFor(() => {
      expect(view.container.querySelector('[data-testid="harness-path"]')?.textContent).toBe(`/projects/${PROJECT_ID}/harness/resources/lines`);
      expect(view.container.textContent).toContain('Deploy Pipeline');
      expect(view.container.textContent).toContain('.agents/lines/');
    });

    // 3. Skills section
    const skillsBtn = findExplorerButton(view.container, 'Skills');
    expect(skillsBtn).toBeDefined();
    await view.click(skillsBtn!);
    await view.waitFor(() => {
      expect(view.container.querySelector('[data-testid="harness-path"]')?.textContent).toBe(`/projects/${PROJECT_ID}/harness/resources/skills`);
      expect(view.container.textContent).toContain('architecture-audit');
      expect(view.container.textContent).toContain('.agents/skills/');
    });

    // 4. Hooks section
    const hooksBtn = findExplorerButton(view.container, 'Hooks');
    expect(hooksBtn).toBeDefined();
    await view.click(hooksBtn!);
    await view.waitFor(() => {
      expect(view.container.querySelector('[data-testid="harness-path"]')?.textContent).toBe(`/projects/${PROJECT_ID}/harness/resources/hooks`);
      expect(view.container.textContent).toContain('Guardrails Pack');
      expect(view.container.textContent).toContain('.agents/hooks/');
    });

    // 5. Triggers section
    const triggersBtn = findExplorerButton(view.container, 'Triggers');
    expect(triggersBtn).toBeDefined();
    await view.click(triggersBtn!);
    await view.waitFor(() => {
      expect(view.container.querySelector('[data-testid="harness-path"]')?.textContent).toBe(`/projects/${PROJECT_ID}/harness/resources/triggers`);
      expect(view.container.textContent).toContain('Nightly Regression Sweep');
      expect(view.container.textContent).toContain('.agents/triggers/');
    });

    // 6. Tools section
    const toolsBtn = findExplorerButton(view.container, 'Tools');
    expect(toolsBtn).toBeDefined();
    await view.click(toolsBtn!);
    await view.waitFor(() => {
      expect(view.container.querySelector('[data-testid="harness-path"]')?.textContent).toBe(`/projects/${PROJECT_ID}/harness/resources/tools`);
      expect(view.container.textContent).toContain('CI Tools');
      expect(view.container.textContent).toContain('.agents/tools/');
    });

    // 7. Memories section
    const memoriesBtn = findExplorerButton(view.container, 'Memories');
    expect(memoriesBtn).toBeDefined();
    await view.click(memoriesBtn!);
    await view.waitFor(() => {
      expect(view.container.querySelector('[data-testid="harness-path"]')?.textContent).toBe(`/projects/${PROJECT_ID}/harness/resources/memories`);
      expect(view.container.querySelector('[data-memory-workspace="project"]')).not.toBeNull();
      expect(view.container.textContent).toContain('.agents/memories/');
    });

    // 8. Browser section
    const browserBtn = findExplorerButton(view.container, 'Browser');
    expect(browserBtn).toBeDefined();
    await view.click(browserBtn!);
    await view.waitFor(() => {
      expect(view.container.querySelector('[data-testid="harness-path"]')?.textContent).toBe(`/projects/${PROJECT_ID}/harness/resources/browser`);
      expect(view.container.querySelector('[role="status"]')).not.toBeNull();
    });

    // 9. General (Settings) section
    const generalBtn = findExplorerButton(view.container, 'Settings');
    expect(generalBtn).toBeDefined();
    await view.click(generalBtn!);
    await view.waitFor(() => {
      expect(view.container.querySelector('[data-testid="harness-path"]')?.textContent).toBe(`/projects/${PROJECT_ID}/harness/resources/general`);
      expect(view.container.textContent).toContain('/workspace/atlas-core/.agents');
    });
  });

  it('renames Tasks, renders counts including 0 for all main sections (including Browser), and pins only Settings to the bottom footer', async () => {
    const view = await renderWithProviders(<HarnessTestApp />, {
      route: `/projects/${PROJECT_ID}/harness/resources/agents`,
      trpcHandlers: makeHarnessTrpcHandlers(),
    });

    await view.waitFor(() => {
      expect(findExplorerButton(view.container, 'Agents')?.querySelector('[data-section-count]')?.textContent).toBe('1');
      expect(findExplorerButton(view.container, 'Tools')?.querySelector('[data-section-count]')?.textContent).toBe('1');
    });

    // Tasks label renamed (never "Tasks and runs")
    expect(findExplorerButton(view.container, 'Tasks')).toBeDefined();
    expect(findExplorerButton(view.container, 'Tasks and runs')).toBeUndefined();

    // Countable sections with 0 items still show a "0" badge
    for (const emptyLabel of ['Tasks', 'Conversations', 'Commands', 'Knowledge', 'Secrets', 'Recordings', 'Evals', 'Browser']) {
      const btn = findExplorerButton(view.container, emptyLabel);
      expect(btn).toBeDefined();
      expect(btn?.querySelector('[data-section-count]')?.textContent).toBe('0');
    }

    // Populated sections show exact counts
    expect(findExplorerButton(view.container, 'Lines')?.querySelector('[data-section-count]')?.textContent).toBe('1');
    expect(findExplorerButton(view.container, 'Memories')?.querySelector('[data-section-count]')?.textContent).toBe('1');
    expect(findExplorerButton(view.container, 'Skills')?.querySelector('[data-section-count]')?.textContent).toBe('1');
    expect(findExplorerButton(view.container, 'Hooks')?.querySelector('[data-section-count]')?.textContent).toBe('1');
    expect(findExplorerButton(view.container, 'Triggers')?.querySelector('[data-section-count]')?.textContent).toBe('1');

    // Footer contains ONLY Settings (no count badge)
    const footer = view.container.querySelector('[data-harness-explorer-footer="true"]');
    expect(footer).not.toBeNull();
    const footerButtons = [...(footer?.querySelectorAll('button') ?? [])];
    expect(footerButtons).toHaveLength(1);
    expect(footerButtons[0]?.textContent?.trim()).toBe('Settings');
    expect(footerButtons[0]?.querySelector('[data-section-count]')).toBeNull();

    // Browser stays in the main list and updates live when a bookmark is created
    await act(async () => {
      createWorkBrowserBookmark(PROJECT_ID, 'Atlas Status', 'https://status.atlas.dev');
    });
    await view.waitFor(() => {
      expect(findExplorerButton(view.container, 'Browser')?.querySelector('[data-section-count]')?.textContent).toBe('1');
    });
  });

  it('displays .agents/ sync status, applies dedicated harness control folder, registers discovered subprojects, and saves project settings', async () => {
    let projectState = makeHarnessProject();
    let subprojects: Array<{ path: string; name: string }> = [];
    let harnessMode: 'embedded' | 'dedicated' = 'embedded';
    let harnessPath = '/workspace/atlas-core/.agents';

    const view = await renderWithProviders(<HarnessTestApp />, {
      route: `/projects/${PROJECT_ID}/harness/resources/general`,
      trpcHandlers: makeHarnessTrpcHandlers({
        'projectRouter.queryProjectById': () => ({ ...projectState }),
        'projectRouter.listSubprojects': () => [...subprojects],
        'projectRouter.listProjectFolderCandidates': () => [
          {
            name: 'packages/api',
            relativePath: 'packages/api',
            absolutePath: '/workspace/atlas-core/packages/api',
            hasDotAgents: true,
            isRegisteredSubproject: subprojects.some((s) => s.path === 'packages/api'),
            isControlFolder: projectState.harnessRepositoryPath === '/workspace/atlas-core/packages/api',
          },
        ],
        'projectRouter.setSubprojects': (input: { subprojects: Array<{ path: string; name: string }> }) => {
          subprojects = [...input.subprojects];
          return { ok: true };
        },
        'projectRouter.updateProject': (input: { name?: string; description?: string | null }) => {
          projectState = {
            ...projectState,
            ...(input.name ? { name: input.name } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
          };
          return { ...projectState, orphanedHarnessPath: null };
        },
        'harnessRouter.status': () => ({
          configured: true,
          harnessMode,
          harnessPath,
          error: null,
          reconciliation: {
            acpBindings: [{ id: 'acp-codex', label: 'Codex', localId: null }],
          },
        }),
        'harnessRouter.setHarnessRepository': (input: { repositoryPath: string | null }) => {
          projectState = {
            ...projectState,
            harnessRepositoryPath: input.repositoryPath,
          };
          harnessMode = input.repositoryPath ? 'dedicated' : 'embedded';
          harnessPath = input.repositoryPath ? `${input.repositoryPath}/.agents` : '/workspace/atlas-core/.agents';
          return { orphanedHarnessPath: '/workspace/atlas-core/.agents' };
        },
      }),
    });

    // Wait for .agents/ sync status, embedded path, ACP binding warning, and discovered subproject.
    await view.waitFor(() => {
      expect(view.container.textContent).toContain('/workspace/atlas-core/.agents');
      expect(view.container.textContent).toContain('packages/api/.agents');
    });

    // 1. Register discovered subproject via button click -> triggers setSubprojects and updates registered list.
    const registerBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((btn) => /register|registrar/i.test(btn.textContent ?? ''));
    expect(registerBtn).toBeDefined();
    await view.click(registerBtn!);

    await view.waitFor(() => {
      expect(view.trpcCalls.some((c) => c.path === 'projectRouter.setSubprojects')).toBe(true);
      expect(subprojects).toEqual([{ path: 'packages/api', name: 'packages/api' }]);
    });

    // 2. Link a dedicated .agents/ control folder -> triggers setHarnessRepository and surfaces orphaned harness warning.
    const harnessRepoInput = view.container.querySelector<HTMLInputElement>('input[id$="-harness-repo"]');
    expect(harnessRepoInput).not.toBeNull();
    await view.type(harnessRepoInput!, '/workspace/shared-harness');

    const applyControlBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((btn) =>
      /apply|aplicar|use folder|link/i.test(btn.textContent ?? ''),
    );
    expect(applyControlBtn).toBeDefined();
    await view.click(applyControlBtn!);

    await view.waitFor(() => {
      expect(view.trpcCalls.some((c) => c.path === 'harnessRouter.setHarnessRepository')).toBe(true);
      expect(view.container.textContent).toContain('/workspace/shared-harness/.agents');
    });

    // 3. Edit project name and click the header Save Changes button -> triggers updateProject mutation.
    const nameInput = view.container.querySelector<HTMLInputElement>('input[id$="-name"]');
    expect(nameInput).not.toBeNull();
    await view.type(nameInput!, 'Atlas Core Renamed');

    const saveBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((btn) => /save changes|salvar/i.test(btn.textContent ?? ''));
    expect(saveBtn).toBeDefined();
    await view.click(saveBtn!);

    await view.waitFor(() => {
      expect(view.trpcCalls.some((c) => c.path === 'projectRouter.updateProject' && (c.input as { name?: string })?.name === 'Atlas Core Renamed')).toBe(true);
    });
  });

  it('redirects legacy harness routes (settings/system-one, overview, sharing, workshop/:type/:id/:section, harness-evals) to canonical paths', async () => {
    const cases: Array<{ from: string; expected: string }> = [
      {
        from: `/projects/${PROJECT_ID}/harness/settings/system-one`,
        expected: `/projects/${PROJECT_ID}/harness/resources/general`,
      },
      {
        from: `/projects/${PROJECT_ID}/harness/resources/sharing`,
        expected: `/projects/${PROJECT_ID}/harness/resources/general`,
      },
      {
        from: `/projects/${PROJECT_ID}/harness/overview`,
        expected: `/projects/${PROJECT_ID}/harness/resources/agents`,
      },
      {
        from: `/projects/${PROJECT_ID}/harness/workshop/lines/line-1/flow`,
        expected: `/projects/${PROJECT_ID}/harness/resources/lines/line-1/flow`,
      },
      {
        from: `/projects/${PROJECT_ID}/harness/harness-evals`,
        expected: `/projects/${PROJECT_ID}/harness/resources/evals`,
      },
    ];

    for (const entry of cases) {
      const view = await renderWithProviders(<HarnessTestApp />, {
        route: entry.from,
        trpcHandlers: makeHarnessTrpcHandlers({
          'lineRouter.queryLineById': () => ({
            id: 'line-1',
            name: 'Deploy Pipeline',
            description: 'Automated staged rollout',
            entryStepId: null,
            steps: [],
            variables: [],
            rules: [],
            createdAt: NOW,
            updatedAt: NOW,
          }),
          'stationRouter.queryStationsByLine': () => [],
          'agentRouter.queryAgents': () => [],
          'lineRouter.queryLines': () => [],
        }),
      });

      await view.waitFor(() => {
        expect(view.container.querySelector('[data-testid="harness-path"]')?.textContent).toBe(entry.expected);
      });

      await view.unmount();
    }
  });

  it('opens Agent and Line in the unified full-bleed focused editor without Runs/Versions tabs and returns to catalog', async () => {
    const lineRecord = {
      id: 'line-1',
      projectId: PROJECT_ID,
      name: 'Deploy Pipeline',
      description: 'Automated staged rollout',
      entryStepId: 'st-1',
      continuousLoop: false,
      steps: [{ id: 'st-1', name: 'Build', agentId: 'agent-1', parentId: null }],
      variables: [],
      rules: [],
      createdAt: NOW,
      updatedAt: NOW,
    };

    const view = await renderWithProviders(<HarnessTestApp />, {
      route: `/projects/${PROJECT_ID}/harness/resources/agents`,
      trpcHandlers: makeHarnessTrpcHandlers({
        'lineRouter.queryLineById': () => lineRecord,
        'lineRouter.queryLinesByProject': () => [lineRecord],
        'stationRouter.queryStationsByLine': () => [{ id: 'st-1', name: 'Build', agentId: 'agent-1', parentId: null, allowedNextStepIds: [] }],
        'agentRouter.queryAgents': () => [],
        'lineRouter.queryLines': () => [lineRecord],
        'hookConfigurationRouter.listDotAgentsHookPacks': () => ({ packs: [] }),
        'hookConfigurationRouter.getAgentHookAssignments': () => ({ packSlugs: [] }),
      }),
    });

    await view.waitFor(() => {
      expect(view.container.querySelector('[data-harness-view="catalog"]')).not.toBeNull();
      expect(view.container.textContent).toContain('Release Engineer');
    });

    const agentRow = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((btn) => btn.textContent?.includes('Release Engineer'));
    expect(agentRow).toBeDefined();
    await view.click(agentRow!);

    await view.waitFor(() => {
      expect(view.container.querySelector('[data-harness-compact-bar="true"]')).not.toBeNull();
      expect(view.container.querySelector('[data-harness-view="editor"]')).not.toBeNull();
      expect(view.container.querySelector('[data-harness-scope-pill="true"]')?.textContent).toContain('.agents/agents/');
    });

    const agentTabs = [...view.container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent?.trim());
    expect(agentTabs).toEqual(['Overview', 'Prompt', 'Identity', 'Hooks', 'Capabilities']);
    expect(agentTabs).not.toContain('Runs');

    const agentCompactBar = view.container.querySelector('[data-harness-compact-bar="true"]');
    expect(agentCompactBar?.textContent).toContain('New');
    const agentsBackBtn = [...(agentCompactBar?.querySelectorAll('button') ?? [])].find((btn) => btn.textContent?.includes('Agents'));
    expect(agentsBackBtn).toBeDefined();
    await view.click(agentsBackBtn!);

    await view.waitFor(() => {
      expect(view.container.querySelector('[data-harness-view="catalog"]')).not.toBeNull();
    });

    const linesNavBtn = findExplorerButton(view.container, 'Lines');
    expect(linesNavBtn).toBeDefined();
    await view.click(linesNavBtn!);

    await view.waitFor(() => {
      expect(view.container.textContent).toContain('Deploy Pipeline');
    });

    const lineRow = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((btn) => btn.textContent?.includes('Deploy Pipeline'));
    expect(lineRow).toBeDefined();
    await view.click(lineRow!);

    await view.waitFor(() => {
      expect(view.container.querySelector('[data-harness-compact-bar="true"]')).not.toBeNull();
      expect(view.container.querySelector('[data-harness-view="editor"]')).not.toBeNull();
      expect(view.container.querySelector('[data-harness-scope-pill="true"]')?.textContent).toContain('.agents/lines/');
    });

    const lineTabs = await view.waitFor(() => {
      const tabs = [...view.container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent?.trim());
      expect(tabs).toEqual(['Overview', 'Details', 'Workflow', 'Participants']);
      return tabs;
    });
    expect(lineTabs).not.toContain('Runs');
    expect(lineTabs).not.toContain('Versions');

    const lineCompactBar = view.container.querySelector('[data-harness-compact-bar="true"]');
    expect(lineCompactBar?.textContent).toContain('New');
    const linesBackBtn = [...(lineCompactBar?.querySelectorAll('button') ?? [])].find((btn) => btn.textContent?.includes('Lines'));
    expect(linesBackBtn).toBeDefined();
    await view.click(linesBackBtn!);

    await view.waitFor(() => {
      expect(view.container.querySelector('[data-harness-view="catalog"]')).not.toBeNull();
    });
  });
});
