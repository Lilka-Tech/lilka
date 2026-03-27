import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreateTaskInput, UpdateTaskInput } from '../../inbound/dtos/task.dtos';
import { TaskEntity } from '../entities/task.entity';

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

  async createMany(inputs: CreateTaskInput[]) {
    const tasks = inputs.map((input) =>
      this.repo.create({
        agency: { id: input.agencyId } as any,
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

  async update(input: UpdateTaskInput) {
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
}
