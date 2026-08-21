import { afterEach, beforeEach, describe, expect, it, setDefaultTimeout } from 'bun:test';

setDefaultTimeout(120_000);

import { existsSync, realpathSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import {
  TaskRevisionExecutionStatus,
  TaskRevisionReviewStatus,
  WorkspaceLineageStatus,
} from '@/server/lilka/workspace-lineages/domain/enums/workspace-lineage.enum';
import { WorkspaceGitService } from '@/server/lilka/workspace-lineages/domain/services/workspace-git.service';
import { WorkspaceLineageService } from '@/server/lilka/workspace-lineages/domain/services/workspace-lineage.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const logger = createPinoLoggerMock() as any;

// Under heavy parallel test load, git processes may be slower than the default
// 30s BashAdapter timeout. Increase it for tests.
(BashAdapter as any).DEFAULT_TIMEOUT = 120_000;

describe('WorkspaceGitService', { timeout: 120_000 }, () => {
  let repositoryPath: string;
  let bash: BashAdapter;
  let service: WorkspaceGitService;

  beforeEach(async () => {
    repositoryPath = realpathSync(await mkdtemp(join(tmpdir(), 'lilka-workspace-promotion-')));
    bash = new BashAdapter(logger);
    service = new WorkspaceGitService(bash, logger);
    await bash.runBashWithArgs('git', ['init', '-b', 'main'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['config', 'user.email', 'lilka-test@example.com'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['config', 'user.name', 'Lilka Test'], undefined, undefined, repositoryPath);
    await writeFile(join(repositoryPath, 'shared.txt'), 'base\n');
    await bash.runBashWithArgs('git', ['add', 'shared.txt'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'base'], undefined, undefined, repositoryPath);
  });

  afterEach(async () => {
    await rm(repositoryPath, { recursive: true, force: true });
  });

  it('promotes an exact revision SHA without checking out a moving source branch', async () => {
    await bash.runBashWithArgs('git', ['branch', 'revision'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['checkout', 'revision'], undefined, undefined, repositoryPath);
    await writeFile(join(repositoryPath, 'revision.txt'), 'revision\n');
    await bash.runBashWithArgs('git', ['add', 'revision.txt'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'revision'], undefined, undefined, repositoryPath);
    const revisionSha = await service.resolveCommit(repositoryPath);
    await bash.runBashWithArgs('git', ['checkout', 'main'], undefined, undefined, repositoryPath);
    const destinationSha = await service.resolveCommit(repositoryPath);

    await service.assertMergeable(repositoryPath, destinationSha, revisionSha);
    const promotedSha = await service.promoteRevisionAtomically(repositoryPath, 'main', destinationSha, destinationSha, revisionSha);

    expect(promotedSha).not.toBe(destinationSha);
    expect(await service.isAncestor(repositoryPath, revisionSha, promotedSha)).toBe(true);
    expect(await service.currentBranch(repositoryPath)).toBe('main');
    expect(await service.hasUncommittedChanges(repositoryPath)).toBe(false);
    expect(existsSync(join(repositoryPath, 'revision.txt'))).toBe(true);
    expect(existsSync(join(repositoryPath, '.git', 'MERGE_HEAD'))).toBe(false);
  });

  it('detects a conflict without modifying the destination tree or HEAD', async () => {
    await bash.runBashWithArgs('git', ['branch', 'revision'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['checkout', 'revision'], undefined, undefined, repositoryPath);
    await writeFile(join(repositoryPath, 'shared.txt'), 'revision change\n');
    await bash.runBashWithArgs('git', ['add', 'shared.txt'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'revision conflict'], undefined, undefined, repositoryPath);
    const revisionSha = await service.resolveCommit(repositoryPath);

    await bash.runBashWithArgs('git', ['checkout', 'main'], undefined, undefined, repositoryPath);
    await writeFile(join(repositoryPath, 'shared.txt'), 'destination change\n');
    await bash.runBashWithArgs('git', ['add', 'shared.txt'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'destination conflict'], undefined, undefined, repositoryPath);
    const destinationBefore = await service.resolveCommit(repositoryPath);

    await expect(service.assertMergeable(repositoryPath, destinationBefore, revisionSha)).rejects.toThrow();

    expect(await service.resolveCommit(repositoryPath)).toBe(destinationBefore);
    expect(await service.hasUncommittedChanges(repositoryPath)).toBe(false);
    expect(await service.currentBranch(repositoryPath)).toBe('main');
    expect(existsSync(join(repositoryPath, '.git', 'MERGE_HEAD'))).toBe(false);
  });

  it('uses compare-and-swap so concurrent promotion attempts cannot overwrite one another', async () => {
    await bash.runBashWithArgs('git', ['branch', 'revision-a'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['checkout', 'revision-a'], undefined, undefined, repositoryPath);
    await writeFile(join(repositoryPath, 'a.txt'), 'a\n');
    await bash.runBashWithArgs('git', ['add', 'a.txt'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'revision a'], undefined, undefined, repositoryPath);
    const revisionA = await service.resolveCommit(repositoryPath);

    await bash.runBashWithArgs('git', ['checkout', 'main'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['branch', 'revision-b'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['checkout', 'revision-b'], undefined, undefined, repositoryPath);
    await writeFile(join(repositoryPath, 'b.txt'), 'b\n');
    await bash.runBashWithArgs('git', ['add', 'b.txt'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'revision b'], undefined, undefined, repositoryPath);
    const revisionB = await service.resolveCommit(repositoryPath);
    await bash.runBashWithArgs('git', ['checkout', 'main'], undefined, undefined, repositoryPath);
    const destinationSha = await service.resolveCommit(repositoryPath, 'main');

    const results = await Promise.allSettled([
      service.promoteRevisionAtomically(repositoryPath, 'main', destinationSha, destinationSha, revisionA),
      service.promoteRevisionAtomically(repositoryPath, 'main', destinationSha, destinationSha, revisionB),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const finalSha = await service.resolveCommit(repositoryPath, 'main');
    expect((await service.isAncestor(repositoryPath, revisionA, finalSha)) || (await service.isAncestor(repositoryPath, revisionB, finalSha))).toBe(true);
    expect(await service.hasUncommittedChanges(repositoryPath)).toBe(false);
    expect(existsSync(join(repositoryPath, '.git', 'MERGE_HEAD'))).toBe(false);
  });

  it('promotes only the agent delta while preserving a dirty checkout and its real index', async () => {
    const destinationSha = await service.resolveCommit(repositoryPath, 'main');
    await writeFile(join(repositoryPath, 'user-local.txt'), 'user checkpoint only\n');
    await writeFile(join(repositoryPath, 'staged-local.txt'), 'staged user content\n');
    await bash.runBashWithArgs('git', ['add', 'staged-local.txt'], undefined, undefined, repositoryPath);
    const indexBefore = await bash.runBashWithArgs('git', ['write-tree'], undefined, undefined, repositoryPath);
    const checkpointSha = await service.createSafeCheckpoint(repositoryPath, destinationSha);

    await bash.runBashWithArgs('git', ['branch', 'revision-with-checkpoint', checkpointSha], undefined, undefined, repositoryPath);
    const worktreePath = join(repositoryPath, '.agent-worktree');
    await bash.runBashWithArgs('git', ['worktree', 'add', worktreePath, 'revision-with-checkpoint'], undefined, undefined, repositoryPath);
    await writeFile(join(worktreePath, 'agent.txt'), 'agent delta\n');
    await bash.runBashWithArgs('git', ['add', 'agent.txt'], undefined, undefined, worktreePath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'agent turn one'], undefined, undefined, worktreePath);
    await writeFile(join(worktreePath, 'agent-second.txt'), 'second agent delta\n');
    await bash.runBashWithArgs('git', ['add', 'agent-second.txt'], undefined, undefined, worktreePath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'agent turn two'], undefined, undefined, worktreePath);
    const revisionSha = await service.resolveCommit(worktreePath);

    const promotedSha = await service.promoteRevisionAtomically(repositoryPath, 'main', destinationSha, checkpointSha, revisionSha, false);

    expect(await bash.runBashWithArgs('git', ['show', `${promotedSha}:agent.txt`], undefined, undefined, repositoryPath)).toBe('agent delta\n');
    expect(await bash.runBashWithArgs('git', ['show', `${promotedSha}:agent-second.txt`], undefined, undefined, repositoryPath)).toBe('second agent delta\n');
    await expect(bash.runBashWithArgs('git', ['show', `${promotedSha}:user-local.txt`], undefined, undefined, repositoryPath)).rejects.toThrow();
    await expect(bash.runBashWithArgs('git', ['show', `${promotedSha}:staged-local.txt`], undefined, undefined, repositoryPath)).rejects.toThrow();
    expect(await bash.runBashWithArgs('git', ['write-tree'], undefined, undefined, repositoryPath)).toBe(indexBefore);
    expect(await Bun.file(join(repositoryPath, 'user-local.txt')).text()).toBe('user checkpoint only\n');
    expect(await Bun.file(join(repositoryPath, 'staged-local.txt')).text()).toBe('staged user content\n');
  });

  it('fails closed with byte-identical HEAD, status, index and worktree when destination is dirty', async () => {
    const baseSha = await service.resolveCommit(repositoryPath, 'main');
    await bash.runBashWithArgs('git', ['branch', 'revision-fail-closed', baseSha], undefined, undefined, repositoryPath);
    const agentPath = join(repositoryPath, '.fail-closed-agent');
    await bash.runBashWithArgs('git', ['worktree', 'add', agentPath, 'revision-fail-closed'], undefined, undefined, repositoryPath);
    await writeFile(join(agentPath, 'agent.txt'), 'agent\n');
    await bash.runBashWithArgs('git', ['add', 'agent.txt'], undefined, undefined, agentPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'agent'], undefined, undefined, agentPath);
    const revisionSha = await service.resolveCommit(agentPath);
    await writeFile(join(repositoryPath, 'shared.txt'), 'dirty worktree\n');
    await writeFile(join(repositoryPath, 'staged.txt'), 'dirty index\n');
    await bash.runBashWithArgs('git', ['add', 'staged.txt'], undefined, undefined, repositoryPath);
    const before = {
      head: await service.resolveCommit(repositoryPath),
      status: await bash.runBashWithArgs('git', ['status', '--porcelain=v1', '-z'], undefined, undefined, repositoryPath),
      index: await bash.runBashWithArgs('git', ['write-tree'], undefined, undefined, repositoryPath),
      worktree: await Bun.file(join(repositoryPath, 'shared.txt')).text(),
    };
    const lineage: any = {
      id: 'lineage-real',
      repositoryPath,
      destinationBranch: 'main',
      baseSha,
      continuationHeadSha: revisionSha,
      status: WorkspaceLineageStatus.ACTIVE,
      pendingFeedback: false,
    };
    const revision: any = {
      id: 'revision-real',
      taskId: 'task-real',
      lineageId: lineage.id,
      baseSha,
      headSha: revisionSha,
      executionStatus: TaskRevisionExecutionStatus.COMPLETED,
      reviewStatus: TaskRevisionReviewStatus.APPROVED,
    };
    const lineages = {
      findById: async () => ({ ...lineage }),
      update: async (_id: string, input: any) => Object.assign(lineage, input),
    };
    const revisions = {
      findById: async () => ({ ...revision }),
      updateReview: async (_id: string, input: any) => Object.assign(revision, input),
    };
    const workspaces = new WorkspaceLineageService(logger, { count: async () => 0 } as any, lineages as any, revisions as any, service);

    const result = await workspaces.promoteRevision(revision.id);

    expect(result.promoted).toBe(false);
    expect(await service.resolveCommit(repositoryPath)).toBe(before.head);
    expect(await bash.runBashWithArgs('git', ['status', '--porcelain=v1', '-z'], undefined, undefined, repositoryPath)).toBe(before.status);
    expect(await bash.runBashWithArgs('git', ['write-tree'], undefined, undefined, repositoryPath)).toBe(before.index);
    expect(await Bun.file(join(repositoryPath, 'shared.txt')).text()).toBe(before.worktree);
  });
});
