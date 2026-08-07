import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type DeepPartial, Repository } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeChunkEntity } from '../../domain/entities/knowledge-chunk.entity';
import { type ChunkSearchOptions, KnowledgeChunkRepository } from '../../domain/repositories/knowledge-chunk.repository';

@Injectable()
export class KnowledgeChunkRepositoryAdapter implements KnowledgeChunkRepository {
  constructor(
    @InjectRepository(KnowledgeChunkEntity)
    private readonly repository: Repository<KnowledgeChunkEntity>,
    @InjectPinoLogger(KnowledgeChunkRepository.name) readonly _logger: PinoLogger,
  ) {}

  async findBySourceId(sourceId: UUID): Promise<KnowledgeChunkEntity[]> {
    return this.repository.find({ where: { sourceId }, order: { position: 'ASC' } });
  }

  async findByLabId(labId: UUID, options?: { limit?: number; offset?: number }): Promise<KnowledgeChunkEntity[]> {
    return this.repository.find({
      where: { labId },
      order: { position: 'ASC' },
      take: options?.limit ?? 100,
      skip: options?.offset ?? 0,
    });
  }

  async findById(id: UUID): Promise<KnowledgeChunkEntity> {
    const chunk = await this.repository.findOne({ where: { id } });
    if (!chunk) throw new NotFoundException(`Knowledge chunk with id ${id} not found`);
    return chunk;
  }

  async createMany(chunks: DeepPartial<KnowledgeChunkEntity>[]): Promise<KnowledgeChunkEntity[]> {
    if (chunks.length === 0) return [];
    const entities = this.repository.create(chunks);
    return this.repository.save(entities);
  }

  async deleteBySourceId(sourceId: UUID): Promise<void> {
    await this.repository.delete({ sourceId });
  }

  async search(options: ChunkSearchOptions): Promise<KnowledgeChunkEntity[]> {
    const { labId, query, limit = 10, chunkTypes } = options;
    const qb = this.repository.createQueryBuilder('chunk').where('chunk.labId = :labId', { labId });

    // Text-based search using LIKE for SQLite (no native vector search)
    const terms = query
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 1);

    if (terms.length > 0) {
      const conditions = terms.map((_, i) => `LOWER(chunk.content) LIKE :term${i}`);
      const params: Record<string, string> = {};
      for (let i = 0; i < terms.length; i++) {
        params[`term${i}`] = `%${terms[i]}%`;
      }
      qb.andWhere(`(${conditions.join(' OR ')})`, params);
    }

    if (chunkTypes && chunkTypes.length > 0) {
      qb.andWhere('chunk.chunkType IN (:...chunkTypes)', { chunkTypes });
    }

    qb.orderBy('chunk.position', 'ASC').take(limit);

    return qb.getMany();
  }

  async countByLabId(labId: UUID): Promise<number> {
    return this.repository.count({ where: { labId } });
  }
}
