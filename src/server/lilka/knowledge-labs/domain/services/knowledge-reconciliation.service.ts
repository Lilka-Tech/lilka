import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';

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
    await this.dataSource
      .query(
        `UPDATE knowledge_ingestion_job_entity SET status = 'failed', stage = 'recovered', errorMessage = 'Application stopped before job completion', leaseOwner = NULL, leaseExpiresAt = NULL
       WHERE status = 'running' AND (leaseExpiresAt IS NULL OR leaseExpiresAt < CURRENT_TIMESTAMP)`,
      )
      .catch(() => undefined);
    await this.dataSource
      .query(`UPDATE knowledge_source_entity SET status = 'stale' WHERE status IN ('extracting', 'indexing', 'processing')`)
      .catch(() => undefined);
    await this.dataSource.query('UPDATE knowledge_source_entity SET syncEnabled = 0 WHERE syncEnabled != 0').catch(() => undefined);
    this.logger.info('Knowledge sources are manual-only; abandoned jobs were recovered without restarting ingestion');
  }
}
