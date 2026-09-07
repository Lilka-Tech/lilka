import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { randomUUID } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type DeepPartial, Repository } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { runSerializedManagerTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { assertUniqueResourceName } from '@/server/lilka/shared/domain/resource-name-uniqueness';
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

  async projectExists(projectId: UUID): Promise<boolean> {
    return this.repository.manager.getRepository(ProjectEntity).existsBy({ id: projectId });
  }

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
    return runSerializedManagerTransaction(this.repository.manager, async (manager) => {
      const repository = manager.getRepository(KnowledgeLabEntity);
      const existing = await repository.findBy({ projectId: data.projectId as UUID });
      assertUniqueResourceName('Knowledge Lab', data.name ?? '', existing);
      const result = await repository.save(data);
      return repository.findOneOrFail({ where: { id: result.id as UUID }, relations: [...this.labRelations] });
    });
  }

  async update(id: UUID, data: DeepPartial<KnowledgeLabEntity>): Promise<KnowledgeLabEntity> {
    return runSerializedManagerTransaction(this.repository.manager, async (manager) => {
      const repository = manager.getRepository(KnowledgeLabEntity);
      const current = await repository.findOneOrFail({ where: { id } });
      if (data.name !== undefined) {
        assertUniqueResourceName('Knowledge Lab', data.name, await repository.findBy({ projectId: current.projectId }), id);
      }
      await repository.update(id, data as unknown as Record<string, unknown>);
      return repository.findOneOrFail({ where: { id }, relations: [...this.labRelations] });
    });
  }

  async delete(id: UUID): Promise<KnowledgeLabEntity> {
    const lab = await this.findById(id);
    await runSerializedManagerTransaction(this.repository.manager, async (manager) => {
      await manager.query(
        "UPDATE knowledge_ingestion_job_entity SET status = 'cancelled', leaseOwner = NULL, leaseExpiresAt = NULL, updatedAt = CURRENT_TIMESTAMP WHERE labId = ? AND status IN ('pending', 'running')",
        [id],
      );
      await manager.query('DELETE FROM agent_knowledge_lab_binding_entity WHERE labId = ?', [id]);
      try {
        await manager.query('DELETE FROM knowledge_chunk_fts WHERE labId = ?', [id]);
      } catch (error) {
        // Legacy databases may not have completed the FTS preparation yet.
        if (!/no such table:\s*(?:main\.)?knowledge_chunk_fts/i.test(error instanceof Error ? error.message : String(error))) throw error;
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
