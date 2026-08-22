import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type DeepPartial, Repository } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeLabEntity } from '../../domain/entities/knowledge-lab.entity';
import { KnowledgeLabRepository } from '../../domain/repositories/knowledge-lab.repository';

@Injectable()
export class KnowledgeLabRepositoryAdapter implements KnowledgeLabRepository {
  private readonly labRelations = ['sources', 'artifacts'] as const;

  constructor(
    @InjectRepository(KnowledgeLabEntity)
    private readonly repository: Repository<KnowledgeLabEntity>,
    @InjectPinoLogger(KnowledgeLabRepository.name) readonly _logger: PinoLogger,
  ) {}

  async findAll(): Promise<KnowledgeLabEntity[]> {
    return this.repository.find({ relations: [...this.labRelations], order: { updatedAt: 'DESC' } });
  }

  async findById(id: UUID): Promise<KnowledgeLabEntity> {
    const lab = await this.repository.findOne({ where: { id }, relations: [...this.labRelations] });
    if (!lab) throw new NotFoundException(`Knowledge lab with id ${id} not found`);
    return lab;
  }

  async findByProjectId(projectId: UUID): Promise<KnowledgeLabEntity[]> {
    return this.repository.find({ where: { projectId }, relations: [...this.labRelations], order: { updatedAt: 'DESC' } });
  }

  async create(data: DeepPartial<KnowledgeLabEntity>): Promise<KnowledgeLabEntity> {
    const result = await this.repository.save(data);
    return this.findById(result.id as UUID);
  }

  async update(id: UUID, data: DeepPartial<KnowledgeLabEntity>): Promise<KnowledgeLabEntity> {
    await this.findById(id);
    await this.repository.update(id, data as unknown as Record<string, unknown>);
    return this.findById(id);
  }

  async delete(id: UUID): Promise<KnowledgeLabEntity> {
    const lab = await this.findById(id);
    await this.repository.delete(id);
    return lab;
  }
}
