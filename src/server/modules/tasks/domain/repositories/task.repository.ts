import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TaskEntity, type TaskType } from '../entities/task.entity';

interface TaskCreateData {
  type: TaskType;
  input?: string;
  agentId?: string;
  agencyId?: string;
  stepId?: string;
  commandId?: string;
  targetStepId?: string;
  dependsOnTaskId?: string;
}

interface TaskUpdateData {
  id: string;
  input?: string;
  output?: string | null;
  agentId?: string | null;
  targetStepId?: string;
  dependsOnTaskId?: string;
  completedStepIds?: string[];
  status?: TaskEntity['status'];
}

@Injectable()
export class TaskRepository {
  constructor(
    @InjectRepository(TaskEntity)
    private readonly repo: Repository<TaskEntity>,
  ) {}

  findAll(filter?: { type?: TaskType; status?: TaskEntity['status']; agencyId?: string }) {
    const where: any = {};
    if (filter?.type) where.type = filter.type;
    if (filter?.status) where.status = filter.status;
    if (filter?.agencyId) where.agencyId = filter.agencyId;
    return this.repo.find({ where, relations: ['agency', 'agent'], order: { createdAt: 'DESC' } });
  }

  findById(id: string) {
    return this.repo.findOne({ where: { id }, relations: ['agency', 'agent', 'messages'] });
  }

  findByStatus(status: TaskEntity['status']) {
    return this.repo.find({ where: { status }, relations: ['agency', 'agent'] });
  }

  findByAgencyId(agencyId: string) {
    return this.repo.find({
      where: { agency: { id: agencyId } },
      relations: ['agency', 'agent'],
      order: { createdAt: 'DESC' },
    });
  }

  async create(data: TaskCreateData) {
    const task = this.repo.create({
      type: data.type,
      input: data.input ?? '',
      agentId: data.agentId,
      agencyId: data.agencyId,
      stepId: data.stepId,
      commandId: data.commandId,
      targetStepId: data.targetStepId,
      dependsOnTaskId: data.dependsOnTaskId,
      status: 'pending',
    });
    const saved = await this.repo.save(task);
    return this.findById(saved.id);
  }

  async createMany(inputs: TaskCreateData[]) {
    const tasks = inputs.map((input) =>
      this.repo.create({
        type: input.type,
        input: input.input ?? '',
        agentId: input.agentId,
        agencyId: input.agencyId,
        stepId: input.stepId,
        commandId: input.commandId,
        targetStepId: input.targetStepId,
        dependsOnTaskId: input.dependsOnTaskId,
        status: 'pending',
      }),
    );
    const saved = await this.repo.save(tasks);
    return this.repo.find({
      where: saved.map((t) => ({ id: t.id })),
      relations: ['agency', 'agent'],
    });
  }

  async update(input: TaskUpdateData) {
    const { id, ...fields } = input;
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      if (v !== undefined) clean[k] = v;
    }
    if (Object.keys(clean).length > 0) {
      await this.repo.update(id, clean);
    }
    return this.findById(id);
  }

  async delete(id: string) {
    const task = await this.findById(id);
    if (task) await this.repo.delete(id);
    return task;
  }

  async save(task: TaskEntity) {
    await this.repo.save(task);
    return this.findById(task.id) as Promise<TaskEntity>;
  }

  async updateStatus(id: string, status: TaskEntity['status']) {
    await this.repo.update(id, { status });
  }

  async updateExecutionState(id: string, status: TaskEntity['status'], output?: string | null) {
    await this.repo.update(id, {
      status,
      ...(output !== undefined ? { output } : {}),
    });
  }

  async resetForRetry(id: string) {
    await this.repo.update(id, {
      status: 'pending',
      completedStepIds: [],
      output: null,
    });
  }
}
