import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { CloudRunState } from '@/server/shared/cloud/cloud-job.contract';
import { CloudTaskCommentEntity, CloudTaskEntity, type CloudTaskStatus } from '../entities/cloud-task.entity';

/**
 * Database-only projection used by the runner process (no in-memory live events).
 */
@Injectable()
export class CloudTaskProjectionService {
  constructor(
    @InjectRepository(CloudTaskEntity) private readonly tasks: Repository<CloudTaskEntity>,
    @InjectRepository(CloudTaskCommentEntity) private readonly comments: Repository<CloudTaskCommentEntity>,
  ) {}

  async syncFromRunStatus(cloudRunId: string, runStatus: CloudRunState, outcome?: Record<string, unknown> | null): Promise<CloudTaskEntity | null> {
    const task = await this.tasks.findOneBy({ cloudRunId });
    if (!task) return null;
    const next = mapRunStatusToTaskStatus(runStatus);
    if (task.status === next && !isTerminal(next)) return task;
    task.status = next;
    if (isTerminal(next)) {
      task.terminalAt = new Date();
      if (outcome && typeof outcome.output === 'string') task.output = outcome.output;
      else if (outcome) task.output = JSON.stringify(outcome);
    }
    return this.tasks.save(task);
  }

  async appendAgentComment(input: {
    cloudRunId: string;
    body: string;
    stepId?: string | null;
    authorName?: string | null;
  }): Promise<CloudTaskCommentEntity | null> {
    const task = await this.tasks.findOneBy({ cloudRunId: input.cloudRunId });
    if (!task) return null;
    return this.comments.save(
      this.comments.create({
        id: randomUUID(),
        tenantId: task.tenantId,
        taskId: task.id,
        stepId: input.stepId ?? null,
        authorType: 'agent',
        authorName: input.authorName ?? 'Agent',
        body: input.body.trim(),
      }),
    );
  }
}

function mapRunStatusToTaskStatus(runStatus: CloudRunState): CloudTaskStatus {
  switch (runStatus) {
    case 'queued':
    case 'claimed':
      return 'pending';
    case 'provisioning':
    case 'running':
    case 'cancel_requested':
      return 'running';
    case 'succeeded':
      return 'completed';
    case 'cancelled':
      return 'cancelled';
    case 'failed':
    case 'timed_out':
      return 'failed';
    default:
      return 'running';
  }
}

function isTerminal(status: CloudTaskStatus): boolean {
  return status === 'completed' || status === 'failed' || status === 'cancelled';
}
