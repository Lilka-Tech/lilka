import { randomUUID } from 'node:crypto';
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
    await this.repository.manager.transaction(async (manager) => {
      await manager.query(
        "UPDATE knowledge_ingestion_job_entity SET status = 'cancelled', leaseOwner = NULL, leaseExpiresAt = NULL, updatedAt = CURRENT_TIMESTAMP WHERE labId = ? AND status IN ('pending', 'running')",
        [id],
      );
      await manager.query('DELETE FROM agent_knowledge_lab_binding_entity WHERE labId = ?', [id]);
      try {
        await manager.query('DELETE FROM knowledge_chunk_fts WHERE labId = ?', [id]);
      } catch {
        // Legacy databases may not have completed the FTS preparation yet.
      }
      await manager.query(
        'INSERT INTO knowledge_audit_event (id, projectId, labId, action, actor, details, createdAt) VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)',
        [randomUUID(), lab.projectId, id, 'lab.deleted', 'local-user', JSON.stringify({ name: lab.name, sourceCount: lab.sources?.length ?? 0 })],
      );
      await manager.getRepository(KnowledgeLabEntity).delete(id);
    });
    return lab;
  }
}
