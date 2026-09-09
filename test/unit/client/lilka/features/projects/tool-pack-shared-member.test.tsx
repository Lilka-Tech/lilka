import { expect, it, mock } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({ customToolRouter: { list: { invalidate: () => undefined } } }),
    customToolRouter: {
      list: {
        useQuery: () => ({
          data: {
            packs: [
              {
                ref: 'pack/shared',
                name: 'Shared pack',
                version: '1.0.0',
                status: 'ready',
                digest: 'abc',
                artifact: { tools: [{ ref: 'standalone/member' }] },
              },
            ],
            tools: [
              { id: 'shared', ref: 'standalone/member', packRef: null, name: 'Reused standalone', runtimeName: 'reused', status: 'ready' },
              { id: 'owned', ref: 'owned/member', packRef: 'pack/shared', name: 'Owned member', runtimeName: 'owned', status: 'ready' },
              { id: 'unrelated', ref: 'other/member', packRef: null, name: 'Unrelated tool', runtimeName: 'other', status: 'ready' },
            ],
          },
        }),
      },
      savePack: { useMutation: () => ({ mutate: () => undefined }) },
      setEnabled: { useMutation: () => ({ mutate: () => undefined }) },
    },
  },
}));
const { ToolPackEditorShell } = await import('@/client/lilka/features/workshop/editors/tools/ToolPackEditorShell');
it('shows reused declared members without requiring exclusive pack ownership', () => {
  const html = renderToStaticMarkup(<ToolPackEditorShell packRef="pack/shared" projectId="p" toast={{ showSuccess() {}, showError() {} }} />);
  expect(html).toContain('Reused standalone');
  expect(html).toContain('Owned member');
  expect(html).not.toContain('Unrelated tool');
});
