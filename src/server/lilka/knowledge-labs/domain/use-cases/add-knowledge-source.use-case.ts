import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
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
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async execute(input: AddKnowledgeSourceInput) {
    await this.labRepository.findById(input.labId);
    const maxSources = Number(process.env.LILKA_KNOWLEDGE_MAX_SOURCES_PER_LAB ?? 1_000);
    const [{ count }] = (await this.dataSource.query('SELECT COUNT(*) AS count FROM knowledge_source_entity WHERE labId = ?', [input.labId])) as Array<{
      count: number;
    }>;
    if (Number(count) >= maxSources) throw new BadRequestException(`Knowledge Lab source quota exceeded (${maxSources})`);
    if ((input.content?.length ?? 0) > 5_000_000) throw new BadRequestException('Inline source content exceeds the 5 MB character limit');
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
