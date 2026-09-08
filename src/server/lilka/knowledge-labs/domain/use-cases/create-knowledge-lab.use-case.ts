import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { assertUniqueResourceName } from '@/server/lilka/shared/domain/resource-name-uniqueness';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeLabRepository } from '../repositories/knowledge-lab.repository';

export interface CreateKnowledgeLabInput {
  name: string;
  description?: string | null;
  projectId: UUID;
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
    if (!(await this.labRepository.projectExists(input.projectId))) throw new BadRequestException('O projeto informado para o Knowledge Lab não existe.');
    const name = input.name.trim().replace(/\s+/g, ' ');
    const existing = await this.labRepository.findByProjectId(input.projectId);
    assertUniqueResourceName('Knowledge Lab', name, existing);
    this.logger.info(`Creating knowledge lab: ${name}`);
    const lab = await this.labRepository.create({
      name,
      description: input.description?.trim() || null,
      projectId: input.projectId,
      tags: [...new Set((input.tags ?? []).map((tag) => tag.trim()).filter(Boolean))],
      status: 'active',
    });
    this.logger.info(`Knowledge lab ${lab.id} created`);
    return lab;
  }
}
