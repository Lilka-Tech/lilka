import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { KnowledgeSourceStatus } from '@/server/shared/enums/knowledge-labs/knowledge-source-status.enum';
import type { KnowledgeSourceType } from '@/server/shared/enums/knowledge-labs/knowledge-source-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeLabRepository } from '../repositories/knowledge-lab.repository';
import { KnowledgeSourceRepository } from '../repositories/knowledge-source.repository';

export interface AddKnowledgeSourceInput {
  labId: UUID;
  sourceType: KnowledgeSourceType;
  name: string;
  uri?: string | null;
  content?: string | null;
  mimeType?: string | null;
  metadata?: Record<string, unknown> | null;
}

@Injectable()
export class AddKnowledgeSourceUseCase {
  constructor(
    @InjectPinoLogger(AddKnowledgeSourceUseCase.name)
    private readonly logger: PinoLogger,
    private readonly sourceRepository: KnowledgeSourceRepository,
    private readonly labRepository: KnowledgeLabRepository,
  ) {}

  async execute(input: AddKnowledgeSourceInput) {
    await this.labRepository.findById(input.labId);
    this.logger.info(`Adding source "${input.name}" to lab ${input.labId}`);

    const source = await this.sourceRepository.create({
      labId: input.labId,
      sourceType: input.sourceType,
      name: input.name,
      uri: input.uri ?? null,
      content: input.content ?? null,
      mimeType: input.mimeType ?? null,
      metadata: input.metadata ?? null,
      status: KnowledgeSourceStatus.PENDING,
      chunkCount: 0,
    });

    this.logger.info(`Source ${source.id} added to lab ${input.labId}`);
    return source;
  }
}
