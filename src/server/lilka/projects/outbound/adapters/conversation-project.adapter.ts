import { Injectable, NotFoundException } from '@nestjs/common';
import { QueryConversationByIdUseCase } from '@/server/lilka/conversations/domain/use-cases/query-conversation-by-id.use-case';
import { QueryConversationsUseCase } from '@/server/lilka/conversations/domain/use-cases/query-conversations.use-case';
import { UpdateConversationUseCase } from '@/server/lilka/conversations/domain/use-cases/update-conversation.use-case';
import { ConversationProjectContract } from '../../domain/contracts/conversation-project.contract';

@Injectable()
export class ConversationProjectAdapter implements ConversationProjectContract {
  constructor(
    private readonly queryConversationByIdUseCase: QueryConversationByIdUseCase,
    private readonly queryConversationsUseCase: QueryConversationsUseCase,
    private readonly updateConversationUseCase: UpdateConversationUseCase,
  ) {}

  async updateProjectId(conversationId: string, projectId: string | null): Promise<void> {
    await this.updateConversationUseCase.execute({ id: conversationId, projectId });
  }

  async findConversationById(conversationId: string): Promise<{ id: string; projectId?: string | null } | null> {
    try {
      const conversation = await this.queryConversationByIdUseCase.execute(conversationId);
      return { id: conversation.id, projectId: conversation.projectId };
    } catch (error) {
      if (error instanceof NotFoundException) {
        return null;
      }
      throw error;
    }
  }

  async clearProjectIdByProject(projectId: string): Promise<void> {
    const conversations = await this.queryConversationsUseCase.execute({ projectId });
    for (const conversation of conversations) {
      await this.updateConversationUseCase.execute({ id: conversation.id, projectId: null });
    }
  }

  async findConversationIdsByProjectId(projectId: string): Promise<string[]> {
    const conversations = await this.queryConversationsUseCase.execute({ projectId });
    return conversations.map((conversation) => conversation.id);
  }
}
