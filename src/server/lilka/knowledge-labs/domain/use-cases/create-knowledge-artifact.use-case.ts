import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { KnowledgeArtifactType } from '@/server/shared/enums/knowledge-labs/knowledge-artifact-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeArtifactRepository } from '../repositories/knowledge-artifact.repository';
import { KnowledgeLabRepository } from '../repositories/knowledge-lab.repository';

export interface CreateKnowledgeArtifactInput {
  labId: UUID;
  artifactType: KnowledgeArtifactType;
  title: string;
  content: string;
  sourceIds?: UUID[];
  citations?: string[];
  metadata?: Record<string, unknown> | null;
  createdBy?: string | null;
}

@Injectable()
export class CreateKnowledgeArtifactUseCase {
  constructor(
    @InjectPinoLogger(CreateKnowledgeArtifactUseCase.name)
    private readonly logger: PinoLogger,
    private readonly artifactRepository: KnowledgeArtifactRepository,
    private readonly labRepository: KnowledgeLabRepository,
  ) {}

  async execute(input: CreateKnowledgeArtifactInput) {
    await this.labRepository.findById(input.labId);
    this.logger.info(`Creating artifact "${input.title}" in lab ${input.labId}`);

    const artifact = await this.artifactRepository.create({
      labId: input.labId,
      artifactType: input.artifactType,
      title: input.title,
      content: input.content,
      sourceIds: input.sourceIds ?? [],
      citations: input.citations ?? [],
      metadata: input.metadata ?? null,
      status: 'draft',
      createdBy: input.createdBy ?? null,
    });

    this.logger.info(`Artifact ${artifact.id} created`);
    return artifact;
  }
}
