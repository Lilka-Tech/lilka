import { describe, expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, symlinkSync, writeFileSync } from 'node:fs';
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

  it('promotes an in-place edit made directly inside the workspace, not just files re-mirrored from the source', async () => {
    const root = mkdtempSync(join(tmpdir(), 'lilka-files-source-'));
    const workspace = mkdtempSync(join(tmpdir(), 'lilka-files-workspace-'));
    mkdirSync(join(root, 'repo'), { recursive: true });
    mkdirSync(join(workspace, 'repo'), { recursive: true });
    writeFileSync(join(root, 'notes.txt'), 'before\n');
    const service = new CompositeWorkspaceFilesService();
    await service.prepare({ projectRoot: root, workspaceRoot: workspace, repositoryRelativePaths: ['repo'] });

    // An agent edits a loose file directly in the workspace without ever
    // running `git add`/`git commit` itself — the next prepare() must still
    // capture it into a commit, otherwise promote() (which diffs commits) would
    // silently drop the edit.
    writeFileSync(join(workspace, 'notes.txt'), 'edited by agent\n');
    await service.prepare({ projectRoot: root, workspaceRoot: workspace, repositoryRelativePaths: ['repo'] });

    const result = await service.promote({ projectRoot: root, workspaceRoot: workspace });

    expect(result.changedFiles).toEqual(['notes.txt']);
    expect(readFileSync(join(root, 'notes.txt'), 'utf8')).toBe('edited by agent\n');
  });

  it('mirrors a symlink to a file and a symlink to a directory instead of dereferencing or dropping them', async () => {
    const root = mkdtempSync(join(tmpdir(), 'lilka-files-source-'));
    const workspace = mkdtempSync(join(tmpdir(), 'lilka-files-workspace-'));
    mkdirSync(join(root, 'api'), { recursive: true });
    mkdirSync(join(workspace, 'api'), { recursive: true });
    mkdirSync(join(root, 'shared-dir'), { recursive: true });
    writeFileSync(join(root, 'shared-dir', 'value.txt'), 'shared\n');
    writeFileSync(join(root, 'target.txt'), 'target\n');
    symlinkSync('target.txt', join(root, 'link-to-file.txt'));
    symlinkSync('shared-dir', join(root, 'link-to-dir'));
    const service = new CompositeWorkspaceFilesService();

    await service.prepare({ projectRoot: root, workspaceRoot: workspace, repositoryRelativePaths: ['api'] });

    expect(lstatSync(join(workspace, 'link-to-file.txt')).isSymbolicLink()).toBe(true);
    expect(readlinkSync(join(workspace, 'link-to-file.txt'))).toBe('target.txt');
    expect(lstatSync(join(workspace, 'link-to-dir')).isSymbolicLink()).toBe(true);
    expect(readlinkSync(join(workspace, 'link-to-dir'))).toBe('shared-dir');
    const tracked = execFileSync('git', ['-C', workspace, 'ls-files'], { encoding: 'utf8' }).split('\n');
    expect(tracked).toEqual(expect.arrayContaining(['link-to-file.txt', 'link-to-dir']));
  });

  it('removes a mirrored loose file once its source is deleted, but keeps one an agent has since edited', async () => {
    const root = mkdtempSync(join(tmpdir(), 'lilka-files-source-'));
    const workspace = mkdtempSync(join(tmpdir(), 'lilka-files-workspace-'));
    mkdirSync(join(root, 'repo'), { recursive: true });
    mkdirSync(join(workspace, 'repo'), { recursive: true });
    writeFileSync(join(root, 'untouched.txt'), 'a\n');
    writeFileSync(join(root, 'edited.txt'), 'a\n');
    const service = new CompositeWorkspaceFilesService();
    await service.prepare({ projectRoot: root, workspaceRoot: workspace, repositoryRelativePaths: ['repo'] });

    writeFileSync(join(workspace, 'edited.txt'), 'edited by agent\n');
    execFileSync('rm', [join(root, 'untouched.txt')]);
    execFileSync('rm', [join(root, 'edited.txt')]);
    await service.prepare({ projectRoot: root, workspaceRoot: workspace, repositoryRelativePaths: ['repo'] });

    expect(existsSync(join(workspace, 'untouched.txt'))).toBe(false);
    expect(existsSync(join(workspace, 'edited.txt'))).toBe(true);
    expect(readFileSync(join(workspace, 'edited.txt'), 'utf8')).toBe('edited by agent\n');
  });

  it('never mirrors ignorable directories like node_modules', async () => {
    const root = mkdtempSync(join(tmpdir(), 'lilka-files-source-'));
    const workspace = mkdtempSync(join(tmpdir(), 'lilka-files-workspace-'));
    mkdirSync(join(root, 'repo'), { recursive: true });
    mkdirSync(join(workspace, 'repo'), { recursive: true });
    mkdirSync(join(root, 'node_modules', 'some-package'), { recursive: true });
    writeFileSync(join(root, 'node_modules', 'some-package', 'index.js'), 'module.exports = {};\n');
    const service = new CompositeWorkspaceFilesService();

    await service.prepare({ projectRoot: root, workspaceRoot: workspace, repositoryRelativePaths: ['repo'] });

    expect(existsSync(join(workspace, 'node_modules'))).toBe(false);
  });
});
