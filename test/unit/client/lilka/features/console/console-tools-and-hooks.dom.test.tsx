import { afterEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

let navigatedTo = '';

const query = <T,>(data: T) => ({ data, isLoading: false, isError: false });
const mutation = { useMutation: () => ({ mutateAsync: async () => ({}) }) };

const PROJECTS = [
  { id: 'proj-lilka', name: 'LILKA', emoji: null },
  { id: 'proj-tw', name: 'TW', emoji: null },
];

mock.module('react-router-dom', () => ({
  useNavigate: () => (path: string) => {
    navigatedTo = path;
  },
  useLocation: () => ({ pathname: '/projects', search: '?view=console' }),
  useParams: () => ({}),
  Navigate: ({ to }: { to: string }) => {
    navigatedTo = to;
    return null;
  },
}));

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({}),
    agentRouter: {
      queryAgents: {
        useQuery: () =>
          query([
            { id: 'a1', name: 'Architect', description: 'Designs systems', scopeProjectId: 'proj-lilka' },
            { id: 'a2', name: 'Global Helper', description: 'User agent', scopeProjectId: null },
          ]),
      },
      copyAgentToProject: mutation,
    },
    lineRouter: {
      queryLines: {
        useQuery: () => query([{ id: 'l1', name: 'delivery-and-verify', description: 'Main line', projectId: 'proj-lilka' }]),
      },
      copyLineToProject: mutation,
    },
    projectRouter: {
      queryProjects: { useQuery: () => query(PROJECTS) },
    },
    skillRouter: {
      querySkillCatalog: {
        useInfiniteQuery: () => ({
          ...query({
            pages: [
              {
                items: [
                  {
                    id: 's1',
                    name: 'release-check',
                    description: 'Validates release',
                    projectId: 'proj-lilka',
                    editable: true,
                    sourceType: 'local',
                    fileCount: 2,
                  },
                ],
                nextCursor: null,
              },
            ],
          }),
          hasNextPage: false,
          isFetchingNextPage: false,
          fetchNextPage: async () => {},
        }),
      },
      listSkillTools: {
        useQuery: () =>
          query([
            {
              id: 'sub:proj-lilka:packages/billing:billing-skill:audit_invoices',
              name: 'audit_invoices',
              description: 'Subproject adapted skill script',
              skillId: 's-billing',
              skillName: 'billing-skill',
              script: 'scripts/audit.ts',
              runner: 'bun',
              kind: 'skill_script',
              scope: 'subproject',
              projectId: 'proj-lilka',
              subprojectPath: 'packages/billing',
              relativePath: 'packages/billing/.agents/skills/billing-skill/tool.yaml',
              tags: ['billing'],
              requiresApproval: false,
              rawYaml: 'version: 1\ntool:\n  name: audit_invoices\n',
            },
            {
              id: 'db:s1:run_release_check',
              name: 'run_release_check',
              description: 'Adapted skill script in project',
              skillId: 's1',
              skillName: 'release-check',
              script: 'scripts/check.sh',
              runner: 'sh',
              kind: 'skill_script',
              scope: 'project',
              projectId: 'proj-lilka',
              subprojectPath: null,
              relativePath: '.agents/skills/release-check/tool.yaml',
              tags: ['release'],
              requiresApproval: true,
              rawYaml: 'version: 1\ntool:\n  name: run_release_check\n',
            },
          ]),
      },
      cloneSkillToProject: mutation,
    },
    toolRouter: {
      listGlobalToolCatalog: {
        useQuery: () =>
          query({
            tools: [
              {
                slug: 'read_file',
                packSlug: 'filesystem',
                scope: 'user',
                projectId: null,
                relativePath: '.agents/tools/filesystem/read_file.ts',
                overridesGlobal: false,
                overriddenByProject: false,
                definition: { name: 'read_file', description: 'Reads files from disk', runtime: 'in-process', readOnly: true, tags: ['fs'] },
                source: 'export default defineTool({ name: "read_file" });',
              },
            ],
            packs: [],
          }),
      },
    },
    hookConfigurationRouter: {
      listDotAgentsHookPacks: {
        useQuery: () =>
          query({
            packs: [
              {
                slug: 'lilka-hooks',
                scope: 'user',
                projectId: null,
                relativePath: '.agents/hooks/lilka-hooks/index.ts',
                overridesGlobal: false,
                overriddenByProject: false,
                definition: { name: 'Lilka Hooks', enabled: true },
                hooks: [
                  {
                    slug: 'session_context_injection',
                    packSlug: 'lilka-hooks',
                    event: 'session_start',
                    ref: 'lilka-hooks/session_context_injection',
                    scope: 'user',
                    projectId: null,
                    relativePath: '.agents/hooks/lilka-hooks/session_context_injection.ts',
                    overridesGlobal: false,
                    overriddenByProject: false,
                    definition: { name: 'Session Context Injection', description: 'Injects memory at session start', enabled: true },
                    source: 'export default defineHook({ event: "session_start" });',
                  },
                  {
                    slug: 'compact_reset_cache',
                    packSlug: 'lilka-hooks',
                    event: 'context_compression_after',
                    ref: 'lilka-hooks/compact_reset_cache',
                    scope: 'user',
                    projectId: null,
                    relativePath: '.agents/hooks/lilka-hooks/compact_reset_cache.ts',
                    overridesGlobal: false,
                    overriddenByProject: false,
                    definition: { name: 'Compact Reset Cache', description: 'Clears read cache after compaction', enabled: false },
                    source: 'export default defineHook({ event: "context_compression_after" });',
                  },
                ],
              },
            ],
            events: [],
          }),
      },
      listGlobalHookCatalog: {
        useQuery: () =>
          query({
            hooks: [
              {
                slug: 'guard_destructive_shell',
                event: 'tool_calling_before',
                ref: 'tool_calling_before/guard_destructive_shell',
                scope: 'user',
                projectId: null,
                relativePath: '.agents/hooks/tool_calling_before/guard_destructive_shell.ts',
                overridesGlobal: false,
                overriddenByProject: false,
                definition: { name: 'Guard Destructive Shell', description: 'Blocks rm -rf', enabled: true },
                source: 'export default defineHook({ event: "tool_calling_before" });',
              },
            ],
            events: [],
          }),
      },
      listScopedMemoryHooks: {
        useQuery: () =>
          query({
            hooks: [
              {
                id: 'update-history',
                event: 'Stop',
                action: 'update_work_history',
                enabled: true,
                async: false,
                scope: 'project',
                projectId: 'proj-lilka',
                subprojectPath: null,
                relativePath: '.agents/hooks/memory.yaml',
              },
            ],
          }),
      },
    },
    commandRouter: { copyCommandToProject: mutation },
    useQueries: (fn: any) =>
      fn({
        commandRouter: {
          queryCommands: ({ projectId }: { projectId: string }) =>
            query(projectId === 'proj-lilka' ? [{ id: 'c1', name: '/ship', description: 'Ship release' }] : []),
        },
        toolRouter: {
          listProjectTools: ({ projectId }: { projectId: string }) =>
            query(
              projectId === 'proj-tw'
                ? {
                    tools: [
                      {
                        slug: 'deploy_preview',
                        packSlug: 'workspace',
                        scope: 'project',
                        projectId: 'proj-tw',
                        relativePath: '.agents/tools/workspace/deploy_preview.ts',
                        overridesGlobal: false,
                        overriddenByProject: false,
                        definition: { name: 'deploy_preview', description: 'Deploys TW preview', runtime: 'sandbox', tags: ['deploy'] },
                        source: 'export default defineTool({ name: "deploy_preview" });',
                      },
                    ],
                    packs: [],
                  }
                : { tools: [], packs: [] },
            ),
        },
        customToolRouter: {
          list: ({ projectId }: { projectId: string }) =>
            query(
              projectId === 'proj-lilka'
                ? { tools: [{ ref: 'http.status', name: 'Check Status', description: 'HTTP check', executor: { type: 'http' } }] }
                : { tools: [] },
            ),
        },
        hookConfigurationRouter: {
          listDotAgentsHookPacks: () => query({ packs: [], events: [] }),
          listDotAgentsTsHooks: ({ projectId }: { projectId: string }) =>
            query(
              projectId === 'proj-lilka'
                ? {
                    hooks: [
                      {
                        slug: 'guard_destructive_shell',
                        event: 'tool_calling_before',
                        ref: 'tool_calling_before/guard_destructive_shell',
                        scope: 'project',
                        projectId: 'proj-lilka',
                        relativePath: '.agents/hooks/tool_calling_before/guard_destructive_shell.ts',
                        overridesGlobal: true,
                        overriddenByProject: false,
                        definition: { name: 'Guard Destructive Shell', description: 'Project override for shell guard', enabled: true },
                        source: 'export default defineHook({ event: "tool_calling_before" });',
                      },
                    ],
                    events: [],
                  }
                : { hooks: [], events: [] },
            ),
        },
      }),
  },
}));

mock.module('@/client/lilka/components/molecules/ProjectPickerDialog', () => ({ ProjectPickerDialog: () => null }));
mock.module('@/client/lilka/components/shells/WorkspaceShell', () => ({ WorkspaceShell: ({ children }: any) => <div>{children}</div> }));
mock.module('@/client/lilka/components/shells/ContentShell', () => ({
  ContentShell: ({ title, headerActions, children }: any) => (
    <main>
      <h1>{title}</h1>
      {headerActions}
      {children}
    </main>
  ),
}));

let browser: Window | null = null;

function setupDom() {
  browser = new Window();
  Object.assign(globalThis, { window: browser, document: browser.document, navigator: browser.navigator, IS_REACT_ACT_ENVIRONMENT: true });
  navigatedTo = '';
}

afterEach(() => {
  browser?.happyDOM.abort();
  browser = null;
});

describe('Console refactored navigation, Tools, and Hooks views', () => {
  it('renders grouped Console sidebar with INTELLIGENCE and PROVIDERS headings, live counters, and no Updates item', async () => {
    setupDom();
    const { createRoot } = await import('react-dom/client');
    const { ConsoleContent } = await import('@/client/lilka/features/console/ConsolePage');
    const container = document.createElement('div');
    const root = createRoot(container);

    try {
      await act(async () => root.render(<ConsoleContent initialSection="overview" />));
      const nav = container.querySelector('nav[data-context-nav]');
      expect(nav).not.toBeNull();
      const groups = [...nav!.querySelectorAll('[role="group"]')];
      expect(groups).toHaveLength(2);
      expect(groups[0]!.textContent).toContain('Intelligence');
      expect(groups[1]!.textContent).toContain('Providers');
      expect(nav!.textContent).not.toContain('Updates');

      const countFor = (label: string) => {
        const btn = [...nav!.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label);
        return btn?.querySelector('[data-count]')?.textContent?.trim();
      };
      expect(countFor('Agents')).toBe('2');
      expect(countFor('Lines')).toBe('1');
      expect(countFor('Commands')).toBe('1');
      expect(countFor('Skills')).toBe('1');
      // 1 global dotagents + 1 TW project dotagents + 1 LILKA custom + 2 skill tool.yaml = 5
      expect(countFor('Tools')).toBe('5');
      // 2 user pack hooks + 1 user event hook + 1 project event hook + 1 memory hook = 5
      expect(countFor('Hooks')).toBe('5');
    } finally {
      await act(async () => root.unmount());
    }
  });

  it('omits redundant type filter buttons on individual Agents view while keeping them on Overview', async () => {
    setupDom();
    const { createRoot } = await import('react-dom/client');
    const { IntelligenceLayout } = await import('@/client/lilka/features/console/views/IntelligenceCatalogView/IntelligenceLayout');
    const container = document.createElement('div');
    const root = createRoot(container);

    try {
      await act(async () => root.render(<IntelligenceLayout readOnly section="overview" />));
      expect(container.textContent).toContain('All ·');
      expect(container.textContent).toContain('Tools · 5');

      await act(async () => root.render(<IntelligenceLayout readOnly section="agents" />));
      expect(container.querySelector('h1')?.textContent).toBe('Agents');
      expect(container.textContent).not.toContain('All ·');
      expect([...container.querySelectorAll('h3')].map((h) => h.textContent?.trim())).toEqual(['Global (1)', 'Project-specific (1)']);
      expect(container.textContent).toContain('Architect');
      expect(container.textContent).toContain('Global Helper');
      expect(container.textContent).not.toContain('deploy_preview');
    } finally {
      await act(async () => root.unmount());
    }
  });

  it('lists all tools in ConsoleToolsView in Global and Project-specific sections and differentiates .agents/tools/ from skill tool.yaml', async () => {
    setupDom();
    const { createRoot } = await import('react-dom/client');
    const { ConsoleToolsView } = await import('@/client/lilka/features/console/views/ToolsView/ConsoleToolsView');
    const container = document.createElement('div');
    const root = createRoot(container);

    try {
      await act(async () => root.render(<ConsoleToolsView />));
      const headings = [...container.querySelectorAll('h3')].map((h) => h.textContent?.trim());
      expect(headings).toEqual(['Global (1)', 'Project-specific (4)']);

      expect(container.textContent).toContain('audit_invoices');
      expect(container.textContent).toContain('run_release_check');
      expect(container.textContent).toContain('deploy_preview');
      expect(container.textContent).toContain('Check Status');
      expect(container.textContent).toContain('read_file');
      expect(container.textContent).toContain('.agents/tools/');
      expect(container.textContent).toContain('Skill · tool.yaml');

      // Filter only Skill tool.yaml
      const skillFilterBtn = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('Skill tool.yaml'));
      expect(skillFilterBtn).toBeDefined();
      await act(async () => skillFilterBtn!.click());
      expect(container.textContent).toContain('audit_invoices');
      expect(container.textContent).toContain('run_release_check');
      expect(container.textContent).not.toContain('read_file');

      // Inspect a skill tool and open in project
      const toolBtn = [...container.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'run_release_check');
      expect(toolBtn).toBeDefined();
      await act(async () => toolBtn!.click());
      expect(container.textContent).toContain('.agents/skills/release-check/tool.yaml');
      expect(container.querySelectorAll('[class*="hljs-"]').length).toBeGreaterThan(0);
      const openBtn = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('Open in project'));
      expect(openBtn).toBeDefined();
      await act(async () => openBtn!.click());
      expect(navigatedTo).toBe('/projects/proj-lilka/harness/resources/skills?skill=s1');
    } finally {
      await act(async () => root.unmount());
    }
  });

  it('groups hooks by lifecycle trigger (SessionStart, PreToolUse, Compact, Stop) with active scope and status', async () => {
    setupDom();
    const { createRoot } = await import('react-dom/client');
    const { ConsoleHooksView } = await import('@/client/lilka/features/console/views/HooksView/ConsoleHooksView');
    const container = document.createElement('div');
    const root = createRoot(container);

    try {
      await act(async () => root.render(<ConsoleHooksView />));
      const triggerSections = [...container.querySelectorAll('[data-hook-trigger]')].map((el) => el.getAttribute('data-hook-trigger'));
      expect(triggerSections).toEqual(['SessionStart', 'PreToolUse', 'Compact', 'Stop']);

      const sessionSection = container.querySelector('[data-hook-trigger="SessionStart"]')!;
      expect(sessionSection.textContent).toContain('Session Context Injection');
      expect(sessionSection.textContent).toContain('Active');

      const preToolSection = container.querySelector('[data-hook-trigger="PreToolUse"]')!;
      expect(preToolSection.textContent).toContain('Guard Destructive Shell');
      expect(preToolSection.textContent).toContain('LILKA');
      expect(preToolSection.textContent).toContain('Overridden');

      const compactSection = container.querySelector('[data-hook-trigger="Compact"]')!;
      expect(compactSection.textContent).toContain('Compact Reset Cache');
      expect(compactSection.textContent).toContain('Disabled');

      const stopSection = container.querySelector('[data-hook-trigger="Stop"]')!;
      expect(stopSection.textContent).toContain('update-history');
      expect(stopSection.textContent).toContain('memory.yaml');

      // Inspector drawer renders syntax-highlighted tokens for the default selected TS hook
      const inspector = container.querySelector('aside')!;
      expect(inspector.querySelectorAll('[class*="hljs-"]').length).toBeGreaterThan(0);

      // Full detail view also renders syntax-highlighted tokens
      const previewBtn = [...inspector.querySelectorAll('button')].find((btn) => btn.textContent?.includes('Definition / Source'));
      expect(previewBtn).toBeDefined();
      await act(async () => previewBtn!.click());
      expect(container.querySelectorAll('[class*="hljs-"]').length).toBeGreaterThan(0);
      const backBtn = [...container.querySelectorAll('button')].find((btn) => btn.textContent?.trim() === 'Back');
      expect(backBtn).toBeDefined();
      await act(async () => backBtn!.click());

      // Inspect a memory hook
      const stopSectionAfterBack = container.querySelector('[data-hook-trigger="Stop"]')!;
      const hookRow = stopSectionAfterBack.querySelector('button');
      expect(hookRow).not.toBeNull();
      await act(async () => hookRow!.click());
      expect(container.textContent).toContain('.agents/hooks/memory.yaml');
      expect(container.textContent).toContain('update_work_history');
    } finally {
      await act(async () => root.unmount());
    }
  });
});
