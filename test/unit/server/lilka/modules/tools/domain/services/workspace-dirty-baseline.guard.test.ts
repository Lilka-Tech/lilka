import { describe, expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  captureWorkspaceDirtyBaseline,
  checkDirtyBaselineViolation,
  promptExplicitlyAllowsRevert,
} from '@/server/lilka/tools/domain/services/workspace-dirty-baseline.guard';

function runGit(cwd: string, args: string[]): void {
  execFileSync('git', args, {
    cwd,
    stdio: 'ignore',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  });
}

describe('workspace-dirty-baseline.guard', () => {
  describe('captureWorkspaceDirtyBaseline', () => {
    it('returns an empty set when workspaceRoot is missing or not a git repository', async () => {
      expect((await captureWorkspaceDirtyBaseline(null)).size).toBe(0);
      expect((await captureWorkspaceDirtyBaseline(undefined)).size).toBe(0);
      expect((await captureWorkspaceDirtyBaseline('   ')).size).toBe(0);

      const nonGitDir = await mkdtemp(join(tmpdir(), 'lilka-nongit-baseline-'));
      try {
        await writeFile(join(nonGitDir, 'notes.txt'), 'hello', 'utf8');
        expect((await captureWorkspaceDirtyBaseline(nonGitDir)).size).toBe(0);
      } finally {
        await rm(nonGitDir, { recursive: true, force: true });
      }
    });

    it('captures modified, staged, renamed, and nested untracked files relative to workspaceRoot', async () => {
      const repo = await mkdtemp(join(tmpdir(), 'lilka-git-baseline-'));
      try {
        runGit(repo, ['init']);
        await mkdir(join(repo, 'src', 'nested'), { recursive: true });
        await writeFile(join(repo, 'src', 'tracked.ts'), 'export const v = 1;\n', 'utf8');
        await writeFile(join(repo, 'src', 'staged.ts'), 'export const s = 1;\n', 'utf8');
        await writeFile(join(repo, 'src', 'clean.ts'), 'export const c = 1;\n', 'utf8');
        runGit(repo, ['add', '.']);
        runGit(repo, ['commit', '-m', 'init']);

        // Clean repo returns empty baseline
        expect([...(await captureWorkspaceDirtyBaseline(repo))]).toEqual([]);

        // Create pre-existing uncommitted work: modified, staged, and nested untracked
        await writeFile(join(repo, 'src', 'tracked.ts'), 'export const v = 2;\n', 'utf8');
        await writeFile(join(repo, 'src', 'staged.ts'), 'export const s = 2;\n', 'utf8');
        runGit(repo, ['add', 'src/staged.ts']);
        await writeFile(join(repo, 'src', 'nested', 'untracked.ts'), 'export const u = 1;\n', 'utf8');

        const baseline = await captureWorkspaceDirtyBaseline(repo);
        expect([...baseline].sort()).toEqual(['src/nested/untracked.ts', 'src/staged.ts', 'src/tracked.ts']);

        // Subdirectory workspace returns paths relative to that subdirectory
        const subBaseline = await captureWorkspaceDirtyBaseline(join(repo, 'src'));
        expect([...subBaseline].sort()).toEqual(['nested/untracked.ts', 'staged.ts', 'tracked.ts']);
      } finally {
        await rm(repo, { recursive: true, force: true });
      }
    });
  });

  describe('promptExplicitlyAllowsRevert', () => {
    it('returns true only when the user explicitly requests reverting/discarding/cleaning existing changes', () => {
      expect(promptExplicitlyAllowsRevert('Please revert the uncommitted changes')).toBe(true);
      expect(promptExplicitlyAllowsRevert('Restore src/app.ts back to HEAD')).toBe(true);
      expect(promptExplicitlyAllowsRevert('Discard local edits before starting')).toBe(true);
      expect(promptExplicitlyAllowsRevert('Run git reset --hard to clean state')).toBe(true);
      expect(promptExplicitlyAllowsRevert('Use git clean -fd to clear artifacts')).toBe(true);
      expect(promptExplicitlyAllowsRevert('Undo previous attempt and start fresh')).toBe(true);
      expect(promptExplicitlyAllowsRevert('Delete existing draft files')).toBe(true);
    });

    it('returns false for normal coding tasks or empty prompts', () => {
      expect(promptExplicitlyAllowsRevert(null)).toBe(false);
      expect(promptExplicitlyAllowsRevert(undefined)).toBe(false);
      expect(promptExplicitlyAllowsRevert('')).toBe(false);
      expect(promptExplicitlyAllowsRevert('Fix the GC bug in runtime/gc.c and add tests')).toBe(false);
      expect(promptExplicitlyAllowsRevert('Create a helper and delete temporary scratch files you create')).toBe(false);
    });
  });

  describe('checkDirtyBaselineViolation', () => {
    const baseline = new Set(['src/prior.ts', 'src/nested/keep.ts', 'notes.md']);
    const workspaceRoot = '/workspace/project';

    it('returns null immediately when baseline is empty or allowRevert is true', () => {
      expect(
        checkDirtyBaselineViolation({
          toolName: 'file_delete',
          args: { path: 'src/prior.ts' },
          baselineDirtyPaths: new Set(),
          workspaceRoot,
        }),
      ).toBeNull();

      expect(
        checkDirtyBaselineViolation({
          toolName: 'run_shell',
          args: { command: 'git reset --hard' },
          baselineDirtyPaths: baseline,
          workspaceRoot,
          allowRevert: true,
        }),
      ).toBeNull();
    });

    it('blocks file_delete targeting pre-existing dirty files (relative, ./, absolute, or parent dir) and allows scratch files', () => {
      const rel = checkDirtyBaselineViolation({
        toolName: 'file_delete',
        args: { path: './src/prior.ts' },
        baselineDirtyPaths: baseline,
        workspaceRoot,
      });
      expect(rel).toBe(
        'Refused to delete pre-existing uncommitted file "src/prior.ts" from prior work. Leave pre-existing changes outside your current task intact.',
      );

      const abs = checkDirtyBaselineViolation({
        toolName: 'file_delete',
        args: { path: '/workspace/project/notes.md' },
        baselineDirtyPaths: baseline,
        workspaceRoot,
      });
      expect(abs).toContain('"notes.md"');

      const dir = checkDirtyBaselineViolation({
        toolName: 'file_delete',
        args: { path: 'src/nested' },
        baselineDirtyPaths: baseline,
        workspaceRoot,
      });
      expect(dir).toContain('src/nested/keep.ts');

      // Scratch file created during current turn is NOT in baseline -> allowed
      expect(
        checkDirtyBaselineViolation({
          toolName: 'file_delete',
          args: { path: 'src/scratch-new.ts' },
          baselineDirtyPaths: baseline,
          workspaceRoot,
        }),
      ).toBeNull();
    });

    it('blocks global destructive git commands via run_shell and direct git tools', () => {
      const blockedShellCommands = [
        'git reset --hard',
        'git reset --hard HEAD~1',
        'rtk git reset --hard',
        'git clean -fd',
        'git clean -fdx > /dev/null',
        'git checkout -- .',
        'git checkout .',
        'git checkout -f main',
        'git restore .',
        'sh -c "git reset --hard"',
        'echo ok && git restore --worktree .',
      ];
      for (const command of blockedShellCommands) {
        const message = checkDirtyBaselineViolation({
          toolName: 'run_shell',
          args: { command },
          baselineDirtyPaths: baseline,
          workspaceRoot,
        });
        expect(message, `Expected command to be blocked: ${command}`).not.toBeNull();
        expect(message).toContain('src/prior.ts');
      }

      expect(
        checkDirtyBaselineViolation({
          toolName: 'git_reset_hard',
          args: {},
          baselineDirtyPaths: baseline,
          workspaceRoot,
        }),
      ).toContain('src/prior.ts');

      expect(
        checkDirtyBaselineViolation({
          toolName: 'git_reset',
          args: { mode: 'hard' },
          baselineDirtyPaths: baseline,
          workspaceRoot,
        }),
      ).toContain('src/prior.ts');

      expect(
        checkDirtyBaselineViolation({
          toolName: 'git_clean',
          args: {},
          baselineDirtyPaths: baseline,
          workspaceRoot,
        }),
      ).toContain('src/prior.ts');

      expect(
        checkDirtyBaselineViolation({
          toolName: 'git_checkout',
          args: { paths: ['src/prior.ts'] },
          baselineDirtyPaths: baseline,
          workspaceRoot,
        }),
      ).toContain('src/prior.ts');
    });

    it('blocks targeted rm / git checkout / git restore on baseline paths (including cd, -C, globs, and parent dirs)', () => {
      const targetedBlocked = [
        'rm src/prior.ts',
        'rm -f ./notes.md',
        'rm -rf src/',
        'rm -f src/*.ts',
        'cd src && rm prior.ts',
        'cd src/nested && git checkout -- keep.ts',
        'git -C src restore prior.ts',
        'git checkout HEAD -- src/prior.ts',
        'git checkout src/prior.ts',
        'git restore -s HEAD notes.md',
        '/bin/rm /workspace/project/notes.md',
      ];
      for (const command of targetedBlocked) {
        const message = checkDirtyBaselineViolation({
          toolName: 'run_shell',
          args: { command },
          baselineDirtyPaths: baseline,
          workspaceRoot,
        });
        expect(message, `Expected targeted command to be blocked: ${command}`).not.toBeNull();
      }
    });

    it('never blocks deleting or restoring scratch files created during the current turn or safe git operations', () => {
      const allowedCommands = [
        'rm scratch.tmp',
        'rm -rf build/ dist/',
        'rm -f /tmp/scratch-file.txt',
        'cd /tmp && rm notes.md',
        'git checkout -- src/current-turn-scratch.ts',
        'git restore src/current-turn-scratch.ts',
        'git checkout -b feat/new-work',
        'git checkout main',
        'git clean -fdn',
        'git clean --dry-run -fd',
        'git status',
        'git diff src/prior.ts',
        'bun test',
      ];
      for (const command of allowedCommands) {
        const message = checkDirtyBaselineViolation({
          toolName: 'run_shell',
          args: { command },
          baselineDirtyPaths: baseline,
          workspaceRoot,
        });
        expect(message, `Expected command to be allowed: ${command}`).toBeNull();
      }

      expect(
        checkDirtyBaselineViolation({
          toolName: 'git_reset',
          args: { mode: 'soft' },
          baselineDirtyPaths: baseline,
          workspaceRoot,
        }),
      ).toBeNull();
    });
  });
});
