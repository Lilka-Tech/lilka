import { Injectable, NotFoundException } from '@nestjs/common';
import { ConversationTemplateRepository } from '../repositories/conversation-template.repository';

@Injectable()
export class DeleteTemplateUseCase {
  constructor(private readonly repository: ConversationTemplateRepository) {}

  async execute(id: string): Promise<void> {
    const template = await this.repository.findById(id);
    if (!template) throw new NotFoundException(`Template with id ${id} not found`);
    await this.repository.delete(id);
  }
}
