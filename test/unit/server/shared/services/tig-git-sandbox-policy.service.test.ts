import { describe, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TigGitMutationGrantError, TigGitSandboxPolicyService } from '@/server/shared/services/tig-git-sandbox-policy.service';

describe('TigGitSandboxPolicyService', () => {
  const policy = new TigGitSandboxPolicyService();

  it.each([
    'git status',
    'git diff --stat',
    '/usr/bin/git log -1',
    'git show HEAD:file.ts',
    'git blame src/file.ts',
    'git rev-parse HEAD',
  ])('allows read-only Git: %s', (command) => expect(() => policy.assertShellCommandAllowed(command)).not.toThrow());

  it.each([
    'git commit -am test',
    '/usr/bin/git switch feature',
    'cd repo && git rebase main',
    'true; env GIT_DIR=.git git update-ref refs/heads/main HEAD',
    'git worktree add ../other branch',
    'git push origin main',
  ])('blocks agent Git mutations: %s', (command) => expect(() => policy.assertShellCommandAllowed(command)).toThrow(TigGitMutationGrantError));

  it('blocks an absolute Git executable received from ACP', () => {
    expect(() => policy.assertExecutableAllowed('/usr/bin/git', ['checkout', 'main'])).toThrow(TigGitMutationGrantError);
  });

  it('does not confuse ordinary commands containing the word git', () => {
    expect(() => policy.assertShellCommandAllowed('rg git src && echo digital')).not.toThrow();
  });

  it('blocks mutable legacy Git tools while allowing read-only discovery', () => {
    expect(() => policy.assertToolAllowed('git_status')).not.toThrow();
    expect(() => policy.assertToolAllowed('git_diff')).not.toThrow();
    expect(() => policy.assertToolAllowed('git_commit')).toThrow();
    expect(() => policy.assertToolAllowed('git_checkout')).toThrow();
  });

  it('allows normal workspace writes but blocks indirect script writes to Git metadata', async () => {
    if (process.platform !== 'darwin') return;
    const workspace = await mkdtemp(join(tmpdir(), 'lilka-tig-git-sandbox-policy-'));
    try {
      const init = Bun.spawnSync(['git', 'init', '-q'], { cwd: workspace });
      expect(init.exitCode).toBe(0);
      const normal = Bun.spawnSync(['/bin/zsh', '-c', policy.sandboxShellCommand("node -e \"require('fs').writeFileSync('normal.txt','ok')\"", workspace)], {
        cwd: workspace,
      });
      expect(normal.exitCode).toBe(0);
      expect(await Bun.file(join(workspace, 'normal.txt')).text()).toBe('ok');

      const bypass = Bun.spawnSync(
        ['/bin/zsh', '-c', policy.sandboxShellCommand("node -e \"require('fs').writeFileSync('.git/agent-write','blocked')\"", workspace)],
        { cwd: workspace },
      );
      expect(bypass.exitCode).not.toBe(0);
      expect(await Bun.file(join(workspace, '.git', 'agent-write')).exists()).toBe(false);
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });
});
