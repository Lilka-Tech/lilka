import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type DeepPartial, Repository } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeNoteEntity } from '../../domain/entities/knowledge-note.entity';
import { KnowledgeNoteRepository } from '../../domain/repositories/knowledge-note.repository';

@Injectable()
export class KnowledgeNoteRepositoryAdapter implements KnowledgeNoteRepository {
  constructor(
    @InjectRepository(KnowledgeNoteEntity)
    private readonly repository: Repository<KnowledgeNoteEntity>,
    @InjectPinoLogger(KnowledgeNoteRepository.name) readonly _logger: PinoLogger,
  ) {}

  async findByLabId(labId: UUID, options?: { status?: string }): Promise<KnowledgeNoteEntity[]> {
    const where: Record<string, unknown> = { labId };
    if (options?.status) where.status = options.status;
    return this.repository.find({ where, order: { updatedAt: 'DESC' } });
  }

  async findById(id: UUID): Promise<KnowledgeNoteEntity> {
    const note = await this.repository.findOne({ where: { id } });
    if (!note) throw new NotFoundException(`Knowledge note with id ${id} not found`);
    return note;
  }

  async create(data: DeepPartial<KnowledgeNoteEntity>): Promise<KnowledgeNoteEntity> {
    const result = await this.repository.save(data);
    return this.findById(result.id as UUID);
  }

  async update(id: UUID, data: DeepPartial<KnowledgeNoteEntity>): Promise<KnowledgeNoteEntity> {
    await this.findById(id);
    await this.repository.update(id, data as unknown as Record<string, unknown>);
    return this.findById(id);
  }

  async delete(id: UUID): Promise<void> {
    const _note = await this.findById(id);
    await this.repository.delete(id);
  }
}
