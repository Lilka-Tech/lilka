import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { TaskRevisionEntity } from '../entities/task-revision.entity';
import { TaskRevisionExecutionStatus } from '../enums/workspace-lineage.enum';

@Injectable()
export class TaskRevisionRepository {
  constructor(
    @InjectPinoLogger(TaskRevisionRepository.name)
    private readonly logger: PinoLogger,
    @InjectRepository(TaskRevisionEntity)
    private readonly repository: Repository<TaskRevisionEntity>,
  ) {}

  async create(input: Partial<TaskRevisionEntity>): Promise<TaskRevisionEntity> {
    this.logger.debug(`input=${JSON.stringify({ taskId: input.taskId, lineageId: input.lineageId, headSha: input.headSha })}`);
    const result = await this.repository.save(this.repository.create(input));
    this.logger.debug(`completed revisionId="${result.id}"`);
    return result;
  }

  async findById(id: string): Promise<TaskRevisionEntity | null> {
    this.logger.debug(`input=revisionId="${id}"`);
    const result = await this.repository.findOne({ where: { id } });
    this.logger.debug(`completed found=${Boolean(result)}`);
    return result;
  }

  async findByTaskId(taskId: string): Promise<TaskRevisionEntity | null> {
    this.logger.debug(`input=taskId="${taskId}"`);
    const result = await this.repository.findOne({ where: { taskId }, order: { attempt: 'DESC' } });
    this.logger.debug(`completed found=${Boolean(result)}`);
    return result;
  }

  async findByExecutionAttempt(taskId: string, executionAttemptId: string, lineageId?: string): Promise<TaskRevisionEntity | null> {
    this.logger.debug(`input=${JSON.stringify({ taskId, executionAttemptId })}`);
    const result = await this.repository.findOne({ where: { taskId, executionAttemptId, ...(lineageId ? { lineageId } : {}) } });
    this.logger.debug(`completed found=${Boolean(result)}`);
    return result;
  }

  async findByLineageId(lineageId: string): Promise<TaskRevisionEntity[]> {
    this.logger.debug(`input=lineageId="${lineageId}"`);
    const result = await this.repository.find({ where: { lineageId }, order: { createdAt: 'ASC' } });
    this.logger.debug(`completed count=${result.length}`);
    return result;
  }

  async findByRevisionSetId(revisionSetId: string): Promise<TaskRevisionEntity[]> {
    return this.repository.find({ where: { revisionSetId }, order: { createdAt: 'ASC' } });
  }

  async findLatestPromotable(lineageId: string): Promise<TaskRevisionEntity | null> {
    return this.repository.findOne({
      where: { lineageId, executionStatus: TaskRevisionExecutionStatus.COMPLETED },
      order: { createdAt: 'DESC', attempt: 'DESC' },
    });
  }

  async updateReview(id: string, input: Pick<TaskRevisionEntity, 'reviewStatus'> & Partial<TaskRevisionEntity>): Promise<TaskRevisionEntity | null> {
    this.logger.debug(`input=${JSON.stringify({ id, reviewStatus: input.reviewStatus })}`);
    await this.repository.update(id, input);
    const result = await this.findById(id);
    this.logger.debug('completed');
    return result;
  }
}
