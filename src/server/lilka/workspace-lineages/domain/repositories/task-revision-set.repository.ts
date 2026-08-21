import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TaskRevisionSetEntity } from '../entities/task-revision-set.entity';

@Injectable()
export class TaskRevisionSetRepository {
  constructor(@InjectRepository(TaskRevisionSetEntity) private readonly repository: Repository<TaskRevisionSetEntity>) {}

  create(input: Partial<TaskRevisionSetEntity>): Promise<TaskRevisionSetEntity> {
    return this.repository.save(this.repository.create(input));
  }

  findById(id: string): Promise<TaskRevisionSetEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  findByExecutionAttempt(taskId: string, executionAttemptId: string): Promise<TaskRevisionSetEntity | null> {
    return this.repository.findOne({ where: { taskId, executionAttemptId } });
  }

  async nextAttempt(taskId: string): Promise<number> {
    const latest = await this.repository.findOne({ where: { taskId }, order: { attempt: 'DESC' } });
    return (latest?.attempt ?? 0) + 1;
  }

  async update(id: string, input: Partial<TaskRevisionSetEntity>): Promise<TaskRevisionSetEntity | null> {
    await this.repository.update(id, input);
    return this.findById(id);
  }
}
