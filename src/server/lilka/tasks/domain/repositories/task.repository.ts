import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { type FindOptionsWhere, Repository } from 'typeorm';
import { TaskEntity, type TaskType } from '../entities/task.entity';
import type { TaskCreatePayload as TaskCreateData, TaskUpdatePayload as TaskUpdateData } from '../types/task-persistence.type';

@Injectable()
export class TaskRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(TaskEntity)
    private readonly repo: Repository<TaskEntity>,
  ) {}

  findAll(filter?: { type?: TaskType; status?: TaskEntity['status']; agencyId?: string }) {
    this.logger.info(`input=${JSON.stringify(filter)}`);
    const where: FindOptionsWhere<TaskEntity> = {};
    if (filter?.type) where.type = filter.type;
    if (filter?.status) where.status = filter.status;
    if (filter?.agencyId) where.agencyId = filter.agencyId;
    const result = this.repo.find({ where, relations: ['agency'], order: { createdAt: 'DESC' } });
    this.logger.info('completed');
    return result;
  }

  findById(id: string) {
    this.logger.info(`input=${id}`);
    const result = this.repo.findOne({ where: { id: id as string }, relations: ['agency', 'messages'] });
    this.logger.info('completed');
    return result;
  }

  findByStatus(status: TaskEntity['status']) {
    this.logger.info(`input=${status}`);
    const result = this.repo.find({ where: { status }, relations: ['agency'] });
    this.logger.info('completed');
    return result;
  }

  findByAgencyId(agencyId: string) {
    this.logger.info(`input=${agencyId}`);
    const result = this.repo.find({
      where: { agency: { id: agencyId as string } },
      relations: ['agency'],
      order: { createdAt: 'DESC' },
    });
    this.logger.info('completed');
    return result;
  }

  async create(data: TaskCreateData) {
    this.logger.info(`input=${JSON.stringify(data)}`);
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
    const result = await this.findById(saved.id);
    this.logger.info('completed');
    return result;
  }

  async createMany(inputs: TaskCreateData[]) {
    this.logger.info(`input=${JSON.stringify(inputs)}`);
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
    const result = this.repo.find({
      where: saved.map((t) => ({ id: t.id as string })),
      relations: ['agency'],
    });
    this.logger.info('completed');
    return result;
  }

  async update(input: TaskUpdateData) {
    this.logger.info(`input=${JSON.stringify(input)}`);
    const { id, ...fields } = input;
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      if (v !== undefined) clean[k] = v;
    }
    if (Object.keys(clean).length > 0) {
      await this.repo.update(id as string, clean);
    }
    const result = await this.findById(id);
    this.logger.info('completed');
    return result;
  }

  async delete(id: string) {
    this.logger.info(`input=${id}`);
    const task = await this.findById(id);
    if (task) await this.repo.delete(id as string);
    this.logger.info('completed');
    return task;
  }

  async save(task: TaskEntity) {
    this.logger.info(`input=${task.id}`);
    await this.repo.save(task);
    const result = this.findById(task.id) as Promise<TaskEntity>;
    this.logger.info('completed');
    return result;
  }

  async updateStatus(id: string, status: TaskEntity['status']) {
    this.logger.info(`input=${JSON.stringify({ id, status })}`);
    await this.repo.update(id as string, { status });
    this.logger.info('completed');
  }

  async updateExecutionState(id: string, status: TaskEntity['status'], output?: string | null) {
    this.logger.info(`input=${JSON.stringify({ id, status, output })}`);
    await this.repo.update(id as string, {
      status,
      ...(output !== undefined ? { output } : {}),
    });
    this.logger.info('completed');
  }

  async resetForRetry(id: string) {
    this.logger.info(`input=${id}`);
    await this.repo.update(id as string, {
      status: 'pending',
      completedStepIds: [],
      output: null,
    });
    this.logger.info('completed');
  }
}
