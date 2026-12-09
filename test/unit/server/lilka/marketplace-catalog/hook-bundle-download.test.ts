import { expect, it } from 'bun:test';
import { collectHookBundleDownload } from '@/server/lilka/marketplace-catalog/domain/hook-bundle-download';

const bundleYaml = `schema: 1
name: claude-bundle
version: 1.0.0
dialect: claude-code
hooks:
  - name: audit
    file: hooks/audit.yaml
files:
  - _shared/format.ts
`;

const hookYaml = `schema: 1
name: audit
event: tool_calling_after
steps:
  - action:
      kind: command
      argv: ['true']
      cwd: project
      timeout_ms: 1000
      output_limit: 1000
`;

it('reads the manifest, hook files and shared files relative to the bundle', async () => {
  const sources: Record<string, string> = {
    'hooks/bundle.yaml': bundleYaml,
    'hooks/hooks/audit.yaml': hookYaml,
    'hooks/_shared/format.ts': 'export default () => ({});',
  };
  const read: string[] = [];

  const result = await collectHookBundleDownload({
    packageJson: { bundle: 'hooks/bundle.yaml' },
    readFile: async (path) => {
      read.push(path);
      return sources[path] ?? '';
    },
  });

  expect(result?.bundleManifest).toMatchObject({ name: 'claude-bundle', version: '1.0.0' });
  expect(result?.bundleFiles).toEqual({ 'hooks/audit.yaml': hookYaml, '_shared/format.ts': 'export default () => ({});' });
  expect(read).toEqual(['hooks/bundle.yaml', 'hooks/hooks/audit.yaml', 'hooks/_shared/format.ts']);
});

it('returns null when the package is not a bundle', async () => {
  expect(await collectHookBundleDownload({ packageJson: { yaml: 'schema: 1' }, readFile: async () => '' })).toBeNull();
});

it('propagates a missing bundle file', async () => {
  await expect(
    collectHookBundleDownload({
      packageJson: { bundle: 'hooks/bundle.yaml' },
      readFile: async (path) => {
        if (path === 'hooks/bundle.yaml') return bundleYaml;
        throw new Error(`missing:${path}`);
      },
    }),
  ).rejects.toThrow('missing:hooks/hooks/audit.yaml');
});
