import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { assertUniqueResourceName } from '@/server/lilka/shared/domain/resource-name-uniqueness';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeLabRepository } from '../repositories/knowledge-lab.repository';

export interface UpdateKnowledgeLabInput {
  name?: string;
  description?: string | null;
  tags?: string[];
  status?: 'active' | 'archived';
}

@Injectable()
export class UpdateKnowledgeLabUseCase {
  constructor(
    @InjectPinoLogger(UpdateKnowledgeLabUseCase.name)
    private readonly logger: PinoLogger,
    private readonly labRepository: KnowledgeLabRepository,
  ) {}

  async execute(id: UUID, input: UpdateKnowledgeLabInput) {
    this.logger.info(`Updating knowledge lab ${id}`);
    const current = await this.labRepository.findById(id);
    const name = input.name?.trim().replace(/\s+/g, ' ');
    if (name !== undefined) {
      const existing = await this.labRepository.findByProjectId(current.projectId);
      assertUniqueResourceName('Knowledge Lab', name, existing, id);
    }
    const lab = await this.labRepository.update(id, {
      ...input,
      ...(name !== undefined ? { name } : {}),
      ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
      ...(input.tags !== undefined ? { tags: [...new Set(input.tags.map((tag) => tag.trim()).filter(Boolean))] } : {}),
    });
    this.logger.info(`Knowledge lab ${lab.id} updated`);
    return lab;
  }
}
