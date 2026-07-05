import { describe, expect, it } from 'bun:test';
import { createGitStatusDecorationSnapshot } from '@/client/lilka/features/code/hooks/useGitStatusDecorations';

describe('workspace git decorations with nested repositories', () => {
  it('decorates files and folders from nested repo paths merged under the workspace root', () => {
    const snapshot = createGitStatusDecorationSnapshot(
      '/workspace/overlabs',
      [
        {
          path: 'services/api/src/app.ts',
          indexStatus: ' ',
          workStatus: 'M',
          staged: false,
          unstaged: true,
          ignored: false,
        },
        {
          path: 'commons/lib/index.ts',
          indexStatus: '?',
          workStatus: '?',
          staged: false,
          unstaged: true,
          ignored: false,
        },
      ],
      [],
      { hideConfiguredFiles: false, rootPath: '/workspace/overlabs' },
    );

    expect(snapshot.statusForPath('/workspace/overlabs/services/api/src/app.ts', false)?.kind).toBe('modified');
    expect(snapshot.statusForPath('/workspace/overlabs/services/api', true)?.kind).toBe('modified');
    expect(snapshot.statusForPath('/workspace/overlabs/services', true)?.kind).toBe('modified');
    expect(snapshot.statusForPath('/workspace/overlabs/commons/lib/index.ts', false)?.kind).toBe('untracked');
    expect(snapshot.statusForPath('/workspace/overlabs/commons/lib', true)?.kind).toBe('untracked');
    expect(snapshot.statusForPath('/workspace/overlabs/config', true)).toBeNull();
  });
});
