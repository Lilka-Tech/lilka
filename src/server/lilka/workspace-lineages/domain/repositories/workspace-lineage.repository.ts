import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { WorkspaceLineageEntity } from '../entities/workspace-lineage.entity';

@Injectable()
export class WorkspaceLineageRepository {
  constructor(
    @InjectPinoLogger(WorkspaceLineageRepository.name)
    private readonly logger: PinoLogger,
    @InjectRepository(WorkspaceLineageEntity)
    private readonly repository: Repository<WorkspaceLineageEntity>,
  ) {}

  async create(input: Partial<WorkspaceLineageEntity>): Promise<WorkspaceLineageEntity> {
    this.logger.info(`input=${JSON.stringify({ rootTaskId: input.rootTaskId, repositoryPath: input.repositoryPath })}`);
    const result = await this.repository.save(this.repository.create(input));
    this.logger.info(`completed lineageId="${result.id}"`);
    return result;
  }

  async findById(id: string): Promise<WorkspaceLineageEntity | null> {
    this.logger.info(`input=lineageId="${id}"`);
    const result = await this.repository.findOne({ where: { id } });
    this.logger.info(`completed found=${Boolean(result)}`);
    return result;
  }

  async update(id: string, input: Partial<WorkspaceLineageEntity>): Promise<WorkspaceLineageEntity | null> {
    this.logger.info(`input=${JSON.stringify({ id, fields: Object.keys(input) })}`);
    await this.repository.update(id, input);
    const result = await this.findById(id);
    this.logger.info('completed');
    return result;
  }

  async claimContinuation(id: string, taskId: string): Promise<boolean> {
    this.logger.info(`input=${JSON.stringify({ id, taskId })}`);
    const result = await this.repository
      .createQueryBuilder()
      .update(WorkspaceLineageEntity)
      .set({ activeTaskId: taskId })
      .where('id = :id AND (activeTaskId IS NULL OR activeTaskId = :taskId)', { id, taskId })
      .execute();
    const claimed = (result.affected ?? 0) === 1;
    this.logger.info(`completed claimed=${claimed}`);
    return claimed;
  }

  async releaseContinuation(id: string, taskId: string): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ id, taskId })}`);
    await this.repository
      .createQueryBuilder()
      .update(WorkspaceLineageEntity)
      .set({ activeTaskId: null })
      .where('id = :id AND activeTaskId = :taskId', { id, taskId })
      .execute();
    this.logger.info('completed');
  }
}
