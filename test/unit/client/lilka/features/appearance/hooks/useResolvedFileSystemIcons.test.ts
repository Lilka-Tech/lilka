import { describe, expect, it } from 'bun:test';
import {
  createResolvedFileSystemIconMap,
  type FileSystemIconTarget,
  fileSystemIconTargetSignature,
} from '@/client/lilka/features/appearance/hooks/useResolvedFileSystemIcons';
import type { ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';

describe('createResolvedFileSystemIconMap', () => {
  it('keeps cached icons keyed by full tab path while a refreshed icon batch is pending', () => {
    const targets: FileSystemIconTarget[] = [
      { key: '/repo/apps/api/package.json', name: 'package.json', isDirectory: false, path: 'apps/api/package.json', languageId: 'json' },
      { key: '/repo/apps/web/package.json', name: 'package.json', isDirectory: false, path: 'apps/web/package.json', languageId: 'json' },
    ];
    const apiIcon: ResolvedIcon = { type: 'svg', src: 'api-package.svg', label: 'api' };
    const webIcon: ResolvedIcon = { type: 'svg', src: 'web-package.svg', label: 'web' };
    const cachedIcons = new Map([
      [targets[0].key, { signature: fileSystemIconTargetSignature('code', targets[0]), icon: apiIcon }],
      [targets[1].key, { signature: fileSystemIconTargetSignature('code', targets[1]), icon: webIcon }],
    ]);

    const map = createResolvedFileSystemIconMap('code', targets, undefined, cachedIcons);

    expect(map.get('/repo/apps/api/package.json')).toBe(apiIcon);
    expect(map.get('/repo/apps/web/package.json')).toBe(webIcon);
  });

  it('does not reuse a cached icon when the same key points to a different target signature', () => {
    const target: FileSystemIconTarget = { key: '/repo/src/index.ts', name: 'index.ts', isDirectory: false, path: 'src/index.ts', languageId: 'typescript' };
    const changedTarget: FileSystemIconTarget = { ...target, path: 'other/index.ts' };
    const cachedIcon: ResolvedIcon = { type: 'svg', src: 'src-index.svg' };
    const cachedIcons = new Map([[target.key, { signature: fileSystemIconTargetSignature('code', target), icon: cachedIcon }]]);

    const map = createResolvedFileSystemIconMap('code', [changedTarget], undefined, cachedIcons);

    expect(map.has(target.key)).toBe(false);
  });
});
