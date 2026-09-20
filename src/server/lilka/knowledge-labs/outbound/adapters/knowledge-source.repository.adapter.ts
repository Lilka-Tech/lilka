import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type DeepPartial, Not, Repository } from 'typeorm';
import { KnowledgeSourceStatus } from '@/server/shared/enums/knowledge-labs/knowledge-source-status.enum';
import { runSerializedRepositoryWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeSourceEntity } from '../../domain/entities/knowledge-source.entity';
import { KnowledgeSourceRepository } from '../../domain/repositories/knowledge-source.repository';

@Injectable()
export class KnowledgeSourceRepositoryAdapter implements KnowledgeSourceRepository {
  constructor(
    @InjectRepository(KnowledgeSourceEntity)
    private readonly repository: Repository<KnowledgeSourceEntity>,
    @InjectPinoLogger(KnowledgeSourceRepository.name) readonly _logger: PinoLogger,
  ) {}

  async findByLabId(labId: UUID): Promise<KnowledgeSourceEntity[]> {
    return this.repository.find({ where: { labId }, order: { createdAt: 'DESC' } });
  }

  async findById(id: UUID): Promise<KnowledgeSourceEntity> {
    const source = await this.repository.findOne({ where: { id }, relations: ['lab'] });
    if (!source) throw new NotFoundException(`Knowledge source with id ${id} not found`);
    return source;
  }

  async create(data: DeepPartial<KnowledgeSourceEntity>): Promise<KnowledgeSourceEntity> {
    const result = await runSerializedRepositoryWrite(this.repository, () => this.repository.save(data));
    return this.findById(result.id as UUID);
  }

  async update(id: UUID, data: DeepPartial<KnowledgeSourceEntity>): Promise<KnowledgeSourceEntity> {
    await this.findById(id);
    // A late ingestion stage must never reactivate a source removed by the user.
    const criteria = data.status && data.status !== KnowledgeSourceStatus.DISABLED ? { id, status: Not(KnowledgeSourceStatus.DISABLED) } : { id };
    await runSerializedRepositoryWrite(this.repository, () => this.repository.update(criteria, data as unknown as Record<string, unknown>));
    return this.findById(id);
  }

  async delete(id: UUID): Promise<KnowledgeSourceEntity> {
    const source = await this.findById(id);
    await runSerializedRepositoryWrite(this.repository, () => this.repository.delete(id));
    return source;
  }

  async findPendingOrStale(): Promise<KnowledgeSourceEntity[]> {
    return this.repository.find({
      where: [{ status: KnowledgeSourceStatus.PENDING }, { status: KnowledgeSourceStatus.STALE }],
    });
  }
}
