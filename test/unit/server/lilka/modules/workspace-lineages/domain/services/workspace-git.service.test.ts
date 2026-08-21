import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { realpathSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import { WorkspaceGitService } from '@/server/lilka/workspace-lineages/domain/services/workspace-git.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe.serial('WorkspaceGitService real Git boundaries', () => {
  let repoPath: string;
  let lilkaHome: string;
  let priorLilkaHome: string | undefined;
  let bash: BashAdapter;
  let service: WorkspaceGitService;

  beforeEach(async () => {
    repoPath = realpathSync(await mkdtemp(join(tmpdir(), 'lilka-workspace-git-')));
    lilkaHome = realpathSync(await mkdtemp(join(tmpdir(), 'lilka-home-')));
    priorLilkaHome = process.env.LILKA_HOME;
    process.env.LILKA_HOME = lilkaHome;
    bash = new BashAdapter(createPinoLoggerMock() as never);
    service = new WorkspaceGitService(bash, createPinoLoggerMock() as never);
    await bash.runBashWithArgs('git', ['init', '-b', 'main'], undefined, undefined, repoPath);
    await bash.runBashWithArgs('git', ['config', 'user.email', 'lilka-test@example.com'], undefined, undefined, repoPath);
    await bash.runBashWithArgs('git', ['config', 'user.name', 'Lilka Test'], undefined, undefined, repoPath);
    await writeFile(join(repoPath, '.gitignore'), 'ignored.txt\n');
    await writeFile(join(repoPath, 'tracked.txt'), 'initial\n');
    await bash.runBashWithArgs('git', ['add', '.'], undefined, undefined, repoPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'initial'], undefined, undefined, repoPath);
  });

  afterEach(async () => {
    if (priorLilkaHome === undefined) delete process.env.LILKA_HOME;
    else process.env.LILKA_HOME = priorLilkaHome;
    await rm(repoPath, { recursive: true, force: true });
    await rm(lilkaHome, { recursive: true, force: true });
  });

  it('checkpoints dirty and untracked files without changing HEAD or the real index', async () => {
    const head = (await bash.runBashWithArgs('git', ['rev-parse', 'HEAD'], undefined, undefined, repoPath)).trim();
    await writeFile(join(repoPath, 'tracked.txt'), 'local edit\n');
    await writeFile(join(repoPath, 'new.txt'), 'new local file\n');
    await writeFile(join(repoPath, 'staged-only.txt'), 'staged content\n');
    await bash.runBashWithArgs('git', ['add', 'staged-only.txt'], undefined, undefined, repoPath);
    await writeFile(join(repoPath, '.env'), 'TOKEN=never-copy-this\n');
    await writeFile(join(repoPath, 'ignored.txt'), 'ignored\n');
    const indexBefore = await bash.runBashWithArgs('git', ['diff', '--cached'], undefined, undefined, repoPath);

    const checkpoint = await service.createSafeCheckpoint(repoPath, head);

    expect(checkpoint).not.toBe(head);
    expect((await bash.runBashWithArgs('git', ['rev-parse', 'HEAD'], undefined, undefined, repoPath)).trim()).toBe(head);
    expect(await bash.runBashWithArgs('git', ['diff', '--cached'], undefined, undefined, repoPath)).toBe(indexBefore);
    expect(await bash.runBashWithArgs('git', ['show', `${checkpoint}:tracked.txt`], undefined, undefined, repoPath)).toBe('local edit\n');
    expect(await bash.runBashWithArgs('git', ['show', `${checkpoint}:new.txt`], undefined, undefined, repoPath)).toBe('new local file\n');
    expect(await bash.runBashWithArgs('git', ['show', `${checkpoint}:staged-only.txt`], undefined, undefined, repoPath)).toBe('staged content\n');
    await expect(bash.runBashWithArgs('git', ['show', `${checkpoint}:.env`], undefined, undefined, repoPath)).rejects.toThrow();
  });

  it('creates worktrees outside the repository and includes untracked files in diffs', async () => {
    const head = (await bash.runBashWithArgs('git', ['rev-parse', 'HEAD'], undefined, undefined, repoPath)).trim();
    const workspace = await service.createConversationWorktree(repoPath, 'conversation-12345678', head);
    expect(workspace.path).toBe(join(lilkaHome, 'workspaces', 'conversation-12345678'));
    expect(await readFile(join(workspace.path, 'tracked.txt'), 'utf8')).toBe('initial\n');
    await mkdir(join(workspace.path, 'nested'));
    await writeFile(join(workspace.path, 'nested', 'agent.txt'), 'agent output\n');

    const diff = await service.diffIncludingUntracked(workspace.path, head);

    expect(diff).toContain('diff --git a/nested/agent.txt b/nested/agent.txt');
    expect(diff).toContain('+agent output');
    expect(await readFile(join(workspace.path, 'nested', 'agent.txt'), 'utf8')).toBe('agent output\n');
    expect(await bash.runBashWithArgs('git', ['diff', '--cached'], undefined, undefined, workspace.path)).toBe('');
  });

  it('reads an immutable task diff directly from its revision commits', async () => {
    const base = (await bash.runBashWithArgs('git', ['rev-parse', 'HEAD'], undefined, undefined, repoPath)).trim();
    await writeFile(join(repoPath, 'tracked.txt'), 'agent edit\n');
    await bash.runBashWithArgs('git', ['add', 'tracked.txt'], undefined, undefined, repoPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'agent revision'], undefined, undefined, repoPath);
    const head = (await bash.runBashWithArgs('git', ['rev-parse', 'HEAD'], undefined, undefined, repoPath)).trim();

    const diff = await service.diffBetween(repoPath, base, head);

    expect(diff).toContain('diff --git a/tracked.txt b/tracked.txt');
    expect(diff).toContain('+agent edit');
  });

  it('quarantines an existing unregistered workspace directory before repairing it', async () => {
    const head = (await bash.runBashWithArgs('git', ['rev-parse', 'HEAD'], undefined, undefined, repoPath)).trim();
    const conversationId = 'conversation-orphan';
    const orphanPath = join(lilkaHome, 'workspaces', conversationId);
    await mkdir(orphanPath, { recursive: true });
    await writeFile(join(orphanPath, 'preserve.txt'), 'orphan data\n');

    const workspace = await service.createConversationWorktree(repoPath, conversationId, head);

    expect(workspace.path).toBe(orphanPath);
    expect(await readFile(join(workspace.path, 'tracked.txt'), 'utf8')).toBe('initial\n');
    const entries = (await readdir(join(lilkaHome, 'workspaces'))).filter((entry) => entry.startsWith(`${conversationId}.orphan-`));
    expect(entries).toHaveLength(1);
    expect(await readFile(join(lilkaHome, 'workspaces', entries[0]!, 'preserve.txt'), 'utf8')).toBe('orphan data\n');
  });

  it('removes a Lilka technical branch only after it is contained in the destination', async () => {
    const head = (await bash.runBashWithArgs('git', ['rev-parse', 'HEAD'], undefined, undefined, repoPath)).trim();
    await bash.runBashWithArgs('git', ['branch', 'lilka/conversation-clean', head], undefined, undefined, repoPath);

    expect(await service.removeMergedTechnicalBranch(repoPath, 'lilka/conversation-clean', 'main')).toBe(true);
    await expect(bash.runBashWithArgs('git', ['rev-parse', '--verify', 'lilka/conversation-clean'], undefined, undefined, repoPath)).rejects.toThrow();

    await bash.runBashWithArgs('git', ['branch', 'user/keep-me', head], undefined, undefined, repoPath);
    expect(await service.removeMergedTechnicalBranch(repoPath, 'user/keep-me', 'main')).toBe(false);
    expect((await bash.runBashWithArgs('git', ['rev-parse', '--verify', 'user/keep-me'], undefined, undefined, repoPath)).trim()).toBe(head);
  });
});
