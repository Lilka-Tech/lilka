import { Injectable, type OnModuleDestroy, type OnModuleInit, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { LocalModelManagerService } from '@/server/lilka/models/application/services/local-model-manager.service';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { KnowledgeVectorStoreService } from './knowledge-vector-store.service';
import { LocalEmbeddingProviderService } from './local-embedding-provider.service';

@Injectable()
export class KnowledgeReconciliationService implements OnModuleInit, OnModuleDestroy {
  private unsubscribeEmbeddingListener?: () => void;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly vectorStore: KnowledgeVectorStoreService,
    private readonly embeddings: LocalEmbeddingProviderService,
    @InjectPinoLogger(KnowledgeReconciliationService.name) private readonly logger: PinoLogger,
    @Optional() private readonly localModels?: LocalModelManagerService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.recoverAbandonedJobs();
    await this.reconcileVectorStore();
    this.unsubscribeEmbeddingListener = this.localModels?.registerEmbeddingChangeListener(async () => {
      await this.reconcileVectorStore();
    });
  }

  onModuleDestroy(): void {
    this.unsubscribeEmbeddingListener?.();
  }

  /**
   * Detects an embedding model change since the vec store was last configured. Because embeddings
   * from different models are not comparable, a change invalidates every stored vector: the vec
   * table is cleared (or rebuilt on a dimension change during the next publish) and all published
   * sources are marked `stale` so the user reprocesses them to repopulate embeddings. Retrieval
   * degrades to lexical-only until then. Non-fatal: a failure here never blocks startup.
   */
  async reconcileVectorStore(): Promise<{ changed: boolean; previousModel: string | null; currentModel: string }> {
    const activeModel = typeof this.embeddings.activeModelKey === 'function' ? await this.embeddings.activeModelKey() : this.embeddings.model;
    try {
      const config = await this.vectorStore.getConfig();
      if (!config) return { changed: false, previousModel: null, currentModel: activeModel };
      if (config.model === activeModel) return { changed: false, previousModel: config.model, currentModel: activeModel };
      await this.vectorStore.clearAll();
      await runSerializedTransaction(this.dataSource, async (manager) => {
        await manager.query("UPDATE knowledge_source_entity SET status = 'stale' WHERE status = 'ready' AND publishedVersionId IS NOT NULL");
        await manager.query(
          `INSERT INTO knowledge_vector_config (id, dimension, model, updatedAt) VALUES (1, ?, ?, CURRENT_TIMESTAMP)
           ON CONFLICT(id) DO UPDATE SET model = excluded.model, updatedAt = CURRENT_TIMESTAMP`,
          [config.dimension, activeModel],
        );
      });
      this.logger.warn(
        `Embedding model changed (${config.model} -> ${activeModel}); cleared vector store and marked published sources stale for reprocessing.`,
      );
      return { changed: true, previousModel: config.model, currentModel: activeModel };
    } catch (error) {
      this.logger.warn(`Vector store reconciliation skipped: ${error instanceof Error ? error.message : String(error)}`);
      return { changed: false, previousModel: null, currentModel: activeModel };
    }
  }

  private async recoverAbandonedJobs(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const jobs = (await manager.query(
        `SELECT id, sourceId, sourceVersionId, leaseOwner,
          (leaseExpiresAt IS NULL OR julianday(leaseExpiresAt) IS NULL OR julianday(leaseExpiresAt) <= julianday('now')) AS expired
         FROM knowledge_ingestion_job_entity WHERE status = 'running'`,
      )) as Array<{ id: string; sourceId: string; sourceVersionId: string | null; leaseOwner: string | null; expired: number }>;
      for (const job of jobs) {
        if (!job.expired && !this.localOwnerStopped(job.leaseOwner)) continue;
        await manager.query(
          `UPDATE knowledge_ingestion_job_entity SET status = 'failed', stage = 'recovered', errorMessage = 'Application stopped before job completion', leaseOwner = NULL, leaseExpiresAt = NULL
           WHERE id = ? AND status = 'running' AND leaseOwner IS ?`,
          [job.id, job.leaseOwner],
        );
        if (job.sourceVersionId)
          await manager.query(
            `UPDATE knowledge_source_version_entity SET status = 'failed', errorMessage = 'Application stopped before job completion'
           WHERE id = ? AND status IN ('pending','extracting','indexing')
             AND EXISTS (SELECT 1 FROM knowledge_ingestion_job_entity WHERE id = ? AND status = 'failed' AND stage = 'recovered')`,
            [job.sourceVersionId, job.id],
          );
      }
      await manager.query(
        `UPDATE knowledge_source_entity SET status = CASE WHEN publishedVersionId IS NOT NULL THEN 'ready' ELSE 'stale' END
         WHERE status IN ('extracting','indexing')
           AND NOT EXISTS (SELECT 1 FROM knowledge_ingestion_job_entity j WHERE j.sourceId = knowledge_source_entity.id AND j.status = 'running')`,
      );
      await manager.query('UPDATE knowledge_source_entity SET syncEnabled = 0 WHERE syncEnabled != 0');
    });
    this.logger.info('Knowledge sources are manual-only; abandoned jobs were recovered without restarting ingestion');
  }

  private localOwnerStopped(owner: string | null): boolean {
    const match = /^local:(\d+)$/.exec(owner ?? '');
    if (!match) return false;
    try {
      process.kill(Number(match[1]), 0);
      return false;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'ESRCH';
    }
  }
}
