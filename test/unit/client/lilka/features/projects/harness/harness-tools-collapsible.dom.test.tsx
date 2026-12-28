import { describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';

const sampleScopedData = {
  packs: [
    {
      slug: 'm5-autotune',
      scope: 'project' as const,
      projectId: 'proj-1',
      scopeRoot: '/repo/.agents',
      relativePath: 'tools/m5-autotune/index.ts',
      absolutePath: '/repo/.agents/tools/m5-autotune/index.ts',
      definition: { name: 'm5-autotune', description: 'M5 remote tools' },
      source: '',
    },
    {
      slug: 'ai',
      scope: 'user' as const,
      projectId: null,
      scopeRoot: '/home/.agents',
      relativePath: 'tools/ai/index.ts',
      absolutePath: '/home/.agents/tools/ai/index.ts',
      definition: { name: 'ai', description: 'AI tools' },
      source: '',
    },
  ],
  tools: [
    {
      slug: 'm5_status',
      packSlug: 'm5-autotune',
      scope: 'project' as const,
      projectId: 'proj-1',
      scopeRoot: '/repo/.agents',
      relativePath: 'tools/m5-autotune/m5_status.ts',
      absolutePath: '/repo/.agents/tools/m5-autotune/m5_status.ts',
      overridesGlobal: false,
      overriddenByProject: false,
      linkKind: 'local' as const,
      linkedFrom: null,
      definition: { name: 'm5_status', runtime: 'in-process' },
      source: '',
    },
    {
      slug: 'ask_parent',
      packSlug: 'ai',
      scope: 'user' as const,
      projectId: null,
      scopeRoot: '/home/.agents',
      relativePath: 'tools/ai/ask_parent.ts',
      absolutePath: '/home/.agents/tools/ai/ask_parent.ts',
      overridesGlobal: false,
      overriddenByProject: false,
      linkKind: 'local' as const,
      linkedFrom: null,
      definition: { name: 'ask_parent', runtime: 'in-process' },
      source: '',
    },
  ],
};

mock.module('@/client/lilka/features/projects/contexts/ActiveProjectContext', () => ({
  useActiveProject: () => ({ scope: { projectId: 'proj-1' } }),
}));

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      toolRouter: {
        listScopedTools: { invalidate: () => {} },
        listOfficialPacks: { invalidate: () => {} },
        listProjectTools: { invalidate: () => {} },
        queryTools: { invalidate: () => {} },
        queryCapabilityCatalog: { invalidate: () => {} },
      },
      toolGroupRouter: { queryToolGroups: { invalidate: () => {} } },
      customToolRouter: { list: { invalidate: () => {} } },
    }),
    toolRouter: {
      listScopedTools: { useQuery: () => ({ data: sampleScopedData, isLoading: false, error: null, refetch: () => {} }) },
      restoreDefaultTools: { useMutation: () => ({ mutate: () => {}, isPending: false }) },
      cloneAllGlobalToolsToProject: { useMutation: () => ({ mutate: () => {}, isPending: false }) },
      saveToolSource: { useMutation: () => ({ mutate: () => {}, isPending: false }) },
    },
    customToolRouter: {
      saveTool: { useMutation: () => ({ mutate: () => {}, isPending: false }) },
      savePack: { useMutation: () => ({ mutate: () => {}, isPending: false }) },
    },
  },
}));

describe('HarnessToolsContent collapsible groups', () => {
  it('expands project packs by default, collapses global packs by default, and toggles groups cleanly', async () => {
    const window = new Window();
    Object.assign(globalThis, {
      window,
      document: window.document,
      navigator: window.navigator,
      HTMLElement: window.HTMLElement,
      HTMLButtonElement: window.HTMLButtonElement,
      HTMLInputElement: window.HTMLInputElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    });

    const { createRoot } = await import('react-dom/client');
    const { HarnessToolsContent } = await import('@/client/lilka/features/projects/harness/sections/HarnessToolsContent');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <MemoryRouter>
            <HarnessToolsContent toast={{ showSuccess: () => {}, showInfo: () => {}, showError: () => {} }} />
          </MemoryRouter>,
        );
      });

      const projectGroup = container.querySelector('[data-tool-pack-group="m5-autotune"]');
      const globalGroup = container.querySelector('[data-tool-pack-group="ai"]');
      expect(projectGroup).not.toBeNull();
      expect(globalGroup).not.toBeNull();

      // Project pack starts expanded; global pack starts collapsed
      const projectToggle = projectGroup?.querySelector('button[aria-expanded]') as HTMLButtonElement | null;
      const globalToggle = globalGroup?.querySelector('button[aria-expanded]') as HTMLButtonElement | null;
      expect(projectToggle?.getAttribute('aria-expanded')).toBe('true');
      expect(globalToggle?.getAttribute('aria-expanded')).toBe('false');
      expect(projectGroup?.textContent).toContain('m5_status');
      expect(globalGroup?.textContent).not.toContain('ask_parent');

      // Clicking global pack header expands it; clicking project pack header collapses it
      await act(async () => {
        globalToggle?.click();
        projectToggle?.click();
      });
      expect(globalGroup?.querySelector('button[aria-expanded]')?.getAttribute('aria-expanded')).toBe('true');
      expect(globalGroup?.textContent).toContain('ask_parent');
      expect(projectGroup?.querySelector('button[aria-expanded]')?.getAttribute('aria-expanded')).toBe('false');
      expect(projectGroup?.textContent).not.toContain('m5_status');

      // Expand all button expands every pack group
      const expandAllBtn = [...container.querySelectorAll('button')].find((btn) => btn.textContent?.includes('Expand all')) as HTMLButtonElement | undefined;
      expect(expandAllBtn).toBeDefined();
      await act(async () => {
        expandAllBtn?.click();
      });
      expect(projectGroup?.textContent).toContain('m5_status');
      expect(globalGroup?.textContent).toContain('ask_parent');
    } finally {
      await act(async () => root.unmount());
      container.remove();
      window.happyDOM.abort();
    }
  });
});
