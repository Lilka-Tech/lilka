import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { ProjectHarnessService } from './project-harness.service';

/** Best-effort boundary between runtime completion and the Git-owned journal. */
@Injectable()
export class HarnessCheckpointService {
  constructor(
    private readonly harness: ProjectHarnessService,
    @InjectPinoLogger(HarnessCheckpointService.name) private readonly logger: PinoLogger,
  ) {}

  async taskCompleted(task: TaskEntity): Promise<void> {
    if (!task.projectId) return;
    try {
      const status = await this.harness.status(task.projectId);
      if (!status.configured || status.state === 'incompatible') return;
      await this.harness.append(task.projectId, {
        schemaVersion: 1,
        id: this.uuid(`task:${task.id}:${task.updatedAt?.toISOString() ?? task.status}`),
        type: 'task',
        entityRef: `task:${task.id}`,
        checkpoint: task.status === 'completed' ? 'completed' : task.status === 'cancelled' ? 'cancelled' : 'failed',
        occurredAt: (task.updatedAt ?? new Date()).toISOString(),
        payload: {
          id: task.id,
          status: task.status,
          input: task.input ?? null,
          output: task.output ?? null,
          terminalOutcome: task.terminalOutcome ?? null,
          agencyId: task.agencyId ?? null,
          agentId: task.agentId ?? null,
          revisionId: task.taskRevisionId ?? null,
        },
      });
    } catch (error) {
      // A journal failure must never turn a successfully completed task into a failed task.
      this.logger.warn(`taskId="${task.id}" harness checkpoint failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async conversationCompleted(input: { projectId: string; conversationId: string; messageId: string; textLength: number; occurredAt?: Date }): Promise<void> {
    try {
      const status = await this.harness.status(input.projectId);
      if (!status.configured || status.state === 'incompatible') return;
      const occurredAt = input.occurredAt ?? new Date();
      await this.harness.append(input.projectId, {
        schemaVersion: 1,
        id: this.uuid(`conversation:${input.conversationId}:message:${input.messageId}`),
        type: 'conversation',
        entityRef: `conversation:${input.conversationId}`,
        checkpoint: 'completed',
        occurredAt: occurredAt.toISOString(),
        payload: { conversationId: input.conversationId, assistantMessageId: input.messageId, textLength: input.textLength },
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
