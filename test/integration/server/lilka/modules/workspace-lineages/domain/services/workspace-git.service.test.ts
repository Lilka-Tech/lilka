import { afterEach, beforeEach, describe, expect, it, setDefaultTimeout } from 'bun:test';

setDefaultTimeout(120_000);

import { randomUUID } from 'node:crypto';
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

  it('rebases an idle sibling onto the advanced original root without losing its exclusive commit', async () => {
    const baseSha = await service.resolveCommit(repositoryPath);
    const siblingPath = join(repositoryPath, '.sibling-worktree');
    await service.createManagedWorktree(repositoryPath, siblingPath, 'lilka/sibling', baseSha);
    await writeFile(join(siblingPath, 'sibling.txt'), 'sibling\n');
    await bash.runBashWithArgs('git', ['add', 'sibling.txt'], undefined, undefined, siblingPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'sibling change'], undefined, undefined, siblingPath);

    await writeFile(join(repositoryPath, 'root.txt'), 'root\n');
    await bash.runBashWithArgs('git', ['add', 'root.txt'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'root advance'], undefined, undefined, repositoryPath);
    const rootSha = await service.resolveCommit(repositoryPath);

    const rebasedSha = await service.rebaseWorkspaceOnto(siblingPath, rootSha);

    expect(await service.isAncestor(repositoryPath, rootSha, rebasedSha)).toBe(true);
    expect(await Bun.file(join(siblingPath, 'root.txt')).text()).toBe('root\n');
    expect(await Bun.file(join(siblingPath, 'sibling.txt')).text()).toBe('sibling\n');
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
    const statusAfter = await bash.runBashWithArgs('git', ['status', '--porcelain=v1'], undefined, undefined, repositoryPath);
    expect(statusAfter).not.toMatch(/^D\s+shared\.txt/m);
    expect(await bash.runBashWithArgs('git', ['diff', '--cached', '--name-only'], undefined, undefined, repositoryPath)).toContain('staged-local.txt');
    expect(await Bun.file(join(repositoryPath, 'user-local.txt')).text()).toBe('user checkpoint only\n');
    expect(await Bun.file(join(repositoryPath, 'staged-local.txt')).text()).toBe('staged user content\n');
  });

  it('does not report tracked project files as deleted after promotion with sync=false', async () => {
    await writeFile(join(repositoryPath, 'IDEA.md'), 'idea\n');
    await writeFile(join(repositoryPath, 'ROADMAP.md'), 'roadmap\n');
    await bash.runBashWithArgs('git', ['add', 'IDEA.md', 'ROADMAP.md'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'docs'], undefined, undefined, repositoryPath);
    const destinationSha = await service.resolveCommit(repositoryPath, 'main');
    await writeFile(join(repositoryPath, 'local.txt'), 'dirty\n');
    await bash.runBashWithArgs('git', ['add', 'local.txt'], undefined, undefined, repositoryPath);

    await bash.runBashWithArgs('git', ['branch', 'agent-revision', destinationSha], undefined, undefined, repositoryPath);
    const agentPath = join(repositoryPath, '.agent-revision');
    await bash.runBashWithArgs('git', ['worktree', 'add', agentPath, 'agent-revision'], undefined, undefined, repositoryPath);
    await writeFile(join(agentPath, 'agent.txt'), 'agent\n');
    await bash.runBashWithArgs('git', ['add', 'agent.txt'], undefined, undefined, agentPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'agent'], undefined, undefined, agentPath);
    const revisionSha = await service.resolveCommit(agentPath);

    await service.promoteRevisionAtomically(repositoryPath, 'main', destinationSha, destinationSha, revisionSha, false);

    const status = await bash.runBashWithArgs('git', ['status', '--porcelain=v1'], undefined, undefined, repositoryPath);
    expect(status).not.toMatch(/^D\s+IDEA\.md/m);
    expect(status).not.toMatch(/^D\s+ROADMAP\.md/m);
    expect(existsSync(join(repositoryPath, 'IDEA.md'))).toBe(true);
    expect(existsSync(join(repositoryPath, 'ROADMAP.md'))).toBe(true);
    expect(await Bun.file(join(repositoryPath, 'IDEA.md')).text()).toBe('idea\n');
  });

  it('preserves destination-only files when patch apply falls back to revision overlay merge', async () => {
    await writeFile(join(repositoryPath, 'dest-only.txt'), 'destination only\n');
    await bash.runBashWithArgs('git', ['add', 'dest-only.txt'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'destination file'], undefined, undefined, repositoryPath);
    const baseSha = await service.resolveCommit(repositoryPath, 'main');

    await writeFile(join(repositoryPath, 'shared.txt'), 'destination advanced\n');
    await bash.runBashWithArgs('git', ['add', 'shared.txt'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'destination advance'], undefined, undefined, repositoryPath);
    const destinationSha = await service.resolveCommit(repositoryPath, 'main');

    await bash.runBashWithArgs('git', ['branch', 'revision', baseSha], undefined, undefined, repositoryPath);
    const revisionPath = join(repositoryPath, '.revision-worktree');
    await bash.runBashWithArgs('git', ['worktree', 'add', revisionPath, 'revision'], undefined, undefined, repositoryPath);
    await writeFile(join(revisionPath, 'rev-only.txt'), 'revision only\n');
    await bash.runBashWithArgs('git', ['add', 'rev-only.txt'], undefined, undefined, revisionPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'revision file'], undefined, undefined, revisionPath);
    const revisionSha = await service.resolveCommit(revisionPath);

    const promotedSha = await service.promoteRevisionAtomically(repositoryPath, 'main', destinationSha, baseSha, revisionSha, true, true);

    expect(await bash.runBashWithArgs('git', ['show', `${promotedSha}:dest-only.txt`], undefined, undefined, repositoryPath)).toBe('destination only\n');
    expect(await bash.runBashWithArgs('git', ['show', `${promotedSha}:rev-only.txt`], undefined, undefined, repositoryPath)).toBe('revision only\n');
  });

  it('merges non-overlapping edits when the destination advanced after an earlier promotion', async () => {
    await writeFile(join(repositoryPath, 'shared.txt'), 'line one\nline two\nline three\n');
    await bash.runBashWithArgs('git', ['add', 'shared.txt'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'three lines'], undefined, undefined, repositoryPath);
    const baseSha = await service.resolveCommit(repositoryPath, 'main');

    await bash.runBashWithArgs('git', ['branch', 'revision-a'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['checkout', 'revision-a'], undefined, undefined, repositoryPath);
    await writeFile(join(repositoryPath, 'shared.txt'), 'LINE ONE\nline two\nline three\n');
    await bash.runBashWithArgs('git', ['add', 'shared.txt'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'change line one'], undefined, undefined, repositoryPath);
    const revisionA = await service.resolveCommit(repositoryPath);

    await bash.runBashWithArgs('git', ['checkout', 'main'], undefined, undefined, repositoryPath);
    const destinationBefore = await service.resolveCommit(repositoryPath, 'main');
    await service.promoteRevisionAtomically(repositoryPath, 'main', destinationBefore, baseSha, revisionA);
    const destinationAfterA = await service.resolveCommit(repositoryPath, 'main');

    await bash.runBashWithArgs('git', ['branch', 'revision-b', baseSha], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['checkout', 'revision-b'], undefined, undefined, repositoryPath);
    await writeFile(join(repositoryPath, 'shared.txt'), 'line one\nline two\nLINE THREE\n');
    await bash.runBashWithArgs('git', ['add', 'shared.txt'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'change line two'], undefined, undefined, repositoryPath);
    const revisionB = await service.resolveCommit(repositoryPath);

    await bash.runBashWithArgs('git', ['checkout', 'main'], undefined, undefined, repositoryPath);
    await service.assertMergeable(repositoryPath, destinationAfterA, revisionB);
    const promotedSha = await service.promoteRevisionAtomically(repositoryPath, 'main', destinationAfterA, baseSha, revisionB);

    expect(await bash.runBashWithArgs('git', ['show', `${promotedSha}:shared.txt`], undefined, undefined, repositoryPath)).toBe(
      'LINE ONE\nline two\nLINE THREE\n',
    );
  });

  it('prefers the revision version when manual integration overlaps with destination changes', async () => {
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
    const baseSha = (await bash.runBashWithArgs('git', ['rev-parse', `${destinationBefore}^`], undefined, undefined, repositoryPath)).trim();

    await expect(service.assertMergeable(repositoryPath, destinationBefore, revisionSha)).rejects.toThrow();
    const promotedSha = await service.promoteRevisionAtomically(repositoryPath, 'main', destinationBefore, baseSha, revisionSha, true, true);

    expect(await bash.runBashWithArgs('git', ['show', `${promotedSha}:shared.txt`], undefined, undefined, repositoryPath)).toBe('revision change\n');
    expect(await service.resolveCommit(repositoryPath)).toBe(promotedSha);
  });

  it('promotes while preserving a dirty destination checkout', async () => {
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

    expect(result.promoted).toBe(true);
    const promotedMainSha = await service.resolveCommit(repositoryPath, 'main');
    expect(promotedMainSha).not.toBe(before.head);
    expect(await bash.runBashWithArgs('git', ['show', `${promotedMainSha}:agent.txt`], undefined, undefined, repositoryPath)).toBe('agent\n');
    expect(await bash.runBashWithArgs('git', ['diff', '--cached', '--name-only'], undefined, undefined, repositoryPath)).toContain('staged.txt');
    const statusAfter = await bash.runBashWithArgs('git', ['status', '--porcelain=v1'], undefined, undefined, repositoryPath);
    expect(statusAfter).not.toMatch(/^D\s+shared\.txt/m);
    expect(await Bun.file(join(repositoryPath, 'shared.txt')).text()).toBe(before.worktree);
    expect(existsSync(join(repositoryPath, 'agent.txt'))).toBe(false);
  });

  it('promotes a feature root through a detached technical worktree and advances the source with CAS', async () => {
    const baseSha = await service.resolveCommit(repositoryPath);
    await bash.runBashWithArgs('git', ['switch', '-c', 'feature/root-promotion'], undefined, undefined, repositoryPath);
    await writeFile(join(repositoryPath, 'feature.txt'), 'feature\n');
    await bash.runBashWithArgs('git', ['add', 'feature.txt'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'feature'], undefined, undefined, repositoryPath);
    const featureSha = await service.resolveCommit(repositoryPath);
    await bash.runBashWithArgs('git', ['switch', 'main'], undefined, undefined, repositoryPath);

    const promotionId = randomUUID();
    const technicalPath = await service.createTechnicalPromotionWorktree(repositoryPath, promotionId, baseSha);
    try {
      const merge = await service.mergeRootInTechnicalWorktree(technicalPath, featureSha);
      expect(merge).toEqual({ conflicted: false, files: [] });
      const mergeSha = await service.commitTechnicalPromotion(technicalPath, 'main', 'feature/root-promotion');
      await service.updateRootRefAtomically(repositoryPath, 'main', baseSha, mergeSha, repositoryPath);

      expect(await service.resolveCommit(repositoryPath, 'main')).toBe(mergeSha);
      expect(await service.isAncestor(repositoryPath, featureSha, mergeSha)).toBe(true);
      expect(await Bun.file(join(repositoryPath, 'feature.txt')).text()).toBe('feature\n');
      expect(await service.hasUncommittedChanges(repositoryPath)).toBe(false);
    } finally {
      await service.removeTechnicalPromotionWorktree(repositoryPath, technicalPath, true);
    }
  });

  it('keeps the source branch intact when a feature promotion conflicts in the technical worktree', async () => {
    await bash.runBashWithArgs('git', ['switch', '-c', 'feature/conflict'], undefined, undefined, repositoryPath);
    await writeFile(join(repositoryPath, 'shared.txt'), 'feature\n');
    await bash.runBashWithArgs('git', ['commit', '-am', 'feature conflict'], undefined, undefined, repositoryPath);
    const featureSha = await service.resolveCommit(repositoryPath);
    await bash.runBashWithArgs('git', ['switch', 'main'], undefined, undefined, repositoryPath);
    await writeFile(join(repositoryPath, 'shared.txt'), 'origin\n');
    await bash.runBashWithArgs('git', ['commit', '-am', 'origin conflict'], undefined, undefined, repositoryPath);
    const sourceSha = await service.resolveCommit(repositoryPath);

    const promotionId = randomUUID();
    const technicalPath = await service.createTechnicalPromotionWorktree(repositoryPath, promotionId, sourceSha);
    try {
      const merge = await service.mergeRootInTechnicalWorktree(technicalPath, featureSha);
      expect(merge.conflicted).toBe(true);
      expect(merge.files).toEqual(['shared.txt']);
      expect(await service.resolveCommit(repositoryPath, 'main')).toBe(sourceSha);
      expect(await Bun.file(join(repositoryPath, 'shared.txt')).text()).toBe('origin\n');
      expect(await service.hasUncommittedChanges(repositoryPath)).toBe(false);
    } finally {
      await service.removeTechnicalPromotionWorktree(repositoryPath, technicalPath, true);
    }
  });
});
