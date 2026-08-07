import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeLabRepository } from '../repositories/knowledge-lab.repository';

export interface CreateKnowledgeLabInput {
  name: string;
  description?: string | null;
  projectId?: UUID | null;
  tags?: string[];
}

@Injectable()
export class CreateKnowledgeLabUseCase {
  constructor(
    @InjectPinoLogger(CreateKnowledgeLabUseCase.name)
    private readonly logger: PinoLogger,
    private readonly labRepository: KnowledgeLabRepository,
  ) {}

  async execute(input: CreateKnowledgeLabInput) {
    this.logger.info(`Creating knowledge lab: ${input.name}`);
    const lab = await this.labRepository.create({
      name: input.name,
      description: input.description ?? null,
      projectId: input.projectId ?? null,
      tags: input.tags ?? [],
      status: 'active',
    });
    this.logger.info(`Knowledge lab ${lab.id} created`);
    return lab;
  }
}
