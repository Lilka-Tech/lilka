import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { assertUniqueResourceName } from '@/server/lilka/shared/domain/resource-name-uniqueness';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeLabRepository } from '../repositories/knowledge-lab.repository';

export interface UpdateKnowledgeLabInput {
  name?: string;
  description?: string | null;
  tags?: string[];
  status?: 'active' | 'archived';
  autoIngestConversations?: boolean;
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
    // The default lab is system-managed: its name and lifecycle status are fixed. Description,
    // tags and ingestion settings remain editable.
    if (current.isDefault) {
      if (name !== undefined && name !== current.name) {
        throw new BadRequestException('O Knowledge Lab padrão do projeto não pode ser renomeado.');
      }
      if (input.status !== undefined && input.status !== current.status) {
        throw new BadRequestException('O Knowledge Lab padrão do projeto não pode ser arquivado.');
      }
    }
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
