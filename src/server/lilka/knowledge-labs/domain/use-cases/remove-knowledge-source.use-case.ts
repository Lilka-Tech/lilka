import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { KnowledgeSourceStatus } from '@/server/shared/enums/knowledge-labs/knowledge-source-status.enum';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeSourceEntity } from '../entities/knowledge-source.entity';
import { KnowledgeSourceRepository } from '../repositories/knowledge-source.repository';

@Injectable()
export class RemoveKnowledgeSourceUseCase {
  constructor(
    @InjectPinoLogger(RemoveKnowledgeSourceUseCase.name)
    private readonly logger: PinoLogger,
    private readonly sourceRepository: KnowledgeSourceRepository,
    @InjectDataSource() private readonly dataSource: DataSource,
    // Historical versions and chunks remain available to execution traces and
    // old citations; disabled sources are excluded by the retrieval service.
  ) {}

  async execute(sourceId: UUID) {
    this.logger.info(`Removing source ${sourceId}`);
    await this.sourceRepository.findById(sourceId);
    await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.getRepository(KnowledgeSourceEntity).update(sourceId, { status: KnowledgeSourceStatus.DISABLED, syncEnabled: false });
      await manager.query(
        "UPDATE knowledge_ingestion_job_entity SET status = 'cancelled', leaseOwner = NULL, leaseExpiresAt = NULL, updatedAt = CURRENT_TIMESTAMP WHERE sourceId = ? AND status IN ('pending', 'running')",
        [sourceId],
      );
    });
    const source = await this.sourceRepository.findById(sourceId);
    this.logger.info(`Source ${sourceId} disabled; historical versions retained`);
    return source;
  }
}
