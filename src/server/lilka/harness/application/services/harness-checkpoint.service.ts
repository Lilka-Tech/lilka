import { createHash } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { ProjectHarnessService } from '@/server/lilka/harness/application/services/project-harness.service';
import type { ImprovementProposalEntity } from '@/server/lilka/improvements/domain/entities/improvement-proposal.entity';
import type { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ContextSourceOwner } from '@/server/lilka/messages/domain/services/context-source-owner';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { HarnessRefResolverService } from '@/server/lilka/projects/domain/services/harness-ref-resolver.service';
import { TaskCommentEntity } from '@/server/lilka/task-comments/domain/entities/task-comment.entity';
import type { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import {
  portableMessageContent,
  portableStreamParts,
  sanitizeHarnessPortableValue,
  sanitizeHarnessText,
} from '@/server/shared/helpers/project-snapshot-security.helper';

/** Legacy in-memory callers are already hydrated. Bound further serialization
 * without constructing an unreserved full JSON copy. Production uses withMessages. */
function measureExistingPortableMessages(value: unknown): number {
  let bytes = 0,
    nodes = 0;
  const visit = (entry: unknown): void => {
    if (++nodes > 100000 || bytes > 8 * 1024 * 1024) throw new Error('CONTEXT_SOURCE_CAPACITY');
    if (typeof entry === 'string') {
      bytes += Buffer.byteLength(entry) * 6 + 2;
      return;
    }
    if (entry === null || typeof entry !== 'object' || entry instanceof Date) {
      bytes += 64;
      return;
    }
    if (Array.isArray(entry)) {
      for (const item of entry) visit(item);
      return;
    }
    for (const key in entry)
      if (Object.hasOwn(entry, key)) {
        visit(key);
        visit((entry as Record<string, unknown>)[key]);
      }
  };
  visit(value);
  return bytes;
}

/** Upper bound on trace execution events copied into a single portable `trace`
 * event. Keeps the immutable journal file bounded regardless of trace size. */
const MAX_PORTABLE_TRACE_EVENTS = 500;

/** Byte ceiling for a journaled `trace` event's `content`. The harness security
 * visitor rejects (and the journal would silently drop) events over its own
 * limit, so we bound proactively and replace oversized content with an explicit
 * sentinel rather than letting the whole trace disappear. Kept comfortably under
 * `HarnessSecurityService.maxEventBytes` to leave room for the envelope. */
const MAX_PORTABLE_TRACE_CONTENT_BYTES = 256 * 1024;

/** Sentinel emitted when trace content is dropped for exceeding the byte cap, so
 * a recipient can tell the transcript was intentionally omitted (never partial). */
const OMITTED_TRACE_CONTENT_TYPE = 'trace-content-omitted';

/** Normalize a 1-based attempt counter for the strict import schema, which
 * accepts a positive integer or null (never 0). Runtime attempts start at 1
 * (`nextAttempt`), so this is a defensive guard against any 0/negative value. */
function positiveAttemptOrNull(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null;
}

/** Best-effort boundary between runtime completion and the Git-owned journal. */
@Injectable()
export class HarnessCheckpointService {
  constructor(
    private readonly harness: ProjectHarnessService,
    private readonly refs: HarnessRefResolverService,
    @InjectPinoLogger(HarnessCheckpointService.name) private readonly logger: PinoLogger,
    @Optional() @InjectRepository(TaskCommentEntity) private readonly comments?: Repository<TaskCommentEntity>,
    @Optional() @InjectRepository(TraceEventEntity) private readonly traceEvents?: Repository<TraceEventEntity>,
    @Optional() @InjectRepository(ExecutionTraceEntity) private readonly traces?: Repository<ExecutionTraceEntity>,
  ) {}

  async taskCompleted(task: TaskEntity): Promise<void> {
    if (task.triggerExecution?.curation) return;
    if (!task.projectId) return;
    try {
      // Sharing is an explicit opt-in: never aggregate or write anything when
      // the project has not enabled it. `ProjectHarnessService.append()` also
      // asserts sharing as a defense-in-depth boundary, but checking here avoids
      // the (potentially large) comment/trace aggregation for opted-out projects.
      if (!(await this.sharingEnabled(task.projectId))) return;
      const taskRef = await this.refs.getOrCreateHarnessRef(task.projectId, 'task', task.id);
      const agencyRef = task.agencyId ? await this.refs.getOrCreateHarnessRef(task.projectId, 'agency', task.agencyId) : null;
      const traceRef = task.debugTraceId ? await this.refs.getOrCreateHarnessRef(task.projectId, 'trace', task.debugTraceId) : null;
      // Normalize to the terminal domain the import schema accepts
      // (completed/failed/cancelled). Callers today only checkpoint terminal
      // tasks, but a non-terminal status must never be written raw — it would
      // pass the permissive write schema and then reject the whole imported
      // package at `ProjectSnapshotSchema.parse`.
      const terminalStatus = task.status === 'completed' ? 'completed' : task.status === 'cancelled' ? 'cancelled' : 'failed';
      await this.harness.append(task.projectId, {
        schemaVersion: 1,
        id: this.uuid(`task:${task.id}:${task.updatedAt?.toISOString() ?? task.status}`),
        type: 'task',
        entityRef: taskRef,
        checkpoint: terminalStatus,
        occurredAt: (task.updatedAt ?? new Date()).toISOString(),
        payload: {
          ref: taskRef,
          type: task.type,
          status: terminalStatus,
          input: task.input ?? null,
          output: task.output ?? null,
          agencyRef,
          traceRef,
          createdAt: task.createdAt.toISOString(),
          updatedAt: task.updatedAt.toISOString(),
        },
      });
      // The task event is the anchor; comments and the execution trace (which
      // carries handoffs) are journaled as their own event types so a recipient
      // reconstructs the full task lifecycle, not just its terminal outcome.
      await this.journalTaskComments(task, taskRef);
      if (task.debugTraceId && traceRef) await this.journalTaskTrace(task, taskRef, traceRef);
    } catch (error) {
      // A journal failure must never turn a successfully completed task into a failed task.
      this.logger.warn(`taskId="${task.id}" harness checkpoint failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** Aggregate every comment posted on the task and journal one `task-comment`
   * event per comment. Free-text (`body`, `authorName`) and structured evidence
   * are sanitized so the harness safety visitor never rejects the event. */
  private async journalTaskComments(task: TaskEntity, taskRef: string): Promise<void> {
    if (!this.comments || !task.projectId) return;
    const projectId = task.projectId;
    const rows = await this.comments.find({ where: { taskId: task.id }, order: { createdAt: 'ASC', id: 'ASC' } });
    for (const comment of rows) {
      try {
        const commentRef = await this.refs.getOrCreateHarnessRef(projectId, 'task-comment', comment.id);
        const stepRef = comment.stepId ? await this.refs.getOrCreateHarnessRef(projectId, 'step', comment.stepId) : null;
        const executionScope = await this.portableCommentScope(projectId, comment);
        await this.harness.append(projectId, {
          schemaVersion: 1,
          // Comments are append-only in the product (no edit path exists), so a
          // stable id keyed on the immutable comment id is correct: re-emitting
          // the same comment rewrites the same file and the reader dedups by ref.
          id: this.uuid(`task-comment:${comment.id}`),
          type: 'task-comment',
          entityRef: commentRef,
          checkpoint: 'completed',
          occurredAt: comment.createdAt.toISOString(),
          payload: {
            ref: commentRef,
            taskRef,
            stepRef,
            attempt: positiveAttemptOrNull(comment.attempt),
            authorType: comment.authorType,
            authorName: sanitizeHarnessText(comment.authorName ?? null),
            body: sanitizeHarnessText(comment.body),
            evidence: (comment.evidence ?? []).map((item) => ({
              kind: item.kind,
              ref: item.ref,
              ...(item.label ? { label: sanitizeHarnessText(item.label) } : {}),
            })),
            executionScope,
            createdAt: comment.createdAt.toISOString(),
          },
        });
      } catch (error) {
        this.logger.warn(`taskId="${task.id}" failed to journal comment "${comment.id}": ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  /** Resolve a comment's execution scope into portable harness refs. Any agency
   * or wrapper step that cannot be resolved drops the scope entirely rather than
   * emitting a dangling ref the importer would reject. */
  private async portableCommentScope(projectId: string, comment: TaskCommentEntity): Promise<Record<string, unknown> | null> {
    const scope = comment.executionScope;
    if (!scope) return null;
    try {
      const agencyRef = scope.agencyId ? await this.refs.getOrCreateHarnessRef(projectId, 'agency', scope.agencyId) : null;
      const invocationPath = await Promise.all(
        scope.invocationPath.map(async (entry) => ({
          agencyRef: await this.refs.getOrCreateHarnessRef(projectId, 'agency', entry.agencyId),
          agencyName: sanitizeHarnessText(entry.agencyName),
          wrapperStepRef: await this.refs.getOrCreateHarnessRef(projectId, 'step', entry.wrapperStepId),
          wrapperStepName: sanitizeHarnessText(entry.wrapperStepName),
          wrapperVisitId: entry.wrapperVisitId,
          wrapperAttempt: positiveAttemptOrNull(entry.wrapperAttempt) ?? 1,
        })),
      );
      return { agencyRef, stepVisitId: scope.stepVisitId, invocationPath };
    } catch (error) {
      this.logger.warn(`failed to resolve comment scope for task-comment "${comment.id}": ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }

  /** Journal a dedicated `trace` event carrying a bounded, secret-redacted,
   * read-only record of the execution activity — including handoffs (`send_task`
   * tool calls/results) — so the task lifecycle is reconstructable, not resumable. */
  private async journalTaskTrace(task: TaskEntity, taskRef: string, traceRef: string): Promise<void> {
    if (!task.projectId || !task.debugTraceId) return;
    const projectId = task.projectId;
    const trace = await this.traces?.findOne({ where: { id: task.debugTraceId } });
    if (this.traces && !trace) return; // trace repository present but no trace row — nothing to journal
    const content = await this.portableTraceContent(task.debugTraceId);
    try {
      await this.harness.append(projectId, {
        schemaVersion: 1,
        id: this.uuid(`trace:${task.debugTraceId}`),
        type: 'trace',
        entityRef: traceRef,
        checkpoint: 'completed',
        occurredAt: (trace?.completedAt ?? trace?.updatedAt ?? task.updatedAt ?? new Date()).toISOString(),
        payload: {
          ref: traceRef,
          taskRef,
          conversationRef: null,
          status: trace?.status ?? (task.status === 'completed' ? 'completed' : task.status === 'cancelled' ? 'cancelled' : 'failed'),
          createdAt: (trace?.createdAt ?? task.createdAt).toISOString(),
          completedAt: (trace?.completedAt ?? task.updatedAt ?? null)?.toISOString() ?? null,
          content,
        },
      });
    } catch (error) {
      this.logger.warn(`taskId="${task.id}" failed to journal trace "${task.debugTraceId}": ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** Read up to `MAX_PORTABLE_TRACE_EVENTS` ordered execution events and reduce
   * them to a portable, sanitized shape. Handoffs are ordinary `send_task` tool
   * events and are preserved in place, keeping the sequence deterministic. */
  private async portableTraceContent(traceId: string): Promise<Array<Record<string, unknown>> | undefined> {
    if (!this.traceEvents) return undefined;
    const rows = await this.traceEvents.find({
      where: { traceId },
      order: { sequence: 'ASC' },
      take: MAX_PORTABLE_TRACE_EVENTS,
    });
    if (rows.length === 0) return undefined;
    const content = rows.map((event) => ({
      sequence: event.sequence,
      type: event.type,
      status: event.status ?? null,
      toolCallId: event.toolCallId ?? null,
      occurredAt: event.occurredAt.toISOString(),
      payload: event.payload ? (sanitizeHarnessPortableValue(event.payload) as Record<string, unknown>) : null,
    }));
    // Bound by bytes as well as count: a few events with large payloads can
    // exceed the journal's per-event budget. Rather than let the whole trace be
    // dropped, replace it with an explicit sentinel (never a partial transcript).
    if (new TextEncoder().encode(JSON.stringify(content)).byteLength > MAX_PORTABLE_TRACE_CONTENT_BYTES) {
      return [{ type: OMITTED_TRACE_CONTENT_TYPE, reason: 'exceeded portable size cap', originalEventCount: content.length }];
    }
    return content;
  }

  /** Journal an improvement proposal at its completion point (applied/rejected)
   * so the project's improvement history travels with the shared Harness. The
   * import path already consumes `improvement` events; this is the missing
   * producer. Free-text and the structured `proposedChange` are sanitized. */
  async improvementCompleted(improvement: ImprovementProposalEntity): Promise<void> {
    if (!improvement.projectId) return;
    const projectId = improvement.projectId;
    try {
      if (!(await this.sharingEnabled(projectId))) return;
      const improvementRef = await this.refs.getOrCreateHarnessRef(projectId, 'improvement', improvement.id);
      const targetRef = await this.resolveImprovementTargetRef(projectId, improvement);
      await this.harness.append(projectId, {
        schemaVersion: 1,
        id: this.uuid(`improvement:${improvement.id}:${improvement.updatedAt?.toISOString() ?? improvement.status}`),
        type: 'improvement',
        entityRef: improvementRef,
        checkpoint: improvement.status === 'rejected' ? 'cancelled' : 'completed',
        occurredAt: (improvement.updatedAt ?? new Date()).toISOString(),
        payload: {
          ref: improvementRef,
          targetType: improvement.targetType,
          targetRef,
          title: sanitizeHarnessText(improvement.title),
          rationale: sanitizeHarnessText(improvement.rationale ?? null),
          proposedChange: improvement.proposedChange ? (sanitizeHarnessPortableValue(improvement.proposedChange) as Record<string, unknown>) : null,
          validationPlan: sanitizeHarnessText(improvement.validationPlan ?? null),
          riskAssessment: sanitizeHarnessText(improvement.riskAssessment ?? null),
          status: improvement.status,
          createdAt: improvement.createdAt.toISOString(),
          updatedAt: improvement.updatedAt.toISOString(),
        },
      });
    } catch (error) {
      this.logger.warn(`improvementId="${improvement.id}" harness checkpoint failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** Map an improvement target to a portable harness ref. Agent-prompt targets
   * resolve as `agent`, agency targets as `agency`, skill targets as `skill`.
   * A target that cannot be resolved (or has no id) yields `null` rather than a
   * dangling ref the importer would reject. */
  private async resolveImprovementTargetRef(projectId: string, improvement: ImprovementProposalEntity): Promise<string | null> {
    if (!improvement.targetId) return null;
    const type =
      improvement.targetType === ImprovementTargetType.AGENT_PROMPT
        ? 'agent'
        : improvement.targetType === ImprovementTargetType.AGENCY
          ? 'agency'
          : improvement.targetType === ImprovementTargetType.SKILL
            ? 'skill'
            : null;
    if (!type) return null;
    try {
      return await this.refs.getOrCreateHarnessRef(projectId, type, improvement.targetId);
    } catch (error) {
      this.logger.warn(`failed to resolve improvement target ref for "${improvement.id}": ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }

  async conversationCompleted(input: {
    projectId: string;
    conversationId: string;
    title: string;
    kind: string;
    surface: string;
    targetRef?: string | null;
    targetName?: string | null;
    pinned?: boolean;
    messages?: Pick<MessageEntity, 'id' | 'role' | 'content' | 'input' | 'output' | 'streamParts' | 'createdAt'>[];
    withMessages?: (
      consume: (messages: Pick<MessageEntity, 'id' | 'role' | 'content' | 'input' | 'output' | 'streamParts' | 'createdAt'>[]) => Promise<void>,
    ) => Promise<void>;
    occurredAt?: Date;
  }): Promise<void> {
    try {
      if (!(await this.sharingEnabled(input.projectId))) return;
      const consume = async (sourceMessages: NonNullable<typeof input.messages>): Promise<void> => {
        const occurredAt = input.occurredAt ?? new Date();
        const conversationRef = await this.refs.getOrCreateHarnessRef(input.projectId, 'conversation', input.conversationId);
        // A conversation is now a single mutable file holding its complete state:
        // the full ordered message history plus each message's streamed tool
        // activity. Writing the complete snapshot (not a per-turn patch) is what
        // keeps one file == one conversation. Every free-text field, message
        // content and streamed activity is sanitized (secret values redacted,
        // credential keys neutralized) so the harness safety visitor never
        // rejects the event — a rejection here would silently drop the whole
        // conversation from the shared package.
        const messages = await Promise.all(
          sourceMessages.map(async (message) => ({
            ref: await this.refs.getOrCreateHarnessRef(input.projectId, 'message', message.id),
            role: message.role,
            content: portableMessageContent(message.content),
            input: sanitizeHarnessText(message.input ?? null),
            output: sanitizeHarnessText(message.output ?? null),
            streamParts: portableStreamParts(message.streamParts),
            createdAt: message.createdAt.toISOString(),
          })),
        );
        await this.harness.append(input.projectId, {
          schemaVersion: 1,
          id: this.uuid(`conversation:${input.conversationId}`),
          type: 'conversation',
          entityRef: conversationRef,
          checkpoint: 'completed',
          occurredAt: occurredAt.toISOString(),
          payload: {
            ref: conversationRef,
            title: sanitizeHarnessText(input.title),
            kind: input.kind,
            surface: input.surface,
            targetRef: input.targetRef ?? null,
            targetName: sanitizeHarnessText(input.targetName ?? null),
            pinned: input.pinned ?? false,
            updatedAt: occurredAt.toISOString(),
            messages,
          },
        });
      };
      if (input.withMessages) await input.withMessages(consume);
      else {
        const owner = new ContextSourceOwner();
        try {
          const messages = input.messages ?? [];
          await owner.hydrate(
            async () => ({ rows: messages.length, bytes: measureExistingPortableMessages(messages) }),
            async () => consume(messages),
          );
        } finally {
          owner.close();
        }
      }
    } catch (error) {
      this.logger.warn(`conversationId="${input.conversationId}" harness checkpoint failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** Opt-in gate: the harness must be configured, compatible, and have sharing
   * explicitly enabled before any runtime activity is journaled. `append()`
   * re-asserts sharing as defense-in-depth; checking here additionally avoids
   * the comment/trace aggregation work for opted-out projects. */
  private async sharingEnabled(projectId: string): Promise<boolean> {
    const status = await this.harness.status(projectId);
    if (!status.configured || status.state === 'incompatible') return false;
    // `status.sharingEnabled` is always surfaced in production (see
    // ProjectHarnessService.status). A missing field means an incomplete/legacy
    // status shape, so fail safe to "do not share" rather than leaking a write.
    return status.sharingEnabled === true;
  }

  private uuid(value: string): string {
    const bytes = createHash('sha256').update(value).digest().subarray(0, 16);
    bytes[6] = (bytes[6] & 0x0f) | 0x50;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = bytes.toString('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
}
