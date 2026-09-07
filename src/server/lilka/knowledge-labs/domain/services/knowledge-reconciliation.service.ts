import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

@Injectable()
export class KnowledgeReconciliationService implements OnModuleInit {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(KnowledgeReconciliationService.name) private readonly logger: PinoLogger,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.recoverAbandonedJobs();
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
         WHERE status IN ('extracting','indexing','processing')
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
