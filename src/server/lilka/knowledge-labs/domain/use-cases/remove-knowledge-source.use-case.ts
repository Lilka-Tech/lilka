import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { KnowledgeSourceStatus } from '@/server/shared/enums/knowledge-labs/knowledge-source-status.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeSourceRepository } from '../repositories/knowledge-source.repository';

@Injectable()
export class RemoveKnowledgeSourceUseCase {
  constructor(
    @InjectPinoLogger(RemoveKnowledgeSourceUseCase.name)
    private readonly logger: PinoLogger,
    private readonly sourceRepository: KnowledgeSourceRepository,
    // Historical versions and chunks remain available to execution traces and
    // old citations; disabled sources are excluded by the retrieval service.
  ) {}

  async execute(sourceId: UUID) {
    this.logger.info(`Removing source ${sourceId}`);
    const source = await this.sourceRepository.update(sourceId, { status: KnowledgeSourceStatus.DISABLED, syncEnabled: false });
    this.logger.info(`Source ${sourceId} disabled; historical versions retained`);
    return source;
  }
}
