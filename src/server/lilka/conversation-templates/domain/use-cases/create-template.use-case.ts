import { Injectable } from '@nestjs/common';
import { ConversationTemplateEntity } from '../entities/conversation-template.entity';
import { ConversationTemplateRepository } from '../repositories/conversation-template.repository';

@Injectable()
export class CreateTemplateUseCase {
  constructor(private readonly repository: ConversationTemplateRepository) {}

  async execute(data: {
    projectId: string;
    name: string;
    description?: string | null;
    agentId?: string | null;
    starterPrompt: string;
  }): Promise<ConversationTemplateEntity> {
    return this.repository.create(data);
  }
}
