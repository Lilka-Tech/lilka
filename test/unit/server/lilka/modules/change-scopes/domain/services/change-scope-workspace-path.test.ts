import { describe, expect, it } from 'bun:test';
import { resolveScopeWorkspaceFilePath } from '@/server/lilka/change-scopes/domain/services/change-scope-workspace-path';

describe('resolveScopeWorkspaceFilePath', () => {
  it('joins a simple workspace root with a relative file path', () => {
    expect(
      resolveScopeWorkspaceFilePath({ workspacePath: '/wt/chat-a' }, [], 'src/index.ts'),
    ).toBe('/wt/chat-a/src/index.ts');
  });

  it('uses repository workspace paths for composite scopes', () => {
    expect(
      resolveScopeWorkspaceFilePath(
        { workspacePath: '/bundle/root' },
        [{ repositoryRelativePath: 'api', workspacePath: '/bundle/api' }],
        'api/src/server.ts',
      ),
    ).toBe('/bundle/api/src/server.ts');
  });
});
