import { isAbsolute, relative, resolve } from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import {
  type TaskCommentAuthorType,
  type TaskCommentEntity,
  type TaskCommentEvidence,
  type TaskCommentExecutionScope,
  TaskCommentEntity as TaskCommentRecord,
} from '../entities/task-comment.entity';

export type AppendTaskCommentInput = {
  taskId: string;
  stepId?: string | null;
  attempt?: number | null;
  authorType: TaskCommentAuthorType;
  authorId?: string | null;
  authorName?: string | null;
  body: string;
  evidence?: TaskCommentEvidence[] | null;
  stepVisitId?: string | null;
  /** Records a project-scoped agent intervention without binding it to the currently running step. */
  externalAgent?: boolean;
};

export type ListTaskCommentsInput = {
  taskId?: string;
  stepId?: string;
  attempt?: number;
  cursor?: string;
  limit?: number;
};

@Injectable()
export class TaskCommentService {
  static readonly MAX_BODY_LENGTH = 8_000;
  static readonly MAX_EVIDENCE = 20;
  static readonly MAX_PAGE_SIZE = 100;

  constructor(
    @InjectRepository(TaskCommentRecord)
    private readonly comments: Repository<TaskCommentRecord>,
    @InjectPinoLogger(TaskCommentService.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly traces?: ExecutionTraceService,
    @Optional() @InjectRepository(TaskEntity) private readonly tasks?: Repository<TaskEntity>,
    @Optional() @InjectRepository(StepEntity) private readonly steps?: Repository<StepEntity>,
    @Optional() @InjectRepository(MessageEntity) private readonly messages?: Repository<MessageEntity>,
    @Optional() @InjectRepository(TraceEventEntity) private readonly traceEvents?: Repository<TraceEventEntity>,
    @Optional() @InjectRepository(ExecutionTraceEntity) private readonly traceRecords?: Repository<ExecutionTraceEntity>,
  ) {}

  async append(input: AppendTaskCommentInput): Promise<TaskCommentEntity> {
    const body = input.body.trim();
    if (!body) throw new Error('TASK_COMMENT_BODY_REQUIRED');
    if (body.length > TaskCommentService.MAX_BODY_LENGTH) throw new Error('TASK_COMMENT_BODY_TOO_LONG');
    if ((input.evidence?.length ?? 0) > TaskCommentService.MAX_EVIDENCE) throw new Error('TASK_COMMENT_EVIDENCE_LIMIT');
    const scope = await this.resolveAppendScope(input);
    await this.validateEvidence(scope.task, input.evidence ?? []);

    const comment = await this.comments.save(
      this.comments.create({
        ...input,
        body,
        stepId: scope.stepId,
        attempt: scope.attempt,
        authorId: input.authorId ?? null,
        authorName: input.authorName ?? null,
        evidence: input.evidence?.length ? input.evidence : null,
        executionScope: scope.executionScope,
      }),
    );
    try {
      await this.traces?.appendTaskEvent(input.taskId, {
        type: 'task.comment.posted',
        actorType: input.authorType,
        actorId: input.authorId,
        source: 'task-comment',
        payload: {
          commentId: comment.id,
          taskId: input.taskId,
          stepId: scope.stepId,
          attempt: scope.attempt,
          evidence: input.evidence ?? [],
        },
      });
    } catch (error) {
      this.logger.warn(`taskId="${input.taskId}" failed to trace comment: ${error instanceof Error ? error.message : String(error)}`);
    }
    return comment;
  }

  async list(input: ListTaskCommentsInput): Promise<{ comments: TaskCommentEntity[]; nextCursor: string | null }> {
    if (!input.taskId) throw new Error('TASK_COMMENT_TASK_SCOPE_REQUIRED');
    await this.loadTask(input.taskId);
    const limit = Math.min(Math.max(input.limit ?? 30, 1), TaskCommentService.MAX_PAGE_SIZE);
    const query = this.comments.createQueryBuilder('comment');
    query.where('comment.taskId = :taskId', { taskId: input.taskId });
    if (input.stepId) query.andWhere('comment.stepId = :stepId', { stepId: input.stepId });
    if (input.attempt !== undefined) query.andWhere('comment.attempt = :attempt', { attempt: input.attempt });
    const cursor = input.cursor ? this.decodeCursor(input.cursor) : null;
    if (cursor) {
      query.andWhere('(comment.createdAt < :cursorDate OR (comment.createdAt = :cursorDate AND comment.id < :cursorId))', {
        cursorDate: cursor.createdAt,
        cursorId: cursor.id,
      });
    }
    const rows = await query
      .orderBy('comment.createdAt', 'DESC')
      .addOrderBy('comment.id', 'DESC')
      .take(limit + 1)
      .getMany();
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return { comments: page, nextCursor: hasMore && last ? this.encodeCursor(last) : null };
  }

  async collaborationContext(input: { taskId: string; limit?: number }): Promise<TaskCommentEntity[]> {
    const result = await this.list({
      taskId: input.taskId,
      limit: Math.min(input.limit ?? 12, 20),
    });
    return result.comments.reverse();
  }

  private async resolveAppendScope(
    input: AppendTaskCommentInput,
  ): Promise<{ task: TaskEntity; stepId: string | null; attempt: number | null; executionScope: TaskCommentExecutionScope | null }> {
    const task = await this.loadTask(input.taskId);
    if (input.externalAgent) return { task, stepId: null, attempt: null, executionScope: null };
    // Unit/standalone construction can omit relation repositories. Production
    // always injects them through TaskCommentsModule and takes the validated
    // branch below.
    if (!this.tasks) return { task, stepId: input.stepId ?? null, attempt: input.attempt ?? null, executionScope: null };
    const executions = task.stepExecutions ?? [];
    const latest = input.stepId
      ? [...executions]
          .reverse()
          .find(
            (record) =>
              record.stepId === input.stepId &&
              (input.attempt == null || record.attempt === input.attempt) &&
              (!input.stepVisitId || record.visitId === input.stepVisitId),
          )
      : ([...executions].reverse().find((record) => record.status === 'running') ?? executions.at(-1));
    if ((input.stepId || input.attempt != null) && !latest) throw new Error('TASK_COMMENT_EXECUTION_MISMATCH');
    const stepId = latest?.stepId ?? task.stepId ?? null;
    const attempt = latest?.attempt ?? null;
    if (stepId && this.steps && task.agencyId) {
      const step = await this.steps.findOne({ where: { id: stepId as never } });
      if (!step || !latest || (latest.agencyId && latest.agencyId !== step.agencyId)) throw new Error('TASK_COMMENT_STEP_SCOPE_MISMATCH');
    }
    if (input.authorType === 'agent' && input.authorId && latest?.agentId && input.authorId !== latest.agentId) {
      throw new Error('TASK_COMMENT_AGENT_SCOPE_MISMATCH');
    }
    return {
      task,
      stepId,
      attempt,
      executionScope: latest
        ? {
            agencyId: latest.agencyId ?? null,
            stepVisitId: latest.visitId ?? null,
            invocationPath: (latest.invocationPath ?? []).map((scope) => ({ ...scope })),
          }
        : null,
    };
  }

  private async loadTask(taskId: string): Promise<TaskEntity> {
    if (!this.tasks) return { id: taskId } as TaskEntity;
    const task = await this.tasks.findOne({ where: { id: taskId } });
    if (!task) throw new Error('TASK_COMMENT_TASK_NOT_FOUND');
    return task;
  }

  private async validateEvidence(task: TaskEntity, evidence: TaskCommentEvidence[]): Promise<void> {
    for (const item of evidence) {
      if (item.kind === 'file') {
        this.validateFileEvidence(task, item.ref);
        continue;
      }
      if (item.kind === 'message' && this.messages) {
        const message = await this.messages.findOne({ where: { id: item.ref as never } });
        if (!message || message.taskId !== task.id) throw new Error('TASK_COMMENT_EVIDENCE_SCOPE_MISMATCH');
        continue;
      }
      if ((item.kind === 'trace_event' || item.kind === 'tool_event') && this.traceEvents && this.traceRecords) {
        const event = await this.traceEvents.findOne({ where: { id: item.ref } });
        const trace = event ? await this.traceRecords.findOne({ where: { id: event.traceId } }) : null;
        if (!event || !trace || trace.taskId !== task.id) throw new Error('TASK_COMMENT_EVIDENCE_SCOPE_MISMATCH');
        if (item.kind === 'tool_event' && !event.type.includes('tool')) throw new Error('TASK_COMMENT_EVIDENCE_KIND_MISMATCH');
        continue;
      }
      if (item.kind === 'revision' && task.taskRevisionId !== item.ref) throw new Error('TASK_COMMENT_EVIDENCE_SCOPE_MISMATCH');
      if (item.kind === 'comment') {
        const comment = await this.comments.findOne({ where: { id: item.ref } });
        if (!comment || comment.taskId !== task.id) {
          throw new Error('TASK_COMMENT_EVIDENCE_SCOPE_MISMATCH');
        }
      }
    }
  }

  private validateFileEvidence(task: TaskEntity, ref: string): void {
    const root = task.context?.currentPath;
    if (!root) throw new Error('TASK_COMMENT_FILE_SCOPE_UNAVAILABLE');
    const candidate = isAbsolute(ref) ? resolve(ref) : resolve(root, ref);
    const pathFromRoot = relative(resolve(root), candidate);
    if (pathFromRoot === '..' || pathFromRoot.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`) || isAbsolute(pathFromRoot)) {
      throw new Error('TASK_COMMENT_FILE_SCOPE_MISMATCH');
    }
  }

  private encodeCursor(comment: Pick<TaskCommentEntity, 'createdAt' | 'id'>): string {
    return Buffer.from(JSON.stringify({ createdAt: comment.createdAt.toISOString(), id: comment.id }), 'utf8').toString('base64url');
  }

  private decodeCursor(cursor: string): { createdAt: Date; id: string } | null {
    try {
      const decoded = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as { createdAt?: unknown; id?: unknown };
      if (typeof decoded.createdAt !== 'string' || Number.isNaN(new Date(decoded.createdAt).getTime()) || typeof decoded.id !== 'string') {
        throw new Error('invalid');
      }
      return { createdAt: new Date(decoded.createdAt), id: decoded.id };
    } catch {
      throw new Error('TASK_COMMENT_CURSOR_INVALID');
    }
  }
}
