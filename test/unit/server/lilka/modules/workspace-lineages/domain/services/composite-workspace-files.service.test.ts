import { describe, expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  COMPOSITE_WORKSPACE_FILES_REPOSITORY_ID,
  CompositeWorkspaceFilesService,
} from '@/server/lilka/workspace-lineages/domain/services/composite-workspace-files.service';

describe('CompositeWorkspaceFilesService', () => {
  it('tracks every loose project file while excluding repository worktrees', async () => {
    const root = mkdtempSync(join(tmpdir(), 'lilka-files-source-'));
    const workspace = mkdtempSync(join(tmpdir(), 'lilka-files-workspace-'));
    mkdirSync(join(root, 'api'), { recursive: true });
    mkdirSync(join(workspace, 'api'), { recursive: true });
    writeFileSync(join(root, 'notes.md'), 'baseline\n');
    writeFileSync(join(root, 'api', 'tracked-by-child.txt'), 'repo source\n');
    writeFileSync(join(workspace, 'api', 'tracked-by-child.txt'), 'repo worktree\n');
    const service = new CompositeWorkspaceFilesService();

    const state = await service.prepare({ projectRoot: root, workspaceRoot: workspace, repositoryRelativePaths: ['api'] });
    writeFileSync(join(workspace, 'notes.md'), 'changed by agent\n');
    writeFileSync(join(workspace, 'api', 'tracked-by-child.txt'), 'changed in repo\n');
    await service.prepare({ projectRoot: root, workspaceRoot: workspace, repositoryRelativePaths: ['api'] });

    const changedFiles = execFileSync('git', ['-C', workspace, 'diff', '--name-only', state.baseSha], { encoding: 'utf8' });
    expect(state.repositoryId).toBe(COMPOSITE_WORKSPACE_FILES_REPOSITORY_ID);
    expect(changedFiles.trim()).toBe('notes.md');
  });

  it('adds loose files discovered later to the immutable session baseline', async () => {
    const root = mkdtempSync(join(tmpdir(), 'lilka-files-source-'));
    const workspace = mkdtempSync(join(tmpdir(), 'lilka-files-workspace-'));
    mkdirSync(join(root, 'web'), { recursive: true });
    mkdirSync(join(workspace, 'web'), { recursive: true });
    writeFileSync(join(root, 'README.md'), 'root\n');
    const service = new CompositeWorkspaceFilesService();
    await service.prepare({ projectRoot: root, workspaceRoot: workspace, repositoryRelativePaths: ['web'] });
    writeFileSync(join(root, 'plan.txt'), 'new external file\n');

    const state = await service.prepare({ projectRoot: root, workspaceRoot: workspace, repositoryRelativePaths: ['web'] });

    expect(execFileSync('git', ['-C', workspace, 'diff', '--name-only', state.baseSha], { encoding: 'utf8' })).toBe('');
  });

  it('promotes add, modify and delete safely without replacing a user .gitignore', async () => {
    const root = mkdtempSync(join(tmpdir(), 'lilka-files-source-'));
    const workspace = mkdtempSync(join(tmpdir(), 'lilka-files-workspace-'));
    mkdirSync(join(root, 'api'), { recursive: true });
    mkdirSync(join(workspace, 'api'), { recursive: true });
    writeFileSync(join(root, '.gitignore'), 'user-rule\n');
    writeFileSync(join(root, 'modify.txt'), 'before\n');
    writeFileSync(join(root, 'delete.txt'), 'delete me\n');
    const service = new CompositeWorkspaceFilesService();
    await service.prepare({ projectRoot: root, workspaceRoot: workspace, repositoryRelativePaths: ['api'] });
    writeFileSync(join(workspace, 'modify.txt'), 'after\n');
    writeFileSync(join(workspace, 'added.txt'), 'new\n');
    execFileSync('rm', [join(workspace, 'delete.txt')]);
    execFileSync('git', ['-C', workspace, 'add', '-A']);
    execFileSync('git', ['-C', workspace, 'commit', '-m', 'agent changes']);

    const result = await service.promote({ projectRoot: root, workspaceRoot: workspace });

    expect(result.changedFiles.sort()).toEqual(['added.txt', 'delete.txt', 'modify.txt']);
    expect(readFileSync(join(root, 'modify.txt'), 'utf8')).toBe('after\n');
    expect(readFileSync(join(root, 'added.txt'), 'utf8')).toBe('new\n');
    expect(existsSync(join(root, 'delete.txt'))).toBe(false);
    expect(readFileSync(join(root, '.gitignore'), 'utf8')).toBe('user-rule\n');
  });

  it('fails promotion before writing when a source file changed after the baseline', async () => {
    const root = mkdtempSync(join(tmpdir(), 'lilka-files-source-'));
    const workspace = mkdtempSync(join(tmpdir(), 'lilka-files-workspace-'));
    mkdirSync(join(root, 'repo'), { recursive: true });
    mkdirSync(join(workspace, 'repo'), { recursive: true });
    writeFileSync(join(root, 'notes.txt'), 'before\n');
    const service = new CompositeWorkspaceFilesService();
    await service.prepare({ projectRoot: root, workspaceRoot: workspace, repositoryRelativePaths: ['repo'] });
    writeFileSync(join(workspace, 'notes.txt'), 'agent\n');
    execFileSync('git', ['-C', workspace, 'add', '-A']);
    execFileSync('git', ['-C', workspace, 'commit', '-m', 'agent changes']);
    writeFileSync(join(root, 'notes.txt'), 'external\n');

    await expect(service.promote({ projectRoot: root, workspaceRoot: workspace })).rejects.toThrow('Workspace files conflict');
    expect(readFileSync(join(root, 'notes.txt'), 'utf8')).toBe('external\n');
  });

  it('blocks a loose-directory to repository transition when the agent changed it', async () => {
    const root = mkdtempSync(join(tmpdir(), 'lilka-files-source-'));
    const workspace = mkdtempSync(join(tmpdir(), 'lilka-files-workspace-'));
    mkdirSync(join(root, 'future-repo'), { recursive: true });
    writeFileSync(join(root, 'future-repo', 'file.txt'), 'before\n');
    const service = new CompositeWorkspaceFilesService();
    await service.prepare({ projectRoot: root, workspaceRoot: workspace, repositoryRelativePaths: ['another-repo'] });
    writeFileSync(join(workspace, 'future-repo', 'file.txt'), 'agent\n');

    await expect(service.prepareRepositoryTransition({ workspaceRoot: workspace, repositoryRelativePath: 'future-repo' })).rejects.toThrow(
      'unpromoted changes',
    );
    expect(readFileSync(join(workspace, 'future-repo', 'file.txt'), 'utf8')).toBe('agent\n');
  });
});
