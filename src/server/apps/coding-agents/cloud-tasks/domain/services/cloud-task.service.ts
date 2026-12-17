import { randomUUID } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { CloudRunState } from '@/server/shared/cloud/cloud-job.contract';
import { CloudTaskCommentEntity, CloudTaskEntity, type CloudTaskStatus } from '../entities/cloud-task.entity';
import { CloudProjectAuthService } from './cloud-project-auth.service';
import { CloudTaskLiveEventService } from './cloud-task-live-event.service';
import { CloudTaskProjectionService } from './cloud-task-projection.service';

export type CreateCloudTaskInput = {
  tenantId: string;
  projectId: string;
  agencyId: string;
  cloudRunId: string;
  trigger: Record<string, unknown>;
  status?: CloudTaskStatus;
};

@Injectable()
export class CloudTaskService {
  constructor(
    @InjectRepository(CloudTaskEntity) private readonly tasks: Repository<CloudTaskEntity>,
    @InjectRepository(CloudTaskCommentEntity) private readonly comments: Repository<CloudTaskCommentEntity>,
    private readonly liveEvents: CloudTaskLiveEventService,
    private readonly projection: CloudTaskProjectionService,
    private readonly projectAuth: CloudProjectAuthService,
  ) {}

  async findById(tenantId: string, taskId: string): Promise<CloudTaskEntity | null> {
    return this.tasks.findOneBy({ id: taskId, tenantId });
  }

  async requireById(tenantId: string, taskId: string): Promise<CloudTaskEntity> {
    const task = await this.findById(tenantId, taskId);
    if (!task) throw new NotFoundException('Cloud task not found');
    return task;
  }

  async createForRun(input: CreateCloudTaskInput): Promise<CloudTaskEntity> {
    await this.projectAuth.assertProjectInTenant(input.tenantId, input.projectId);
    const existing = await this.tasks.findOneBy({ cloudRunId: input.cloudRunId });
    if (existing) return existing;
    const task = await this.tasks.save(
      this.tasks.create({
        tenantId: input.tenantId,
        projectId: input.projectId,
        agencyId: input.agencyId,
        cloudRunId: input.cloudRunId,
        status: input.status ?? 'pending',
        executionVenue: 'cloud',
        trigger: input.trigger,
      }),
    );
    this.liveEvents.publish(input.agencyId, { type: 'task.created', agencyId: input.agencyId, task: this.toTaskPayload(task) });
    return task;
  }

  async syncFromRunStatus(cloudRunId: string, runStatus: CloudRunState, outcome?: Record<string, unknown> | null): Promise<CloudTaskEntity | null> {
    const before = await this.tasks.findOneBy({ cloudRunId });
    const saved = await this.projection.syncFromRunStatus(cloudRunId, runStatus, outcome);
    if (!saved || before?.status === saved.status) return saved;
    const eventType =
      saved.status === 'completed' ? 'task.completed' : saved.status === 'failed' || saved.status === 'cancelled' ? 'task.failed' : 'task.status';
    this.liveEvents.publish(saved.agencyId, { type: eventType, agencyId: saved.agencyId, task: this.toTaskPayload(saved) });
    return saved;
  }

  async appendAgentComment(input: {
    cloudRunId: string;
    body: string;
    stepId?: string | null;
    authorName?: string | null;
  }): Promise<CloudTaskCommentEntity | null> {
    const task = await this.tasks.findOneBy({ cloudRunId: input.cloudRunId });
    if (!task) return null;
    return this.saveComment(task, {
      stepId: input.stepId ?? null,
      authorType: 'agent',
      authorName: input.authorName ?? 'Agent',
      body: input.body,
    });
  }

  async appendUserComment(input: { tenantId: string; taskId: string; body: string; authorName?: string | null }): Promise<CloudTaskCommentEntity> {
    const task = await this.tasks.findOneBy({ id: input.taskId, tenantId: input.tenantId });
    if (!task) throw new NotFoundException('Cloud task not found');
    return this.saveComment(task, {
      stepId: null,
      authorType: 'user',
      authorName: input.authorName ?? 'Human',
      body: input.body,
    });
  }

  async resetTaskForRetry(taskId: string, tenantId: string): Promise<CloudTaskEntity> {
    const task = await this.tasks.findOneBy({ id: taskId, tenantId });
    if (!task) throw new NotFoundException('Cloud task not found');
    task.status = 'pending';
    task.terminalAt = null;
    task.output = null;
    const saved = await this.tasks.save(task);
    this.liveEvents.publish(saved.agencyId, {
      type: 'task.status',
      agencyId: saved.agencyId,
      task: this.toTaskPayload(saved),
    });
    return saved;
  }

  private async saveComment(
    task: CloudTaskEntity,
    input: { stepId: string | null; authorType: 'agent' | 'user' | 'system'; authorName: string; body: string },
  ): Promise<CloudTaskCommentEntity> {
    const comment = await this.comments.save(
      this.comments.create({
        id: randomUUID(),
        tenantId: task.tenantId,
        taskId: task.id,
        stepId: input.stepId,
        authorType: input.authorType,
        authorName: input.authorName,
        body: input.body.trim(),
      }),
    );
    this.liveEvents.publish(task.agencyId, {
      type: 'task.comment',
      agencyId: task.agencyId,
      task: this.toTaskPayload(task),
      comment: this.toCommentPayload(comment),
    });
    return comment;
  }

  async listAgencySnapshot(tenantId: string, agencyId: string): Promise<{ tasks: CloudTaskEntity[]; comments: CloudTaskCommentEntity[] }> {
    const tasks = await this.tasks.find({ where: { tenantId, agencyId }, order: { createdAt: 'DESC' }, take: 100 });
    if (!tasks.length) return { tasks: [], comments: [] };
    const comments = await this.comments
      .createQueryBuilder('comment')
      .where('comment.taskId IN (:...taskIds)', { taskIds: tasks.map((task) => task.id) })
      .orderBy('comment.createdAt', 'ASC')
      .getMany();
    return { tasks, comments };
  }

  listTenantTasks(tenantId: string): Promise<CloudTaskEntity[]> {
    return this.tasks.find({ where: { tenantId }, order: { createdAt: 'DESC' }, take: 100 });
  }

  listAgencyTasks(tenantId: string, agencyId: string): Promise<CloudTaskEntity[]> {
    return this.tasks.find({ where: { tenantId, agencyId }, order: { createdAt: 'DESC' }, take: 100 });
  }

  async listAccessibleTaskPayloads(tenantId: string, userId: string, agencyId?: string): Promise<Record<string, unknown>[]> {
    const tasks = agencyId ? await this.listAgencyTasks(tenantId, agencyId) : await this.listTenantTasks(tenantId);
    const accessible = await this.projectAuth.listMemberProjectIds(userId, tenantId);
    return tasks.filter((task) => accessible.has(task.projectId)).map((task) => this.toTaskPayload(task));
  }

  async listTaskComments(tenantId: string, taskId: string): Promise<CloudTaskCommentEntity[]> {
    return this.comments.find({ where: { tenantId, taskId }, order: { createdAt: 'ASC' }, take: 200 });
  }

  toTaskPayload(task: CloudTaskEntity): Record<string, unknown> {
    return {
      id: task.id,
      tenantId: task.tenantId,
      projectId: task.projectId,
      agencyId: task.agencyId,
      cloudRunId: task.cloudRunId,
      status: task.status,
      executionVenue: task.executionVenue,
      trigger: task.trigger,
      output: task.output ?? null,
      terminalAt: task.terminalAt?.toISOString() ?? null,
      createdAt: task.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
    };
  }

  toCommentPayload(comment: CloudTaskCommentEntity): Record<string, unknown> {
    return {
      id: comment.id,
      taskId: comment.taskId,
      stepId: comment.stepId ?? null,
      authorType: comment.authorType,
      authorName: comment.authorName ?? null,
      body: comment.body,
      createdAt: comment.createdAt.toISOString(),
    };
  }
}
