import { describe, expect, it } from 'bun:test';
import {
  createResolvedFileSystemIconMap,
  DEFAULT_APPEARANCE_ICON_MAX_CHUNK_SIZE,
  DEFAULT_APPEARANCE_ICON_MAX_ENCODED_INPUT_LENGTH,
  type FileSystemIconTarget,
  fileSystemIconTargetSignature,
  partitionAppearanceIconTargets,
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

  it('merges partial resolved chunk results with cached icons for pending chunks', () => {
    const targets: FileSystemIconTarget[] = [
      { key: '/repo/a.ts', name: 'a.ts', isDirectory: false, path: 'a.ts' },
      { key: '/repo/b.ts', name: 'b.ts', isDirectory: false, path: 'b.ts' },
    ];
    const resolvedA: ResolvedIcon = { type: 'svg', src: 'a.svg' };
    const cachedB: ResolvedIcon = { type: 'svg', src: 'b-cached.svg' };
    const cachedIcons = new Map([[targets[1].key, { signature: fileSystemIconTargetSignature('code', targets[1]), icon: cachedB }]]);

    const map = createResolvedFileSystemIconMap('code', targets, [resolvedA, undefined], cachedIcons);

    expect(map.get('/repo/a.ts')).toBe(resolvedA);
    expect(map.get('/repo/b.ts')).toBe(cachedB);
  });
});

describe('partitionAppearanceIconTargets', () => {
  it('splits large path lists into chunks whose encoded query stays well below HTTP header limits', () => {
    const targets: FileSystemIconTarget[] = Array.from({ length: 200 }, (_, index) => ({
      key: `/Users/caleul/Documents/Work/Arc/usgbc-hub-acl-arc-property/src/modules/features/component-${index}.tsx`,
      name: `component-${index}.tsx`,
      isDirectory: false,
      path: `Documents/Work/Arc/usgbc-hub-acl-arc-property/src/modules/features/component-${index}.tsx`,
      extension: '.tsx',
      languageId: 'typescriptreact',
    }));

    const chunks = partitionAppearanceIconTargets(targets);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.flatMap((chunk) => chunk.targets)).toEqual(targets);
    expect(chunks[0]?.startIndex).toBe(0);

    let expectedStartIndex = 0;
    for (const chunk of chunks) {
      expect(chunk.startIndex).toBe(expectedStartIndex);
      expect(chunk.targets.length).toBeGreaterThan(0);
      expect(chunk.targets.length).toBeLessThanOrEqual(DEFAULT_APPEARANCE_ICON_MAX_CHUNK_SIZE);
      const encodedLength = encodeURIComponent(JSON.stringify({ icons: chunk.inputs })).length;
      expect(encodedLength).toBeLessThanOrEqual(DEFAULT_APPEARANCE_ICON_MAX_ENCODED_INPUT_LENGTH);
      expectedStartIndex += chunk.targets.length;
    }
    expect(expectedStartIndex).toBe(targets.length);
  });

  it('still emits a single-item chunk if one target exceeds maxEncodedInputLength on its own', () => {
    const longTarget: FileSystemIconTarget = {
      key: '/long',
      name: 'very-long-file-name.ts',
      isDirectory: false,
      path: `${'segment/'.repeat(60)}very-long-file-name.ts`,
    };
    const nextTarget: FileSystemIconTarget = {
      key: '/next',
      name: 'next.ts',
      isDirectory: false,
      path: 'next.ts',
    };

    const chunks = partitionAppearanceIconTargets([longTarget, nextTarget], { maxEncodedInputLength: 200 });

    expect(chunks).toHaveLength(2);
    expect(chunks[0]?.targets).toEqual([longTarget]);
    expect(chunks[0]?.startIndex).toBe(0);
    expect(chunks[1]?.targets).toEqual([nextTarget]);
    expect(chunks[1]?.startIndex).toBe(1);
  });
});
