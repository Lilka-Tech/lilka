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
    this.logger.debug(`input=${JSON.stringify({ lineageId: input.lineageId, initialSha: input.initialSha })}`);
    const result = await this.repository.save(this.repository.create(input));
    this.logger.debug(`completed sessionId="${result.id}" ordinal=${result.ordinal}`);
    return result;
  }

  async findById(id: string): Promise<WorkspaceSessionEntity | null> {
    this.logger.debug(`input=sessionId="${id}"`);
    const result = await this.repository.findOne({ where: { id } });
    this.logger.debug(`completed found=${Boolean(result)}`);
    return result;
  }

  async findActiveByLineageId(lineageId: string): Promise<WorkspaceSessionEntity | null> {
    this.logger.debug(`input=lineageId="${lineageId}"`);
    const result = await this.repository.findOne({ where: { lineageId, status: WorkspaceSessionStatus.ACTIVE }, order: { ordinal: 'DESC' } });
    this.logger.debug(`completed found=${Boolean(result)}`);
    return result;
  }

  async findByLineageId(lineageId: string): Promise<WorkspaceSessionEntity[]> {
    this.logger.debug(`input=lineageId="${lineageId}"`);
    const result = await this.repository.find({ where: { lineageId }, order: { ordinal: 'ASC' } });
    this.logger.debug(`completed count=${result.length}`);
    return result;
  }

  async findActiveByRootId(workspaceRootId: string): Promise<WorkspaceSessionEntity[]> {
    return this.repository.find({ where: { workspaceRootId, status: WorkspaceSessionStatus.ACTIVE }, order: { createdAt: 'ASC' } });
  }

  async nextOrdinal(lineageId: string): Promise<number> {
    const latest = await this.repository.findOne({ where: { lineageId }, order: { ordinal: 'DESC' } });
    return (latest?.ordinal ?? 0) + 1;
  }

  async update(id: string, input: Partial<WorkspaceSessionEntity>): Promise<WorkspaceSessionEntity | null> {
    this.logger.debug(`input=${JSON.stringify({ id, fields: Object.keys(input) })}`);
    const existing = await this.findById(id);
    if (!existing) return null;
    const result = await this.repository.save(this.repository.merge(existing, input));
    this.logger.debug('completed');
    return result;
  }
}
