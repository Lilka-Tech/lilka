import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { VectorExtensionContract } from '../contracts/vector-extension.contract';

export const KNOWLEDGE_VEC_TABLE = 'knowledge_chunk_vec';
export const KNOWLEDGE_VECTOR_CONFIG_TABLE = 'knowledge_vector_config';

export interface VectorStoreConfig {
  dimension: number;
  model: string;
}

export interface VectorKnnHit {
  chunkId: UUID;
  distance: number;
}

/**
 * Owns the native `sqlite-vec` (`vec0`) virtual table used for KNN vector search over Knowledge Lab
 * chunks. A single global `vec0` table holds every chunk embedding keyed by `chunkId`; lab scoping is
 * applied by joining `knowledge_chunk_entity` at query time. `vec0` requires a fixed dimension at
 * creation, so the active dimension + embedding model are persisted in `knowledge_vector_config` and
 * the table is (re)created when they change (see `ensureConfigured` / rebuild in the process flow).
 *
 * All embeddings bind as float32 blobs (`Buffer.from(new Float32Array(vector).buffer)`).
 */
@Injectable()
export class KnowledgeVectorStoreService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly vecExtension: VectorExtensionContract,
    @InjectPinoLogger(KnowledgeVectorStoreService.name) private readonly logger: PinoLogger,
  ) {}

  /** Reads the persisted vector config (dimension + model), or null when the store is uninitialized. */
  async getConfig(): Promise<VectorStoreConfig | null> {
    await this.ensureConfigTable();
    const rows = (await this.dataSource.query(`SELECT dimension, model FROM ${KNOWLEDGE_VECTOR_CONFIG_TABLE} WHERE id = 1 LIMIT 1`)) as Array<{
      dimension: number;
      model: string;
    }>;
    if (rows.length === 0) return null;
    return { dimension: Number(rows[0].dimension), model: String(rows[0].model) };
  }

  /**
   * Ensures the vec table exists for the given dimension+model. Returns whether a (re)build is
   * required because the dimension changed (dimension is structural for vec0) — the caller then
   * reprocesses sources to repopulate embeddings.
   */
  async ensureConfigured(config: VectorStoreConfig): Promise<{ rebuilt: boolean }> {
    await this.vecExtension.ensureLoaded();
    await this.ensureConfigTable();
    const current = await this.getConfig();

    if (current && current.dimension === config.dimension && current.model === config.model) {
      await this.ensureVecTable(config.dimension);
      return { rebuilt: false };
    }

    const dimensionChanged = !current || current.dimension !== config.dimension;
    return runSerializedTransaction(this.dataSource, async (manager) => {
      if (dimensionChanged) {
        // vec0 dimension is fixed at creation; a dimension change requires dropping and recreating.
        await manager.query(`DROP TABLE IF EXISTS ${KNOWLEDGE_VEC_TABLE}`);
        await manager.query(`CREATE VIRTUAL TABLE ${KNOWLEDGE_VEC_TABLE} USING vec0(chunkId TEXT PRIMARY KEY, embedding float[${config.dimension}])`);
      }
      await manager.query(
        `INSERT INTO ${KNOWLEDGE_VECTOR_CONFIG_TABLE} (id, dimension, model, updatedAt) VALUES (1, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(id) DO UPDATE SET dimension = excluded.dimension, model = excluded.model, updatedAt = CURRENT_TIMESTAMP`,
        [config.dimension, config.model],
      );
      this.logger.info(`sqlite-vec store configured: dimension=${config.dimension} model=${config.model} rebuilt=${dimensionChanged}`);
      return { rebuilt: dimensionChanged };
    });
  }

  /** Upserts one chunk embedding. The vec table must already be configured for this dimension. */
  async upsert(chunkId: UUID, embedding: number[]): Promise<void> {
    await this.vecExtension.ensureLoaded();
    const blob = this.toBlob(embedding);
    await this.dataSource.query(`DELETE FROM ${KNOWLEDGE_VEC_TABLE} WHERE chunkId = ?`, [chunkId]);
    await this.dataSource.query(`INSERT INTO ${KNOWLEDGE_VEC_TABLE}(chunkId, embedding) VALUES (?, ?)`, [chunkId, blob]);
  }

  /**
   * Clears all embeddings without dropping the table (used when the embedding model changes but the
   * dimension stays the same — existing vectors are from the old model and must be repopulated).
   */
  async clearAll(): Promise<void> {
    if (!(await this.tableExists())) return;
    await this.dataSource.query(`DELETE FROM ${KNOWLEDGE_VEC_TABLE}`);
  }

  /** Removes embeddings for the given chunk ids. Safe when the table is empty/missing. */
  async deleteChunks(chunkIds: UUID[]): Promise<void> {
    if (chunkIds.length === 0) return;
    if (!(await this.tableExists())) return;
    const placeholders = chunkIds.map(() => '?').join(',');
    await this.dataSource.query(`DELETE FROM ${KNOWLEDGE_VEC_TABLE} WHERE chunkId IN (${placeholders})`, chunkIds);
  }

  /**
   * KNN search: returns the closest `k` chunk ids (with distance) to the query vector, restricted to
   * the given labs and to currently-published, ready chunks. Returns [] when the store is empty.
   */
  async knn(labIds: UUID[], queryVector: number[], k: number): Promise<VectorKnnHit[]> {
    if (labIds.length === 0 || k <= 0) return [];
    if (!(await this.tableExists())) return [];
    await this.vecExtension.ensureLoaded();
    const placeholders = labIds.map(() => '?').join(',');
    // Over-fetch on the vec side, then join to enforce lab scope + published/ready state. The extra
    // candidates absorb rows filtered out by the join without a second KNN pass.
    const overFetch = Math.min(Math.max(k * 4, k), 512);
    const rows = (await this.dataSource.query(
      `SELECT v.chunkId AS chunkId, v.distance AS distance
       FROM ${KNOWLEDGE_VEC_TABLE} v
       JOIN knowledge_chunk_entity c ON c.id = v.chunkId
       JOIN knowledge_source_entity s ON s.id = c.sourceId
       JOIN knowledge_source_version_entity sv ON sv.id = c.sourceVersionId
       WHERE v.embedding MATCH ? AND k = ?
         AND c.labId IN (${placeholders})
         AND s.status = 'ready' AND s.publishedVersionId = c.sourceVersionId AND sv.status = 'ready'
       ORDER BY v.distance
       LIMIT ?`,
      [this.toBlob(queryVector), overFetch, ...labIds, k],
    )) as Array<{ chunkId: UUID; distance: number }>;
    return rows.map((row) => ({ chunkId: row.chunkId, distance: Number(row.distance) }));
  }

  private async tableExists(): Promise<boolean> {
    const rows = (await this.dataSource.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name = ? LIMIT 1", [KNOWLEDGE_VEC_TABLE])) as unknown[];
    return rows.length > 0;
  }

  private async ensureVecTable(dimension: number): Promise<void> {
    if (await this.tableExists()) return;
    await this.dataSource.query(`CREATE VIRTUAL TABLE ${KNOWLEDGE_VEC_TABLE} USING vec0(chunkId TEXT PRIMARY KEY, embedding float[${dimension}])`);
  }

  private async ensureConfigTable(): Promise<void> {
    await this.dataSource.query(
      `CREATE TABLE IF NOT EXISTS ${KNOWLEDGE_VECTOR_CONFIG_TABLE} (id INTEGER PRIMARY KEY CHECK (id = 1), dimension INTEGER NOT NULL, model TEXT NOT NULL, updatedAt TEXT NOT NULL)`,
    );
  }

  private toBlob(vector: number[]): Buffer {
    return Buffer.from(new Float32Array(vector).buffer);
  }
}
