import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type DeepPartial, Repository } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeArtifactEntity } from '../../domain/entities/knowledge-artifact.entity';
import { KnowledgeArtifactRepository } from '../../domain/repositories/knowledge-artifact.repository';

@Injectable()
export class KnowledgeArtifactRepositoryAdapter implements KnowledgeArtifactRepository {
  constructor(
    @InjectRepository(KnowledgeArtifactEntity)
    private readonly repository: Repository<KnowledgeArtifactEntity>,
    @InjectPinoLogger(KnowledgeArtifactRepository.name) readonly _logger: PinoLogger,
  ) {}

  async findByLabId(labId: UUID): Promise<KnowledgeArtifactEntity[]> {
    return this.repository.find({ where: { labId }, order: { updatedAt: 'DESC' } });
  }

  async findById(id: UUID): Promise<KnowledgeArtifactEntity> {
    const artifact = await this.repository.findOne({ where: { id } });
    if (!artifact) throw new NotFoundException(`Knowledge artifact with id ${id} not found`);
    return artifact;
  }

  async create(data: DeepPartial<KnowledgeArtifactEntity>): Promise<KnowledgeArtifactEntity> {
    const result = await this.repository.save(data);
    return this.findById(result.id as UUID);
  }

  async update(id: UUID, data: DeepPartial<KnowledgeArtifactEntity>): Promise<KnowledgeArtifactEntity> {
    await this.findById(id);
    await this.repository.update(id, data as unknown as Record<string, unknown>);
    return this.findById(id);
  }

  async delete(id: UUID): Promise<void> {
    const _artifact = await this.findById(id);
    await this.repository.delete(id);
  }
}
