import { Injectable } from '@nestjs/common';
import { ConversationTemplateEntity } from '../entities/conversation-template.entity';
import { ConversationTemplateRepository } from '../repositories/conversation-template.repository';

@Injectable()
export class QueryTemplatesByProjectUseCase {
  constructor(private readonly repository: ConversationTemplateRepository) {}

  async execute(projectId: string): Promise<ConversationTemplateEntity[]> {
    return this.repository.findByProjectId(projectId);
  }
}
