import { describe, expect, it } from 'bun:test';
import { TaskCommentService } from '@/server/lilka/task-comments/domain/services/task-comment.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TaskCommentService', () => {
  it('appends immutable collaboration comments and emits a trace event', async () => {
    const saved: any[] = [];
    const traceEvents: any[] = [];
    const repository = {
      create: (value: any) => ({ id: 'comment-1', createdAt: new Date('2026-07-29T12:00:00Z'), ...value }),
      save: async (value: any) => {
        saved.push(value);
        return value;
      },
    };
    const service = new TaskCommentService(
      repository as any,
      createPinoLoggerMock() as any,
      {
        appendTaskEvent: async (_taskId: string, event: any) => traceEvents.push(event),
      } as any,
    );

    const comment = await service.append({
      taskId: 'task-1',
      stepId: 'step-1',
      attempt: 2,
      type: 'decision',
      authorType: 'agent',
      authorId: 'agent-1',
      body: '  Keep the provider-neutral schema.  ',
      evidence: [{ kind: 'tool_event', ref: 'trace-event-7' }],
    });

    expect(comment.body).toBe('Keep the provider-neutral schema.');
    expect(saved).toHaveLength(1);
    expect(traceEvents[0]).toMatchObject({ type: 'task.comment.posted', actorType: 'agent' });
  });

  it('rejects unbounded bodies and evidence', async () => {
    const service = new TaskCommentService({} as any, createPinoLoggerMock() as any);
    await expect(
      service.append({ taskId: 'task-1', type: 'finding', authorType: 'agent', body: 'x'.repeat(TaskCommentService.MAX_BODY_LENGTH + 1) }),
    ).rejects.toThrow('TASK_COMMENT_BODY_TOO_LONG');
    await expect(
      service.append({
        taskId: 'task-1',
        type: 'finding',
        authorType: 'agent',
        body: 'bounded',
        evidence: Array.from({ length: TaskCommentService.MAX_EVIDENCE + 1 }, (_, index) => ({ kind: 'comment' as const, ref: String(index) })),
      }),
    ).rejects.toThrow('TASK_COMMENT_EVIDENCE_LIMIT');
  });

  it('derives execution relations and rejects cross-task evidence', async () => {
    const repository = {
      create: (value: any) => ({ id: 'comment-1', createdAt: new Date(), ...value }),
      save: async (value: any) => value,
    };
    const task = {
      id: 'task-1',
      agencyId: 'agency-1',
      workspaceLineageId: 'lineage-1',
      stepExecutions: [{ stepId: 'step-1', agentId: 'agent-1', attempt: 3, status: 'running' }],
      context: { currentPath: '/workspace/project' },
    };
    const service = new TaskCommentService(
      repository as any,
      createPinoLoggerMock() as any,
      undefined,
      { findOne: async () => task } as any,
      { findOne: async () => ({ id: 'step-1', agencyId: 'agency-1' }) } as any,
      { findOne: async () => ({ id: 'message-2', taskId: 'task-2' }) } as any,
    );

    await expect(
      service.append({
        taskId: 'task-1',
        lineageId: 'lineage-1',
        stepId: 'step-1',
        attempt: 3,
        type: 'validation',
        authorType: 'agent',
        authorId: 'agent-1',
        body: 'validated',
        evidence: [{ kind: 'message', ref: 'message-2' }],
      }),
    ).rejects.toThrow('TASK_COMMENT_EVIDENCE_SCOPE_MISMATCH');

    await expect(
      service.append({
        taskId: 'task-1',
        lineageId: 'lineage-other',
        type: 'finding',
        authorType: 'agent',
        body: 'wrong lineage',
      }),
    ).rejects.toThrow('TASK_COMMENT_LINEAGE_MISMATCH');
  });
});
