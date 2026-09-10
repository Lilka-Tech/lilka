import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ProjectHarnessService } from '@/server/lilka/harness/application/services/project-harness.service';
import type { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { HarnessRefResolverService } from '@/server/lilka/projects/domain/services/harness-ref-resolver.service';
import type { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { portableMessageContent, portableStreamParts, sanitizeHarnessText } from '@/server/shared/helpers/project-snapshot-security.helper';

/** Best-effort boundary between runtime completion and the Git-owned journal. */
@Injectable()
export class HarnessCheckpointService {
  constructor(
    private readonly harness: ProjectHarnessService,
    private readonly refs: HarnessRefResolverService,
    @InjectPinoLogger(HarnessCheckpointService.name) private readonly logger: PinoLogger,
  ) {}

  async taskCompleted(task: TaskEntity): Promise<void> {
    if (task.triggerExecution?.curation) return;
    if (!task.projectId) return;
    try {
      const status = await this.harness.status(task.projectId);
      if (!status.configured || status.state === 'incompatible') return;
      const taskRef = await this.refs.getOrCreateHarnessRef(task.projectId, 'task', task.id);
      const agencyRef = task.agencyId ? await this.refs.getOrCreateHarnessRef(task.projectId, 'agency', task.agencyId) : null;
      const traceRef = task.debugTraceId ? await this.refs.getOrCreateHarnessRef(task.projectId, 'trace', task.debugTraceId) : null;
      await this.harness.append(task.projectId, {
        schemaVersion: 1,
        id: this.uuid(`task:${task.id}:${task.updatedAt?.toISOString() ?? task.status}`),
        type: 'task',
        entityRef: taskRef,
        checkpoint: task.status === 'completed' ? 'completed' : task.status === 'cancelled' ? 'cancelled' : 'failed',
        occurredAt: (task.updatedAt ?? new Date()).toISOString(),
        payload: {
          ref: taskRef,
          type: task.type,
          status: task.status,
          input: task.input ?? null,
          output: task.output ?? null,
          agencyRef,
          traceRef,
          createdAt: task.createdAt.toISOString(),
          updatedAt: task.updatedAt.toISOString(),
        },
      });
    } catch (error) {
      // A journal failure must never turn a successfully completed task into a failed task.
      this.logger.warn(`taskId="${task.id}" harness checkpoint failed: ${error instanceof Error ? error.message : String(error)}`);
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
    messages: Pick<MessageEntity, 'id' | 'role' | 'content' | 'input' | 'output' | 'streamParts' | 'createdAt'>[];
    occurredAt?: Date;
  }): Promise<void> {
    try {
      const status = await this.harness.status(input.projectId);
      if (!status.configured || status.state === 'incompatible') return;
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
        input.messages.map(async (message) => ({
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
    } catch (error) {
      this.logger.warn(`conversationId="${input.conversationId}" harness checkpoint failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private uuid(value: string): string {
    const bytes = createHash('sha256').update(value).digest().subarray(0, 16);
    bytes[6] = (bytes[6] & 0x0f) | 0x50;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = bytes.toString('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
}
