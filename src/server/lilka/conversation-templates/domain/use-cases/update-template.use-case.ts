import { Injectable } from '@nestjs/common';
import { ConversationTemplateEntity } from '../entities/conversation-template.entity';
import { ConversationTemplateRepository } from '../repositories/conversation-template.repository';

@Injectable()
export class UpdateTemplateUseCase {
  constructor(private readonly repository: ConversationTemplateRepository) {}

  async execute(id: string, data: Partial<Pick<ConversationTemplateEntity, 'name' | 'description' | 'agentId' | 'starterPrompt'>>): Promise<void> {
    return this.repository.update(id, data);
  }
}
