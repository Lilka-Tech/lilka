import { describe, expect, it } from 'bun:test';
import { monacoModelPath, monacoPublicFilePath, originalModelPath } from '@/client/lilka/features/code/utils/monacoModelIdentity';

describe('Monaco model identity', () => {
  it('isolates editors and repositories with identical source-relative names', () => {
    const paths = [
      monacoModelPath('/repos/first/src/index.ts', 'editor:1'),
      monacoModelPath('/repos/first/src/index.ts', 'editor:2'),
      monacoModelPath('/repos/second/src/index.ts', 'editor:1'),
    ];
    expect(new Set(paths).size).toBe(3);
    expect(paths.every((path) => !path.includes('?'))).toBe(true);
  });

  it('resolves a relative sibling to the same URI as opening that sibling', () => {
    const current = new URL(`file://${monacoModelPath('/repos/first/src/main.ts', 'editor-1')}`);
    expect(new URL('./sibling.ts', current).pathname).toBe(monacoModelPath('/repos/first/src/sibling.ts', 'editor-1'));
    expect(new URL('../shared.ts', current).pathname).toBe(monacoModelPath('/repos/first/shared.ts', 'editor-1'));
  });

  it('uses the original source path for chat without leaking the internal namespace', () => {
    const model = {};
    const paths = new Map([['/repos/first/src/file.ts', model]]);
    const original = originalModelPath(paths, model);
    expect(original).toBe('/repos/first/src/file.ts');
    const publicUri = new URL(`file://${monacoPublicFilePath(original!)}`).toString();
    expect(publicUri).toBe('file:///repos/first/src/file.ts');
    expect(publicUri.split('/').pop()).toBe('file.ts');
    expect(originalModelPath(paths, {})).toBeUndefined();
  });
});
