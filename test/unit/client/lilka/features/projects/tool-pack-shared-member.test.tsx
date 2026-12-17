import { expect, it, mock } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

const inertMutation = { useMutation: () => ({ mutate: () => undefined, isPending: false }) };

mock.module('@/client/lilka/contexts/ThemeContext', () => ({
  useTheme: () => ({ effectiveTheme: 'dark', colorTheme: null, themeTokens: {} }),
}));

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      toolRouter: {
        listScopedTools: { invalidate: () => undefined },
        listGlobalToolCatalog: { invalidate: () => undefined },
        listProjectTools: { invalidate: () => undefined },
        listOfficialPacks: { invalidate: () => undefined },
        queryTools: { invalidate: () => undefined },
        queryCapabilityCatalog: { invalidate: () => undefined },
      },
      toolGroupRouter: { queryToolGroups: { invalidate: () => undefined } },
      customToolRouter: { list: { invalidate: () => undefined } },
    }),
    toolRouter: {
      listScopedTools: {
        useQuery: () => ({
          isLoading: false,
          data: {
            packs: [
              {
                scope: 'project',
                slug: 'shared',
                absolutePath: '/tmp/project/.agents/tools/shared/index.ts',
                source: "export default { name: 'Shared pack', tools: [] };\n",
                definition: { name: 'Shared pack', description: 'Pack description' },
              },
            ],
            tools: [
              {
                scope: 'project',
                packSlug: 'shared',
                slug: 'reused-standalone',
                linkKind: 'reexport',
                definition: { name: 'Reused standalone', runtime: 'sandbox', description: 'Re-exported tool' },
              },
              {
                scope: 'project',
                packSlug: 'shared',
                slug: 'owned-member',
                linkKind: 'local',
                definition: { name: 'Owned member', runtime: 'sandbox', description: 'Owned tool' },
              },
              {
                scope: 'project',
                packSlug: 'other',
                slug: 'unrelated-tool',
                linkKind: 'local',
                definition: { name: 'Unrelated tool', runtime: 'sandbox', description: 'Other pack' },
              },
            ],
          },
        }),
      },
      saveToolPackSource: inertMutation,
      updateDotAgentsToolModels: inertMutation,
      linkGlobalPack: inertMutation,
      deleteToolPack: inertMutation,
    },
    modelRouter: {
      queryModels: { useQuery: () => ({ data: [], isLoading: false }) },
    },
    userSettingsRouter: {
      queryUserSettings: { useQuery: () => ({ data: null, isLoading: false }) },
    },
  },
}));

const { ToolPackEditorShell } = await import('@/client/lilka/features/workshop/editors/tools/ToolPackEditorShell');

it('shows owned and re-exported members of a .agents tool pack without unrelated tools', () => {
  const html = renderToStaticMarkup(<ToolPackEditorShell packRef="dotpack:project:shared" projectId="p" toast={{ showSuccess() {}, showError() {} }} />);
  expect(html).toContain('Shared pack');
  expect(html).toContain('Reused standalone');
  expect(html).toContain('re-export');
  expect(html).toContain('Owned member');
  expect(html).not.toContain('Unrelated tool');
});

it('reports non-dotagents pack refs as missing from .agents/tools', () => {
  const html = renderToStaticMarkup(<ToolPackEditorShell packRef="pack/legacy" projectId="p" toast={{ showSuccess() {}, showError() {} }} />);
  expect(html).toContain('.agents/tools/');
});
