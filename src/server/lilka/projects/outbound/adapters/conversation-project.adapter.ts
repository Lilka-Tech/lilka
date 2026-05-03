import { Injectable } from '@nestjs/common';
import { ConversationRepository } from '@/server/lilka/conversations/domain/repositories/conversation.repository';
import { ConversationProjectContract } from '../../domain/contracts/conversation-project.contract';

@Injectable()
export class ConversationProjectAdapter implements ConversationProjectContract {
  constructor(private readonly conversationRepository: ConversationRepository) {}

  async updateProjectId(conversationId: string, projectId: string | null): Promise<void> {
    // biome-ignore lint/suspicious/noExplicitAny: projectId field added to ConversationEntity in task 4.1
    await this.conversationRepository.update(conversationId, { projectId } as any);
  }

  async findConversationById(conversationId: string): Promise<{ id: string; projectId?: string | null } | null> {
    const conversation = await this.conversationRepository.findById(conversationId);
    if (!conversation) {
      return null;
    }
    // biome-ignore lint/suspicious/noExplicitAny: projectId field added to ConversationEntity in task 4.1
    return { id: conversation.id, projectId: (conversation as any).projectId };
  }

  async clearProjectIdByProject(projectId: string): Promise<void> {
    const conversations = await this.conversationRepository.findAll();
    // biome-ignore lint/suspicious/noExplicitAny: projectId field added to ConversationEntity in task 4.1
    const associated = conversations.filter((c) => (c as any).projectId === projectId);
    for (const conversation of associated) {
      // biome-ignore lint/suspicious/noExplicitAny: projectId field added to ConversationEntity in task 4.1
      await this.conversationRepository.update(conversation.id, { projectId: null } as any);
    }
  }

  async findConversationIdsByProjectId(projectId: string): Promise<string[]> {
    const conversations = await this.conversationRepository.findAll();
    // biome-ignore lint/suspicious/noExplicitAny: projectId field added to ConversationEntity in task 4.1
    return conversations.filter((c) => (c as any).projectId === projectId).map((c) => c.id);
  }
}
