import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TaskEntity } from '../entities/task.entity';

interface TaskCreateData {
  agencyId: string;
  input: string;
  targetStepId?: string;
  dependsOnTaskId?: string;
}

interface TaskUpdateData {
  id: string;
  input?: string;
  output?: string | null;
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

  findAll() {
    return this.repo.find({ relations: ['agency'] });
  }

  findById(id: string) {
    return this.repo.findOne({ where: { id }, relations: ['agency'] });
  }

  findByStatus(status: TaskEntity['status']) {
    return this.repo.find({ where: { status }, relations: ['agency'] });
  }

  findByAgencyId(agencyId: string) {
    return this.repo.find({
      where: { agency: { id: agencyId } },
      relations: ['agency'],
    });
  }

  async createMany(inputs: TaskCreateData[]) {
    const tasks = inputs.map((input) =>
      this.repo.create({
        agencyId: input.agencyId,
        input: input.input,
        targetStepId: input.targetStepId,
        dependsOnTaskId: input.dependsOnTaskId,
        status: 'pending',
      }),
    );

    const saved = await this.repo.save(tasks);
    return this.repo.find({
      where: saved.map((t) => ({ id: t.id })),
      relations: ['agency'],
    });
  }

  async update(input: TaskUpdateData) {
    await this.repo.update(input.id, input);
    return this.findById(input.id);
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

  async updateExecutionState(
    id: string,
    status: TaskEntity['status'],
    output?: string | null,
  ) {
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
