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
  messages?: Record<string, any>;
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
    pendingFeedback: false,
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
    findPromotionEligible: async (now: Date) =>
      lineage.status === WorkspaceLineageStatus.ACTIVE && !lineage.pendingFeedback && lineage.promotionEligibleAt && lineage.promotionEligibleAt <= now
        ? [{ ...lineage }]
        : [],
    findInterruptedPromotions: async () =>
      lineage.status === WorkspaceLineageStatus.PROMOTING ||
      (lineage.status === WorkspaceLineageStatus.PROMOTION_FAILED && lineage.promotionError?.startsWith('Git ref advanced; database reconciliation pending:'))
        ? [{ ...lineage }]
        : [],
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
    findLatestPromotable: async () => (revision.executionStatus === TaskRevisionExecutionStatus.COMPLETED ? { ...revision } : null),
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
    createSafeCheckpoint: async (_repositoryPath: string, baseSha: string) => baseSha,
    changedFiles: async () => ['src/changed.ts'],
    hasUncommittedChanges: async () => false,
    isAncestor: async (_repo: string, ancestor: string) => ancestor === 'base-sha',
    assertMergeable: async () => {},
    promoteRevisionAtomically: async () => 'promoted-head',
    removeCleanWorktree: async () => true,
    removeMergedTechnicalBranch: async () => true,
    ...options.git,
  };
  const traces = { appendTaskEvent: async () => null };
  const messages = { find: async () => [], save: async (input: any) => input, ...options.messages };
  const session = {
    id: 'session-1',
    lineageId: lineage.id,
    ordinal: 1,
    initialSha: lineage.baseSha,
    worktreePath: '/worktree',
    branch: revision.branch,
    status: 'active',
  };
  const sessions = {
    updates: [] as any[],
    findById: async (id: string) => (id === session.id ? { ...session } : null),
    findActiveByLineageId: async () => ({ ...session }),
    nextOrdinal: async () => 2,
    create: async (input: any) => Object.assign(session, input),
    update: async (id: string, input: any) => {
      sessions.updates.push({ id, input });
      Object.assign(session, input);
      return { ...session };
    },
  };
  const service = new WorkspaceLineageService(
    logger,
    tasks as any,
    lineages as any,
    revisions as any,
    git as any,
    traces as any,
    undefined,
    messages as any,
    undefined,
    sessions as any,
  );
  return { service, tasks, taskUpdates, lineages, revisions, git, messages, lineage, revision, sessions, session };
}

describe('WorkspaceLineageService', () => {
  it('creates a synthetic initial checkpoint before a root task session starts', async () => {
    let checkpointInput: string | null = null;
    const fixture = buildService({
      taskFindOne: async () => null,
      git: {
        createSafeCheckpoint: async (_repositoryPath: string, baseSha: string) => {
          checkpointInput = baseSha;
          return 'checkpoint-sha';
        },
      },
    });

    const prepared = await fixture.service.prepareTaskWorkspace({
      id: 'root-task',
      useWorktree: true,
      context: { currentPath: '/repo' },
      workspaceStrategy: WorkspaceStrategy.NEW,
    } as any);

    expect(checkpointInput).toBe('base-sha');
    expect(prepared.baseSha).toBe('checkpoint-sha');
    expect(prepared.lineage.baseSha).toBe('checkpoint-sha');
  });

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

  it('keeps parallel children on the inherited lineage when another task is active', async () => {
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

    expect(prepared.strategy).toBe(WorkspaceStrategy.INHERIT);
    expect(prepared.baseSha).toBe('parent-head');
    expect(prepared.lineage.id).toBe('lineage-1');
  });

  it('does not claim exclusive continuation for a parallel child', async () => {
    const fixture = buildService({});
    fixture.lineages.claimContinuation = async () => false;

    const prepared = await fixture.service.prepareTaskWorkspace({
      id: 'racing-child',
      spawnedByTaskId: 'parent-task',
      useWorktree: true,
      context: { currentPath: '/repo' },
      workspaceStrategy: WorkspaceStrategy.INHERIT,
    } as any);

    expect(prepared.strategy).toBe(WorkspaceStrategy.INHERIT);
    expect(prepared.lineage.id).toBe('lineage-1');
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
      workspaceSessionId: 'session-1',
      parentRevisionId: 'revision-parent',
      observedStartSha: 'parent-head',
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

  it('promotes without synchronizing a dirty destination checkout', async () => {
    let synchronizeCheckout: boolean | null = null;
    const fixture = buildService({
      lineage: { activeSessionId: 'session-1' },
      revision: { reviewStatus: TaskRevisionReviewStatus.APPROVED, workspaceSessionId: 'session-1' },
      git: {
        hasUncommittedChanges: async () => true,
        promoteRevisionAtomically: async (_repo: string, _branch: string, _expected: string, _base: string, _sha: string, sync: boolean) => {
          synchronizeCheckout = sync;
          return 'promoted-head';
        },
      },
    });

    const result = await fixture.service.promoteRevision('revision-parent');

    expect(result.promoted).toBe(true);
    expect(synchronizeCheckout).toBe(false);
  });

  it('promotes only an approved immutable SHA after all non-destructive preflights', async () => {
    let mergeInput: string | null = null;
    let cumulativeBase: string | null = null;
    const fixture = buildService({
      lineage: { activeSessionId: 'session-1' },
      revision: { reviewStatus: TaskRevisionReviewStatus.APPROVED, workspaceSessionId: 'session-1' },
      git: {
        promoteRevisionAtomically: async (_repo: string, _branch: string, _expected: string, _base: string, sha: string) => {
          cumulativeBase = _base;
          mergeInput = sha;
          return 'promoted-head';
        },
      },
    });

    const result = await fixture.service.promoteRevision('revision-parent');

    expect(result.promoted).toBe(true);
    expect(cumulativeBase).toBe('base-sha');
    expect(mergeInput).toBe('parent-head');
    expect(result.revision.reviewStatus).toBe(TaskRevisionReviewStatus.PROMOTED);
    expect(fixture.sessions.updates.at(-1)).toMatchObject({
      id: 'session-1',
      input: { finalSha: 'parent-head', integrationCommitSha: 'promoted-head', status: 'integrated' },
    });
  });

  it('persists one semantic integration event for a promoted conversation revision', async () => {
    const saved: any[] = [];
    const fixture = buildService({
      lineage: { rootConversationId: '019b96d2-8488-7c5f-9a91-7e39bb11d951' },
      revision: { reviewStatus: TaskRevisionReviewStatus.APPROVED, changedFiles: ['src/changed.ts'] },
      messages: {
        find: async () => saved,
        save: async (input: any) => {
          saved.push(input);
          return input;
        },
      },
    });

    await fixture.service.promoteRevision('revision-parent');
    await (fixture.service as any).ensureIntegrationEvent(fixture.lineage, fixture.revision, 'promoted-head', new Date());

    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      role: 'system',
      contextExcluded: true,
      content: [
        {
          type: 'workspace-integration',
          title: 'Trabalho integrado',
          revisionId: 'revision-parent',
          commitSha: 'promoted-head',
          checkpointSha: 'base-sha',
          changedFiles: ['src/changed.ts'],
        },
      ],
      providerMetadata: { semanticEventKey: 'workspace-integration:revision-parent' },
    });
  });

  it('does not auto-promote eligible lineages because integration is manual-only', async () => {
    const now = new Date('2026-08-20T12:10:00.000Z');
    const fixture = buildService({
      lineage: { promotionEligibleAt: new Date('2026-08-20T12:00:00.000Z') },
      revision: { reviewStatus: TaskRevisionReviewStatus.UNREVIEWED },
    });

    const result = await fixture.service.reconcileEligiblePromotions(now);

    expect(result).toEqual({ attempted: 0, promoted: 0 });
    expect(fixture.revision.reviewStatus).toBe(TaskRevisionReviewStatus.UNREVIEWED);
  });

  it('reconciles an interrupted promotion idempotently after restart', async () => {
    const fixture = buildService({ lineage: { status: WorkspaceLineageStatus.PROMOTING } });

    const result = await fixture.service.reconcileInterruptedPromotions();

    expect(result).toEqual({ attempted: 1, promoted: 1 });
    expect(fixture.revision.reviewStatus).toBe(TaskRevisionReviewStatus.PROMOTED);
    expect(fixture.lineage.status).toBe(WorkspaceLineageStatus.PROMOTED);
  });

  it('reconciles a promotion-failed row when Git already contains the immutable revision', async () => {
    const fixture = buildService({
      lineage: { status: WorkspaceLineageStatus.PROMOTION_FAILED, promotionError: 'Git ref advanced; database reconciliation pending: db busy' },
      git: { isAncestor: async (_repo: string, ancestor: string) => ancestor === 'parent-head' || ancestor === 'base-sha' },
    });

    const result = await fixture.service.reconcileInterruptedPromotions();

    expect(result).toEqual({ attempted: 1, promoted: 1 });
    expect(fixture.lineage.status).toBe(WorkspaceLineageStatus.PROMOTED);
  });

  it('skips assertMergeable and prefers the revision during manual integration', async () => {
    let assertMergeableCalls = 0;
    let preferRevision: boolean | null = null;
    const fixture = buildService({
      revision: { reviewStatus: TaskRevisionReviewStatus.APPROVED },
      git: {
        assertMergeable: async () => {
          assertMergeableCalls += 1;
        },
        promoteRevisionAtomically: async (
          _repo: string,
          _branch: string,
          _expected: string,
          _base: string,
          _sha: string,
          _sync: boolean,
          prefer: boolean,
        ) => {
          preferRevision = prefer;
          return 'promoted-head';
        },
      },
    });

    const result = await fixture.service.integrateNow('lineage-1');

    expect(result.promoted).toBe(true);
    expect(assertMergeableCalls).toBe(0);
    expect(preferRevision).toBe(true);
  });

  it('cleans the lineage after a successful manual integration', async () => {
    const fixture = buildService({ revision: { reviewStatus: TaskRevisionReviewStatus.APPROVED } });

    const result = await fixture.service.integrateNow('lineage-1');

    expect(result.promoted).toBe(true);
    expect(fixture.lineages.updates.at(-1)?.input).toMatchObject({ activeWorktreePath: null, activeBranch: null });
  });

  it('pauses promotion for pending feedback and restarts the deadline when feedback is resolved', async () => {
    const fixture = buildService({ lineage: { promotionEligibleAt: new Date(0) } });

    const paused = await fixture.service.setPendingFeedback('lineage-1', true);
    expect(paused.pendingFeedback).toBe(true);
    expect(paused.promotionEligibleAt).toBeNull();
    await expect(fixture.service.integrateNow('lineage-1')).rejects.toThrow('pending feedback');

    const resumed = await fixture.service.setPendingFeedback('lineage-1', false);
    expect(resumed.pendingFeedback).toBe(false);
    expect(resumed.promotionEligibleAt).toBeNull();
  });

  it('clears the promotion deadline while generation is active and keeps it null after completion', async () => {
    const fixture = buildService({ lineage: { promotionEligibleAt: new Date(0) } });
    const startedAt = new Date('2026-08-20T12:00:00.000Z');

    const active = await fixture.service.beginMeaningfulActivity('lineage-1', startedAt);
    expect(active.lastMeaningfulActivityAt).toEqual(startedAt);
    expect(active.promotionEligibleAt).toBeNull();

    const completed = await fixture.service.recordMeaningfulActivity('lineage-1', startedAt);
    expect(completed.promotionEligibleAt).toBeNull();
  });

  it('defers promotion metadata without scheduling automatic integration', async () => {
    const fixture = buildService({});
    const at = new Date('2026-08-20T12:00:00.000Z');

    const deferred = await fixture.service.deferPromotion('lineage-1', at);
    expect(deferred.promotionEligibleAt).toBeNull();

    fixture.lineage.status = WorkspaceLineageStatus.PROMOTED;
    expect(await fixture.service.deferPromotion('lineage-1', at)).toMatchObject({ status: WorkspaceLineageStatus.PROMOTED });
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
