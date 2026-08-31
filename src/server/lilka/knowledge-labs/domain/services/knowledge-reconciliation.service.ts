import { resolve } from 'node:path';
import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { FSWatcher } from 'chokidar';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { KnowledgeSourceStatus } from '@/server/shared/enums/knowledge-labs/knowledge-source-status.enum';
import { lazyModule } from '@/server/shared/helpers/lazy-module.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeSourceRepository } from '../repositories/knowledge-source.repository';
import { ProcessKnowledgeSourceUseCase } from '../use-cases/process-knowledge-source.use-case';
import { LocalEmbeddingProviderService } from './local-embedding-provider.service';

const loadChokidar = lazyModule(() => import('chokidar'));

@Injectable()
export class KnowledgeReconciliationService implements OnModuleInit, OnModuleDestroy {
  private watcher?: FSWatcher;
  private timer?: ReturnType<typeof setInterval>;
  private readonly debounce = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly sources: KnowledgeSourceRepository,
    private readonly processSource: ProcessKnowledgeSourceUseCase,
    private readonly embeddings: LocalEmbeddingProviderService,
    @InjectPinoLogger(KnowledgeReconciliationService.name) private readonly logger: PinoLogger,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.recoverAbandonedJobs();
    await this.registerWatchers();
    const interval = Number(process.env.LILKA_KNOWLEDGE_RECONCILE_MS ?? 15 * 60_000);
    this.timer = setInterval(() => void this.reconcile(), Math.max(interval, 60_000));
    this.timer.unref?.();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    for (const timeout of this.debounce.values()) clearTimeout(timeout);
    await this.watcher?.close();
  }

  async reconcile(): Promise<void> {
    const pending = await this.sources.findPendingOrStale();
    for (const source of pending) await this.processSafely(source.id);
    const scheduled = (await this.dataSource.query(
      `SELECT id FROM knowledge_source_entity WHERE syncEnabled = 1 AND status IN ('ready', 'indexed') AND sourceType IN ('url', 'connector', 'repository')`,
    )) as Array<{ id: UUID }>;
    for (const source of scheduled) await this.processSafely(source.id);
    if ((await this.embeddings.health()).available) {
      const incompatible = (await this.dataSource.query(
        `SELECT DISTINCT s.id FROM knowledge_source_entity s JOIN knowledge_chunk_entity c ON c.sourceId = s.id
         WHERE s.status = 'ready' AND (c.embedding IS NULL OR c.metadata IS NULL OR c.metadata NOT LIKE ?)`,
        [`%"embeddingModel":"${this.embeddings.model.replaceAll('"', '')}"%`],
      )) as Array<{ id: UUID }>;
      for (const source of incompatible) await this.markStaleAndProcess(source.id);
    }
  }

  private async recoverAbandonedJobs(): Promise<void> {
    await this.dataSource
      .query(
        `UPDATE knowledge_ingestion_job_entity SET status = 'failed', stage = 'recovered', errorMessage = 'Application stopped before job completion', leaseOwner = NULL, leaseExpiresAt = NULL
       WHERE status = 'running' AND (leaseExpiresAt IS NULL OR leaseExpiresAt < CURRENT_TIMESTAMP)`,
      )
      .catch(() => undefined);
    await this.dataSource
      .query(`UPDATE knowledge_source_entity SET status = 'stale' WHERE status IN ('extracting', 'indexing', 'processing')`)
      .catch(() => undefined);
  }

  private async registerWatchers(): Promise<void> {
    const rows = (await this.dataSource.query(
      `SELECT s.id, s.uri, p.localFolderPath FROM knowledge_source_entity s
       JOIN knowledge_lab_entity l ON l.id = s.labId JOIN project_entity p ON p.id = l.projectId
       WHERE s.syncEnabled = 1 AND s.sourceType IN ('file', 'repository') AND s.uri IS NOT NULL AND p.localFolderPath IS NOT NULL`,
    )) as Array<{ id: UUID; uri: string; localFolderPath: string }>;
    if (rows.length === 0) return;
    const chokidar = await loadChokidar();
    const sourceByPath = new Map(rows.map((row) => [resolve(row.localFolderPath, row.uri), row.id]));
    this.watcher = chokidar.watch([...sourceByPath.keys()], { ignoreInitial: true, awaitWriteFinish: { stabilityThreshold: 750, pollInterval: 100 } });
    this.watcher.on('all', (_event, path) => {
      const match = [...sourceByPath.entries()].find(([root]) => path === root || path.startsWith(`${root}/`));
      if (!match) return;
      const sourceId = match[1];
      const previous = this.debounce.get(sourceId);
      if (previous) clearTimeout(previous);
      this.debounce.set(
        sourceId,
        setTimeout(() => void this.markStaleAndProcess(sourceId), 1_000),
      );
    });
  }

  private async markStaleAndProcess(sourceId: UUID): Promise<void> {
    this.debounce.delete(sourceId);
    await this.sources.update(sourceId, { status: KnowledgeSourceStatus.STALE });
    await this.processSafely(sourceId);
  }

  private async processSafely(sourceId: UUID): Promise<void> {
    try {
      await this.processSource.execute(sourceId);
    } catch (error) {
      this.logger.warn({ sourceId, error: error instanceof Error ? error.message : String(error) }, 'Knowledge reconciliation failed');
    }
  }
}
