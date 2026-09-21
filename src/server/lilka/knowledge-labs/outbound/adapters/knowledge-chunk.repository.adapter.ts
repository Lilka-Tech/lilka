import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type DeepPartial, Repository } from 'typeorm';
import { runSerializedManagerTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeChunkEntity } from '../../domain/entities/knowledge-chunk.entity';
import { type ChunkSearchOptions, KnowledgeChunkRepository, type PublishKnowledgeSourceInput } from '../../domain/repositories/knowledge-chunk.repository';

@Injectable()
export class KnowledgeChunkRepositoryAdapter implements KnowledgeChunkRepository {
  constructor(
    @InjectRepository(KnowledgeChunkEntity)
    private readonly repository: Repository<KnowledgeChunkEntity>,
    @InjectPinoLogger(KnowledgeChunkRepository.name) readonly _logger: PinoLogger,
  ) {}

  async findBySourceId(sourceId: UUID): Promise<KnowledgeChunkEntity[]> {
    return this.repository.find({
      where: { sourceId },
      order: { position: 'ASC' },
    });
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

  async replaceSourceChunks(sourceId: UUID, chunks: DeepPartial<KnowledgeChunkEntity>[]): Promise<KnowledgeChunkEntity[]> {
    return this.repository.manager.transaction(async (manager) => {
      const repository = manager.getRepository(KnowledgeChunkEntity);
      await repository.delete({ sourceId });
      const saved = chunks.length > 0 ? await repository.save(repository.create(chunks)) : [];
      try {
        await manager.query('DELETE FROM knowledge_chunk_fts WHERE sourceId = ?', [sourceId]);
        for (const chunk of saved) {
          await manager.query('INSERT INTO knowledge_chunk_fts(chunkId, labId, sourceId, sourceVersionId, content, heading) VALUES (?, ?, ?, ?, ?, ?)', [
            chunk.id,
            chunk.labId,
            chunk.sourceId,
            chunk.sourceVersionId ?? null,
            chunk.content,
            chunk.heading ?? '',
          ]);
        }
      } catch (error) {
        // Unit-level databases may initialize entities before the FTS seed. Any
        // other failure must abort the transaction so chunks and their index
        // can never be published out of sync.
        const message = error instanceof Error ? error.message : String(error);
        if (!message.includes('no such table: knowledge_chunk_fts')) throw error;
      }
      return saved;
    });
  }

  async publishSource(input: PublishKnowledgeSourceInput): Promise<KnowledgeChunkEntity[]> {
    return runSerializedManagerTransaction(this.repository.manager, async (manager) => {
      const active = await manager.query(
        "SELECT s.id FROM knowledge_source_entity s JOIN knowledge_ingestion_job_entity j ON j.sourceId = s.id WHERE s.id = ? AND j.id = ? AND s.status != 'disabled' AND j.status = 'running'",
        [input.sourceId, input.jobId],
      );
      if (!active.length) throw new BadRequestException('Knowledge ingestion was cancelled or is no longer active');
      const repository = manager.getRepository(KnowledgeChunkEntity);
      const existing = await repository.find({
        where: {
          sourceId: input.sourceId,
          sourceVersionId: input.sourceVersionId,
        },
        order: { position: 'ASC' },
      });
      if (
        existing.length &&
        (existing.length !== input.chunks.length ||
          existing.some((chunk, index) => chunk.content !== input.chunks[index]?.content || chunk.position !== input.chunks[index]?.position))
      ) {
        throw new BadRequestException('Published Knowledge chunk content cannot change inside the same source version');
      }
      const rows = input.chunks.map((chunk, index) => ({
        ...chunk,
        ...(existing[index] ? { id: existing[index].id } : {}),
      }));
      // Keep historical versions addressable by their citation IDs. Only the FTS
      // projection below is replaced when a new version becomes current.
      const saved = rows.length > 0 ? await repository.save(repository.create(rows)) : [];
      try {
        await manager.query('DELETE FROM knowledge_chunk_fts WHERE sourceId = ?', [input.sourceId]);
        for (const chunk of saved) {
          await manager.query('INSERT INTO knowledge_chunk_fts(chunkId, labId, sourceId, sourceVersionId, content, heading) VALUES (?, ?, ?, ?, ?, ?)', [
            chunk.id,
            chunk.labId,
            chunk.sourceId,
            chunk.sourceVersionId ?? null,
            chunk.content,
            chunk.heading ?? '',
          ]);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!message.includes('no such table: knowledge_chunk_fts')) throw error;
      }
      await manager.query("UPDATE knowledge_source_version_entity SET status = 'ready' WHERE id = ?", [input.sourceVersionId]);
      await manager.query(
        "UPDATE knowledge_source_entity SET status = 'ready', chunkCount = ?, contentHash = ?, publishedVersionId = ?, errorMessage = NULL WHERE id = ?",
        [saved.length, input.contentHash, input.sourceVersionId, input.sourceId],
      );
      await manager.query(
        "UPDATE knowledge_ingestion_job_entity SET status = 'completed', stage = 'published', progress = 1, leaseOwner = NULL, leaseExpiresAt = NULL WHERE id = ?",
        [input.jobId],
      );
      return saved;
    });
  }

  async deleteBySourceId(sourceId: UUID): Promise<void> {
    await this.repository.delete({ sourceId });
  }

  async search(options: ChunkSearchOptions): Promise<KnowledgeChunkEntity[]> {
    const { labId, query, limit = 10, chunkTypes } = options;
    const qb = this.repository
      .createQueryBuilder('chunk')
      .innerJoin('chunk.source', 'source')
      .where('chunk.labId = :labId', { labId })
      .andWhere("source.status = 'ready'")
      .andWhere('source.publishedVersionId = chunk.sourceVersionId');

    // Text-based search using LIKE for SQLite (no native vector search)
    const terms = (query.toLowerCase().match(/[\p{L}\p{N}_-]+/gu) ?? []).filter((t) => t.length > 1);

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
