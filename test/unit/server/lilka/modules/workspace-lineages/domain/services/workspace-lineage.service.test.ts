import { describe, expect, it } from 'bun:test';
import {
  TaskRevisionExecutionStatus,
  TaskRevisionReviewStatus,
  WorkspaceLineageStatus,
  WorkspaceStrategy,
} from '@/server/lilka/workspace-lineages/domain/enums/workspace-lineage.enum';
import { WorkspaceLineageService } from '@/server/lilka/workspace-lineages/domain/services/workspace-lineage.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const logger = createPinoLoggerMock() as any;

function buildService(options: {
  taskFindOne?: (input: any) => Promise<any>;
  taskCount?: (input: any) => Promise<number>;
  lineage?: Record<string, any>;
  revision?: Record<string, any>;
  git?: Record<string, any>;
}) {
  const taskUpdates: Array<{ id: string; input: Record<string, unknown> }> = [];
  const lineage = {
    id: 'lineage-1',
    repositoryPath: '/repo',
    rootTaskId: 'parent-task',
    destinationBranch: 'main',
    baseSha: 'base-sha',
    continuationHeadSha: 'parent-head',
    status: WorkspaceLineageStatus.ACTIVE,
    retentionUntil: new Date(Date.now() + 60_000),
    ...options.lineage,
  };
  const revision = {
    id: 'revision-parent',
    taskId: 'parent-task',
    attempt: 1,
    lineageId: lineage.id,
    baseSha: lineage.baseSha,
    headSha: 'parent-head',
    branch: 'lilka/task-parent',
    executionStatus: TaskRevisionExecutionStatus.COMPLETED,
    reviewStatus: TaskRevisionReviewStatus.UNREVIEWED,
    createdAt: new Date(),
    ...options.revision,
  };
  const tasks = {
    findOne: options.taskFindOne ?? (async ({ where }: any) => (where.id === 'parent-task' ? { id: 'parent-task', taskRevisionId: revision.id } : null)),
    update: async (id: string, input: Record<string, unknown>) => {
      taskUpdates.push({ id, input });
    },
    count: options.taskCount ?? (async () => 0),
  };
  const lineages = {
    created: [] as any[],
    updates: [] as any[],
    findById: async (id: string) => (id === lineage.id ? { ...lineage } : null),
    create: async (input: any) => {
      const created = { ...lineage, ...input, id: `fork-lineage-${lineages.created.length + 1}` };
      lineages.created.push(created);
      return created;
    },
    update: async (id: string, input: any) => {
      lineages.updates.push({ id, input });
      Object.assign(lineage, input);
      return { ...lineage };
    },
    claimContinuation: async (_id: string, taskId: string) => {
      if (lineage.activeTaskId && lineage.activeTaskId !== taskId) return false;
      lineage.activeTaskId = taskId;
      return true;
    },
    releaseContinuation: async (_id: string, taskId: string) => {
      if (lineage.activeTaskId === taskId) lineage.activeTaskId = null;
    },
  };
  const revisions = {
    created: [] as any[],
    updates: [] as any[],
    findById: async (id: string) => (id === revision.id ? { ...revision } : null),
    findByTaskId: async (taskId: string) => (taskId === revision.taskId ? { ...revision } : null),
    findByExecutionAttempt: async (taskId: string, executionAttemptId: string) =>
      taskId === revision.taskId && executionAttemptId === revision.executionAttemptId ? { ...revision } : null,
    findByLineageId: async () => [{ ...revision }],
    create: async (input: any) => {
      const created = { ...input, id: 'revision-new', createdAt: new Date() };
      revisions.created.push(created);
      return created;
    },
    updateReview: async (_id: string, input: any) => {
      revisions.updates.push(input);
      Object.assign(revision, input);
      return { ...revision };
    },
  };
  const git = {
    resolveCommit: async (_repo: string, ref?: string) => (ref === 'main' ? 'base-sha' : 'destination-head'),
    currentBranch: async () => 'main',
    canonicalRepositoryPath: async (path: string) => path,
    changedFiles: async () => ['src/changed.ts'],
    hasUncommittedChanges: async () => false,
    isAncestor: async (_repo: string, ancestor: string) => ancestor === 'base-sha',
    assertMergeable: async () => {},
    promoteRevisionAtomically: async () => 'promoted-head',
    removeCleanWorktree: async () => true,
    ...options.git,
  };
  const traces = { appendTaskEvent: async () => null };
  const service = new WorkspaceLineageService(logger, tasks as any, lineages as any, revisions as any, git as any, traces as any);
  return { service, tasks, taskUpdates, lineages, revisions, git, lineage, revision };
}

describe('WorkspaceLineageService', () => {
  it('inherits the exact immutable parent revision SHA without waiting for review', async () => {
    const task = {
      id: 'child-task',
      spawnedByTaskId: 'parent-task',
      useWorktree: true,
      context: { currentPath: '/repo' },
      workspaceStrategy: WorkspaceStrategy.INHERIT,
    } as any;
    const fixture = buildService({});

    const prepared = await fixture.service.prepareTaskWorkspace(task);

    expect(prepared.strategy).toBe(WorkspaceStrategy.INHERIT);
    expect(prepared.baseSha).toBe('parent-head');
    expect(prepared.lineage.id).toBe('lineage-1');
    expect(fixture.taskUpdates.at(-1)?.input).toMatchObject({
      workspaceLineageId: 'lineage-1',
      workspaceBaseSha: 'parent-head',
      parentRevisionId: 'revision-parent',
    });
  });

  it('forks a child lineage when another task is already active on the inherited lineage', async () => {
    let call = 0;
    const fixture = buildService({
      taskFindOne: async () => {
        call += 1;
        return call === 1 ? { id: 'parent-task' } : { id: 'active-sibling' };
      },
    });
    const prepared = await fixture.service.prepareTaskWorkspace({
      id: 'parallel-child',
      spawnedByTaskId: 'parent-task',
      useWorktree: true,
      context: { currentPath: '/repo' },
      workspaceStrategy: WorkspaceStrategy.INHERIT,
    } as any);

    expect(prepared.strategy).toBe(WorkspaceStrategy.FORK);
    expect(prepared.baseSha).toBe('parent-head');
    expect(prepared.lineage.parentLineageId).toBe('lineage-1');
    expect(prepared.lineage.forkedFromRevisionId).toBe('revision-parent');
  });

  it('forks when the atomic continuation claim loses a concurrent race', async () => {
    const fixture = buildService({});
    fixture.lineages.claimContinuation = async () => false;

    const prepared = await fixture.service.prepareTaskWorkspace({
      id: 'racing-child',
      spawnedByTaskId: 'parent-task',
      useWorktree: true,
      context: { currentPath: '/repo' },
      workspaceStrategy: WorkspaceStrategy.INHERIT,
    } as any);

    expect(prepared.strategy).toBe(WorkspaceStrategy.FORK);
    expect(prepared.lineage.parentLineageId).toBe('lineage-1');
  });

  it('rejects inheritance across projects or canonical repositories', async () => {
    const crossProject = buildService({ lineage: { projectId: 'project-a' } });
    await expect(
      crossProject.service.prepareTaskWorkspace({
        id: 'child-task',
        projectId: 'project-b',
        spawnedByTaskId: 'parent-task',
        useWorktree: true,
        context: { currentPath: '/repo' },
        workspaceStrategy: WorkspaceStrategy.INHERIT,
      } as any),
    ).rejects.toThrow('cannot use lineage');

    const crossRepository = buildService({
      git: { canonicalRepositoryPath: async (path: string) => (path === '/repo' ? '/canonical/parent' : '/canonical/other') },
    });
    await expect(
      crossRepository.service.prepareTaskWorkspace({
        id: 'child-task',
        spawnedByTaskId: 'parent-task',
        useWorktree: true,
        context: { currentPath: '/other' },
        workspaceStrategy: WorkspaceStrategy.INHERIT,
      } as any),
    ).rejects.toThrow('does not match lineage');
  });

  it('records an immutable revision, advances continuation, and retains its worktree', async () => {
    const fixture = buildService({ revision: { taskId: 'another-task' } });
    const created = await fixture.service.recordRevision({
      task: { id: 'child-task', debugTraceId: 'trace-1', context: { currentPath: '/repo' } } as any,
      executionAttemptId: 'runner-1',
      lineageId: 'lineage-1',
      baseSha: 'parent-head',
      headSha: 'child-head',
      branch: 'lilka/task-child',
      worktreePath: '/repo/.lilka-worktrees/child-task',
      executionStatus: TaskRevisionExecutionStatus.COMPLETED,
      validationSummary: 'tests pass',
    });

    expect(created).toMatchObject({
      taskId: 'child-task',
      baseSha: 'parent-head',
      headSha: 'child-head',
      reviewStatus: TaskRevisionReviewStatus.UNREVIEWED,
      changedFiles: ['src/changed.ts'],
    });
    expect(fixture.lineages.updates.at(-1)?.input).toMatchObject({
      continuationHeadSha: 'child-head',
      activeWorktreePath: '/repo/.lilka-worktrees/child-task',
    });
    expect(fixture.taskUpdates.at(-1)?.input).toMatchObject({
      taskRevisionId: 'revision-new',
      worktreePath: '/repo/.lilka-worktrees/child-task',
    });
  });

  it('reconciles retries by execution attempt and records a later attempt even when the SHA is unchanged', async () => {
    let changedFileReads = 0;
    const fixture = buildService({
      revision: {
        taskId: 'child-task',
        executionAttemptId: 'runner-1',
        baseSha: 'parent-head',
        headSha: 'same-head',
        changedFiles: ['src/changed.ts'],
      },
      git: {
        changedFiles: async () => {
          changedFileReads += 1;
          return ['src/changed.ts'];
        },
      },
    });
    const baseInput = {
      task: { id: 'child-task', context: { currentPath: '/repo' } } as any,
      lineageId: 'lineage-1',
      baseSha: 'parent-head',
      headSha: 'same-head',
      branch: 'lilka/task-child',
      worktreePath: '/repo/.lilka-worktrees/child-task',
      executionStatus: TaskRevisionExecutionStatus.COMPLETED,
    };

    const retried = await fixture.service.recordRevision({ ...baseInput, executionAttemptId: 'runner-1' });
    const laterAttempt = await fixture.service.recordRevision({ ...baseInput, executionAttemptId: 'runner-2' });

    expect(retried.id).toBe('revision-parent');
    expect(laterAttempt).toMatchObject({ id: 'revision-new', attempt: 2, executionAttemptId: 'runner-2', headSha: 'same-head' });
    expect(fixture.revisions.created).toHaveLength(1);
    expect(changedFileReads).toBe(1);
  });

  it('leaves an approved revision intact when a dirty destination blocks promotion', async () => {
    const fixture = buildService({
      revision: { reviewStatus: TaskRevisionReviewStatus.APPROVED },
      git: { hasUncommittedChanges: async () => true },
    });

    const result = await fixture.service.promoteRevision('revision-parent');

    expect(result.promoted).toBe(false);
    expect(result.error).toContain('uncommitted changes');
    expect(result.revision.reviewStatus).toBe(TaskRevisionReviewStatus.APPROVED);
    expect(result.revision.promotionError).toContain('uncommitted changes');
  });

  it('promotes only an approved immutable SHA after all non-destructive preflights', async () => {
    let mergeInput: string | null = null;
    const fixture = buildService({
      revision: { reviewStatus: TaskRevisionReviewStatus.APPROVED },
      git: {
        promoteRevisionAtomically: async (_repo: string, _branch: string, _expected: string, sha: string) => {
          mergeInput = sha;
          return 'promoted-head';
        },
      },
    });

    const result = await fixture.service.promoteRevision('revision-parent');

    expect(result.promoted).toBe(true);
    expect(mergeInput).toBe('parent-head');
    expect(result.revision.reviewStatus).toBe(TaskRevisionReviewStatus.PROMOTED);
  });

  it('serializes concurrent promotions for the same repository and destination branch', async () => {
    let active = 0;
    let maxActive = 0;
    const fixture = buildService({
      revision: { reviewStatus: TaskRevisionReviewStatus.APPROVED },
      git: {
        promoteRevisionAtomically: async () => {
          active += 1;
          maxActive = Math.max(maxActive, active);
          await new Promise((resolve) => setTimeout(resolve, 5));
          active -= 1;
          return 'promoted-head';
        },
      },
    });

    await Promise.all([fixture.service.promoteRevision('revision-parent'), fixture.service.promoteRevision('revision-parent')]);

    expect(maxActive).toBe(1);
  });

  it('blocks cleanup while active dependants exist or unpromoted work is retained', async () => {
    const active = buildService({ taskCount: async () => 1 });
    expect(await active.service.cleanupLineage('lineage-1')).toEqual({
      cleaned: false,
      reason: '1 task(s) still active in this lineage.',
    });

    const retained = buildService({});
    expect(await retained.service.cleanupLineage('lineage-1')).toEqual({
      cleaned: false,
      reason: 'Unpromoted revisions are still inside the retention window.',
    });
  });
});
