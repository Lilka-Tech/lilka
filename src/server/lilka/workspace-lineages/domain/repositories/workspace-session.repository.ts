import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { WorkspaceSessionEntity } from '../entities/workspace-session.entity';
import { WorkspaceSessionStatus } from '../enums/workspace-lineage.enum';

@Injectable()
export class WorkspaceSessionRepository {
  constructor(
    @InjectPinoLogger(WorkspaceSessionRepository.name) private readonly logger: PinoLogger,
    @InjectRepository(WorkspaceSessionEntity) private readonly repository: Repository<WorkspaceSessionEntity>,
  ) {}

  async create(input: Partial<WorkspaceSessionEntity>): Promise<WorkspaceSessionEntity> {
    this.logger.info(`input=${JSON.stringify({ lineageId: input.lineageId, initialSha: input.initialSha })}`);
    const result = await this.repository.save(this.repository.create(input));
    this.logger.info(`completed sessionId="${result.id}" ordinal=${result.ordinal}`);
    return result;
  }

  async findById(id: string): Promise<WorkspaceSessionEntity | null> {
    this.logger.info(`input=sessionId="${id}"`);
    const result = await this.repository.findOne({ where: { id } });
    this.logger.info(`completed found=${Boolean(result)}`);
    return result;
  }

  async findActiveByLineageId(lineageId: string): Promise<WorkspaceSessionEntity | null> {
    this.logger.info(`input=lineageId="${lineageId}"`);
    const result = await this.repository.findOne({ where: { lineageId, status: WorkspaceSessionStatus.ACTIVE }, order: { ordinal: 'DESC' } });
    this.logger.info(`completed found=${Boolean(result)}`);
    return result;
  }

  async findByLineageId(lineageId: string): Promise<WorkspaceSessionEntity[]> {
    this.logger.info(`input=lineageId="${lineageId}"`);
    const result = await this.repository.find({ where: { lineageId }, order: { ordinal: 'ASC' } });
    this.logger.info(`completed count=${result.length}`);
    return result;
  }

  async nextOrdinal(lineageId: string): Promise<number> {
    const latest = await this.repository.findOne({ where: { lineageId }, order: { ordinal: 'DESC' } });
    return (latest?.ordinal ?? 0) + 1;
  }

  async update(id: string, input: Partial<WorkspaceSessionEntity>): Promise<WorkspaceSessionEntity | null> {
    this.logger.info(`input=${JSON.stringify({ id, fields: Object.keys(input) })}`);
    await this.repository.update(id, input);
    const result = await this.findById(id);
    this.logger.info('completed');
    return result;
  }
}
