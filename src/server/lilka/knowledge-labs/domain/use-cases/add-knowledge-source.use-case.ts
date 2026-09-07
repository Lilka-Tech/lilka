import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { KnowledgeSourceStatus } from '@/server/shared/enums/knowledge-labs/knowledge-source-status.enum';
import { KnowledgeSourceType } from '@/server/shared/enums/knowledge-labs/knowledge-source-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { knowledgeSourceUriError } from '../knowledge-source-input';
import { KNOWLEDGE_MAX_INLINE_CHARACTERS } from '../knowledge-source-limits';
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
    this.validateInput(input);
    await this.labRepository.findById(input.labId);
    const maxSources = Number(process.env.LILKA_KNOWLEDGE_MAX_SOURCES_PER_LAB ?? 1_000);
    const [{ count }] = (await this.dataSource.query('SELECT COUNT(*) AS count FROM knowledge_source_entity WHERE labId = ?', [input.labId])) as Array<{
      count: number;
    }>;
    if (Number(count) >= maxSources) throw new BadRequestException(`Knowledge Lab source quota exceeded (${maxSources})`);
    if ((input.content?.length ?? 0) > KNOWLEDGE_MAX_INLINE_CHARACTERS)
      throw new BadRequestException(`Inline source content exceeds the ${KNOWLEDGE_MAX_INLINE_CHARACTERS} character limit`);
    const name = input.name.trim();
    this.logger.info(`Adding source "${name}" to lab ${input.labId}`);

    const source = await this.sourceRepository.create({
      labId: input.labId,
      sourceType: input.sourceType,
      name,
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

  private validateInput(input: AddKnowledgeSourceInput): void {
    if (!input.name.trim()) throw new BadRequestException('Knowledge source name is required');
    if ([KnowledgeSourceType.TEXT, KnowledgeSourceType.CODE].includes(input.sourceType) && !input.content?.trim()) {
      throw new BadRequestException(`${input.sourceType} sources require non-empty content`);
    }
    if ([KnowledgeSourceType.FILE, KnowledgeSourceType.URL, KnowledgeSourceType.REPOSITORY].includes(input.sourceType) && !input.uri?.trim()) {
      throw new BadRequestException(`${input.sourceType} sources require a URI or project-relative path`);
    }
    const uriError = knowledgeSourceUriError(input.sourceType, input.uri);
    if (uriError) throw new BadRequestException(uriError);
    if (input.sourceType === KnowledgeSourceType.CONNECTOR) {
      const connectorId = input.metadata?.connectorId;
      const toolName = input.metadata?.toolName;
      if (typeof connectorId !== 'string' || !connectorId.trim() || typeof toolName !== 'string' || !toolName.trim()) {
        throw new BadRequestException('Connector sources require connectorId and toolName metadata');
      }
    }
  }
}
