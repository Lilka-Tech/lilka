import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type FindOptionsWhere, Repository } from 'typeorm';
import { TaskEntity, type TaskType } from '../entities/task.entity';
import type {
  TaskCreatePayload as TaskCreateData,
  TaskUpdatePayload as TaskUpdateData,
} from '../types/task-persistence.type';
import { PinoLogger } from 'nestjs-pino';

@Injectable()
export class TaskRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(TaskEntity)
    private readonly repo: Repository<TaskEntity>,
  ) {
    this.logger.setContext(TaskRepository.name);
  }

  findAll(filter?: { type?: TaskType; status?: TaskEntity['status']; agencyId?: string }) {
    this.logger.info('Fetching all tasks from DB');
    const where: FindOptionsWhere<TaskEntity> = {};
    if (filter?.type) where.type = filter.type;
    if (filter?.status) where.status = filter.status;
    if (filter?.agencyId) where.agencyId = filter.agencyId;
    return this.repo.find({ where, relations: ['agency'], order: { createdAt: 'DESC' } });
  }

  findById(id: string) {
    this.logger.info(`Fetching task ${id} from DB`);
    return this.repo.findOne({ where: { id: id as string }, relations: ['agency', 'messages'] });
  }

  findByStatus(status: TaskEntity['status']) {
    return this.repo.find({ where: { status }, relations: ['agency'] });
  }

  findByAgencyId(agencyId: string) {
    return this.repo.find({
      where: { agency: { id: agencyId as string } },
      relations: ['agency'],
      order: { createdAt: 'DESC' },
    });
  }

  async create(data: TaskCreateData) {
    const task = this.repo.create({
      type: data.type,
      input: data.input ?? '',
      agencyId: data.agencyId as string,
      stepId: data.stepId as string,
      commandId: data.commandId as string,
      targetStepId: data.targetStepId as string,
      dependsOnTaskId: data.dependsOnTaskId as string,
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
        agencyId: input.agencyId as string,
        stepId: input.stepId as string,
        commandId: input.commandId as string,
        targetStepId: input.targetStepId as string,
        dependsOnTaskId: input.dependsOnTaskId as string,
        status: 'pending',
      }),
    );
    const saved = await this.repo.save(tasks);
    return this.repo.find({
      where: saved.map((t) => ({ id: t.id as string })),
      relations: ['agency'],
    });
  }

  async update(input: TaskUpdateData) {
    const { id, ...fields } = input;
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      if (v !== undefined) clean[k] = v;
    }
    if (Object.keys(clean).length > 0) {
      await this.repo.update(id as string, clean);
    }
    return this.findById(id);
  }

  async delete(id: string) {
    const task = await this.findById(id);
    if (task) await this.repo.delete(id as string);
    return task;
  }

  async save(task: TaskEntity) {
    await this.repo.save(task);
    return this.findById(task.id) as Promise<TaskEntity>;
  }

  async updateStatus(id: string, status: TaskEntity['status']) {
    await this.repo.update(id as string, { status });
  }

  async updateExecutionState(id: string, status: TaskEntity['status'], output?: string | null) {
    await this.repo.update(id as string, {
      status,
      ...(output !== undefined ? { output } : {}),
    });
  }

  async resetForRetry(id: string) {
    await this.repo.update(id as string, {
      status: 'pending',
      completedStepIds: [],
      output: null,
    });
  }
}
